import "server-only";

import type { Prisma } from "@prisma/client";
import { PAGE_NAMES, type Feature } from "@/lib/access";
import { decimal, money } from "@/lib/decimal-math";
import { UserError } from "@/lib/user-error";
import type { VoiceAnswer, Words } from "@/lib/voice-form";
import { dishCost, isLearning, portionsLeft, recipeInclude } from "@/server/services/material-service";
import { buildReport, listReceivables } from "@/server/services/report-service";
import { matchName } from "@/server/voice/resolve";
import { requireFeature, type VoiceShop, type VoiceStep } from "@/server/voice/shop-actions";

const periodNames: Record<string, Words> = {
  today: { en: "Today", ur: "آج" }, yesterday: { en: "Yesterday", ur: "کل" }, week: { en: "Last 7 days", ur: "پچھلے سات دن" },
  month: { en: "This month", ur: "اس مہینے" }, year: { en: "This year", ur: "اس سال" },
};

function periodOf(spoken: string | null | undefined, fallback: string): { from: Date; to: Date; words: Words } {
  const name = spoken || fallback;
  const [from, to] = [new Date(), new Date()];
  from.setHours(0, 0, 0, 0);
  if (name === "yesterday") {
    from.setDate(from.getDate() - 1);
    to.setTime(from.getTime());
    to.setHours(23, 59, 59, 999);
  } else if (name === "week") from.setDate(from.getDate() - 6);
  else if (name === "month") from.setDate(1);
  else if (name === "year") from.setMonth(0, 1);
  else if (name !== "today") {
    const day = new Date(`${name}T00:00:00`);
    if (Number.isNaN(day.getTime())) return periodOf("today", "today");
    const end = new Date(day);
    end.setHours(23, 59, 59, 999);
    return { from: day, to: end, words: { en: name, ur: name } };
  }
  return { from, to, words: periodNames[name] };
}

const row = (en: string, ur: string, value: string) => ({ label: { en, ur }, value });
const plainRow = (name: string, value: string) => row(name, name, value);
const number = (value: Prisma.Decimal | string) => decimal(value).toDecimalPlaces(3).toString();
const units = { KG: "kg", LITER: "liter", PIECE: "piece" } as const;
const day = (date: Date) => date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

const REPORTS: Record<string, Feature> = {
  profit: "Reports", sales: "Reports", top_products: "Reports", purchases: "Reports", suppliers: "Reports", customers: "Reports",
  expenses: "Expenses", prices: "Reports", recipe: "Products", low_stock: "Products",
};

/** Answers a question about the business from the same figures the pages show. */
export async function answerQuestion(shop: VoiceShop, step: VoiceStep): Promise<VoiceAnswer> {
  const { db } = shop;
  const kind = step.kind && step.kind in REPORTS ? step.kind : "profit";
  if (kind === "low_stock") {
    // Cashiers see the stock on their Products page as well.
    if (!shop.features.includes("Products")) requireFeature(shop, "Products");
  } else requireFeature(shop, REPORTS[kind]);
  const asked = step.name ?? step.items[0]?.name ?? null;
  const nothing = (what: string, whatUrdu: string) => new UserError(what, 422, whatUrdu);
  const findProduct = async () => {
    const products = await db.product.findMany({ where: { isActive: true, isSystem: false }, include: recipeInclude });
    const match = matchName(asked, products);
    return match.resolved ?? match.candidates[0] ?? null;
  };

  if (kind === "low_stock") {
    const [products, materials] = await Promise.all([
      db.product.findMany({
        where: { isActive: true, isSystem: false, trackStock: true }, orderBy: { stock: "asc" },
        select: { name: true, stock: true, reorderLevel: true, unit: true },
      }),
      shop.kitchen ? db.material.findMany({ where: { isActive: true }, orderBy: { stock: "asc" } }) : [],
    ]);
    const low = [...materials, ...products].filter((item) => item.stock.lte(item.reorderLevel));
    const list = low.slice(0, 5).map((item) => `${item.name} ${number(item.stock)}`).join(", ");
    return {
      title: { en: "Low or finished", ur: "کم یا ختم" },
      spoken: low.length
        ? { en: `${low.length} ${low.length === 1 ? "thing is" : "things are"} low: ${list}.`, ur: `${low.length} چیزیں کم ہیں: ${list}۔` }
        : { en: "Nothing is low in stock.", ur: "کوئی چیز کم نہیں ہے۔" },
      rows: low.slice(0, 30).map((item) => plainRow(item.name, `${number(item.stock)} ${units[item.unit]}`)),
    };
  }

  if (kind === "recipe") {
    const dish = await findProduct();
    if (!dish) throw nothing(`There is no dish called "${asked ?? ""}".`, `${asked ?? ""} نام کی کوئی ڈش نہیں ملی۔`);
    const cost = dish.madeToOrder ? dishCost(dish) : dish.costPrice ?? decimal(0);
    const profit = dish.price.minus(cost);
    const amounts = dish.recipe.map((item) => plainRow(
      `${item.quantity.isZero() ? "" : `${number(item.quantity)} ${units[item.material.unit]} `}${item.material.name}${dish.recipeYield.eq(1) ? "" : ` (makes ${number(dish.recipeYield)})`}`,
      item.quantity.isZero() ? "…" : money(item.quantity.mul(item.material.averageCost)).toFixed(2),
    ));
    if (dish.madeToOrder && isLearning(dish)) {
      const unknown = dish.recipe.filter((item) => item.quantity.isZero()).map((item) => item.material.name).join(", ");
      return {
        title: { en: dish.name, ur: dish.name },
        spoken: {
          en: `The cost of ${dish.name} is not known yet. I learn it when this is finished one time: ${unknown}.`,
          ur: `${dish.name} کی لاگت ابھی معلوم نہیں۔ جب یہ ایک بار ختم ہو گا تو پتا چل جائے گی: ${unknown}۔`,
        },
        rows: [row("Selling price", "فروخت کی قیمت", dish.price.toFixed(2)), ...amounts],
      };
    }
    return {
      title: { en: dish.name, ur: dish.name },
      spoken: {
        en: `One ${dish.name} costs ${cost.toFixed(2)} and sells for ${dish.price.toFixed(2)}: ${profit.isNegative() ? "a loss" : "profit"} of ${profit.abs().toFixed(2)}.`,
        ur: `ایک ${dish.name} کی لاگت ${number(cost)}، قیمت ${number(dish.price)} اور ${profit.isNegative() ? "نقصان" : "منافع"} ${number(profit.abs())} ہے۔`,
      },
      rows: [
        row("Cost of one", "ایک کی لاگت", cost.toFixed(2)), row("Selling price", "فروخت کی قیمت", dish.price.toFixed(2)),
        row(profit.isNegative() ? "Loss on one" : "Profit on one", profit.isNegative() ? "ایک پر نقصان" : "ایک پر منافع", profit.abs().toFixed(2)),
        ...(dish.madeToOrder ? [
          row("Can be made now", "ابھی بن سکتے ہیں", number(portionsLeft(dish))),
          ...amounts,
        ] : []),
      ],
    };
  }

  if (kind === "prices") {
    const materials = shop.kitchen ? await db.material.findMany({ where: { isActive: true } }) : [];
    const material = matchName(asked, materials).resolved;
    const product = material ? null : await findProduct();
    const thing = material ?? product;
    if (!thing) throw nothing(`Whose prices? I found nothing called "${asked ?? ""}".`, "کس چیز کی قیمت؟ نام نہیں ملا۔");
    const buys = material
      ? (await db.materialEntry.findMany({ where: { materialId: material.id, type: "BUY" }, orderBy: [{ date: "desc" }, { id: "desc" }], take: 10 }))
        .map((entry) => ({ date: entry.date, cost: entry.unitCost }))
      : (await db.purchaseItem.findMany({
        where: { productId: product!.id, purchase: { status: "RECEIVED" } }, orderBy: [{ purchase: { date: "desc" } }, { id: "desc" }], take: 10,
        select: { costPrice: true, purchase: { select: { date: true } } },
      })).map((item) => ({ date: item.purchase.date, cost: item.costPrice }));
    const [last, before] = buys;
    return {
      title: { en: `What you paid for ${thing.name}`, ur: `${thing.name} کی قیمت خرید` },
      spoken: last ? {
        en: `Last price of ${thing.name}: ${money(last.cost).toFixed(2)} per ${units[thing.unit]} on ${day(last.date)}${before ? `. Before that: ${money(before.cost).toFixed(2)}` : ""}.`,
        ur: `${thing.name} کی آخری قیمت ${number(money(last.cost))}${before ? `، اس سے پہلے ${number(money(before.cost))}` : ""}۔`,
      } : { en: `No buying of ${thing.name} is written down yet.`, ur: `${thing.name} کی کوئی خریداری درج نہیں۔` },
      rows: buys.map((entry) => plainRow(day(entry.date), `${money(entry.cost).toFixed(2)} / ${units[thing.unit]}`)),
    };
  }

  if (kind === "customers") {
    const { customers, totalReceivable } = await listReceivables(db);
    const owing = customers.filter((customer) => customer.balance.gt(0)).sort((a, b) => b.balance.comparedTo(a.balance));
    return {
      title: { en: "Customers who owe you", ur: "جن گاہکوں سے لینا ہے" },
      spoken: {
        en: `${owing.length} customers owe you ${totalReceivable.toFixed(2)}.`, ur: `${owing.length} گاہکوں سے ${number(totalReceivable)} لینے ہیں۔`,
      },
      rows: owing.slice(0, 30).map((customer) => plainRow(customer.name, customer.balance.toFixed(2))),
    };
  }

  if (kind === "suppliers") {
    const suppliers = await db.supplier.findMany({ where: { isActive: true }, orderBy: { balanceOwed: "desc" } });
    const match = asked ? matchName(asked, suppliers) : null;
    if (match && !match.candidates.length) throw nothing(`There is no supplier called "${asked}".`, `${asked} نام کا کوئی سپلائر نہیں ملا۔`);
    const shown = (match?.resolved ? [match.resolved] : match?.candidates ?? suppliers.filter((supplier) => supplier.balanceOwed.gt(0)));
    const total = shown.reduce((sum, supplier) => sum.plus(supplier.balanceOwed), decimal(0));
    const who = shown.length === 1 ? shown[0].name : null;
    return {
      title: { en: "What you owe suppliers", ur: "سپلائروں کو دینا ہے" },
      spoken: who
        ? { en: `You owe ${who} ${total.toFixed(2)}.`, ur: `${who} کو ${number(total)} دینے ہیں۔` }
        : { en: `You owe your suppliers ${total.toFixed(2)}.`, ur: `سپلائروں کو کل ${number(total)} دینے ہیں۔` },
      rows: shown.slice(0, 30).map((supplier) => plainRow(supplier.name, supplier.balanceOwed.toFixed(2))),
    };
  }

  const { from, to, words } = periodOf(step.date, kind === "top_products" || kind === "purchases" ? "month" : "today");
  if (kind === "expenses") {
    const expenses = await db.expense.findMany({ where: { voidedAt: null, date: { gte: from, lte: to } }, include: { category: true }, orderBy: { date: "desc" } });
    const total = expenses.reduce((sum, expense) => sum.plus(expense.amount), decimal(0));
    return {
      title: { en: `Expenses · ${words.en}`, ur: `خرچے · ${words.ur}` },
      spoken: { en: `${words.en}: expenses were ${total.toFixed(2)}.`, ur: `${words.ur} کا خرچہ ${number(total)} ہے۔` },
      rows: expenses.slice(0, 30).map((expense) => plainRow(`${expense.description} · ${expense.category.name}`, expense.amount.toFixed(2))),
    };
  }

  const report = await buildReport(db, from, to, Intl.DateTimeFormat().resolvedOptions().timeZone);
  const { summary } = report;
  if (kind === "purchases") {
    const total = decimal(summary.purchases).plus(summary.materialsBought);
    return {
      title: { en: `Bought · ${words.en}`, ur: `خریداری · ${words.ur}` },
      spoken: { en: `${words.en}: you bought for ${total.toFixed(2)}.`, ur: `${words.ur} کی خریداری ${number(total)} ہے۔` },
      rows: [
        ...(shop.kitchen ? [row("Raw materials", "خام مال", summary.materialsBought)] : []),
        ...report.purchases.slice(0, 30).map((purchase) => plainRow(`${purchase.supplier} · ${day(purchase.date)}`, purchase.total)),
      ],
    };
  }
  if (kind === "top_products") {
    const best = report.products.slice(0, 10);
    return {
      title: { en: `Best sellers · ${words.en}`, ur: `زیادہ بکنے والی چیزیں · ${words.ur}` },
      spoken: best.length
        ? { en: `Best seller: ${best[0].name}, ${number(best[0].unitsSold)} sold.`, ur: `سب سے زیادہ ${best[0].name} بکا: ${number(best[0].unitsSold)}۔` }
        : { en: "Nothing was sold in that time.", ur: "اس دوران کچھ نہیں بکا۔" },
      rows: best.map((product) => plainRow(`${product.name} · ${number(product.unitsSold)}`, product.revenue)),
    };
  }
  if (asked) {
    const product = await findProduct();
    if (!product) throw nothing(`There is no product called "${asked}".`, `${asked} نام کی کوئی پروڈکٹ نہیں ملی۔`);
    const sold = report.products.find((entry) => entry.productId === product.id);
    const profit = decimal(sold?.estimatedProfit ?? 0);
    return {
      title: { en: `${product.name} · ${words.en}`, ur: `${product.name} · ${words.ur}` },
      spoken: {
        en: `${words.en}: ${number(sold?.unitsSold ?? "0")} ${product.name} sold for ${sold?.revenue ?? "0.00"}, ${profit.isNegative() ? "a loss" : "profit"} of ${profit.abs().toFixed(2)}.`,
        ur: `${words.ur} ${product.name} ${number(sold?.unitsSold ?? "0")} بکے، ${profit.isNegative() ? "نقصان" : "منافع"} ${number(profit.abs())}۔`,
      },
      rows: [
        row("Sold", "بکے", number(sold?.unitsSold ?? "0")), row("Sales", "فروخت", sold?.revenue ?? "0.00"),
        row("Cost", "لاگت", sold?.costOfGoods ?? "0.00"), row("Damaged or lost", "ضائع", sold?.waste ?? "0.00"),
        row(profit.isNegative() ? "Loss" : "Profit", profit.isNegative() ? "نقصان" : "منافع", profit.abs().toFixed(2)),
      ],
    };
  }
  const net = decimal(summary.netProfit);
  // Until these are finished once, their cost is missing and the profit looks too high.
  const missing = report.learning.join(", ");
  const result = net.isNegative() ? { en: "loss", ur: "نقصان" } : { en: "profit", ur: "منافع" };
  return {
    title: { en: `${kind === "sales" ? "Sales" : "Profit"} · ${words.en}`, ur: `${kind === "sales" ? "فروخت" : "منافع"} · ${words.ur}` },
    spoken: kind === "sales"
      ? { en: `${words.en}: sales were ${summary.grossRevenue} in ${summary.orders} bills.`, ur: `${words.ur} کی فروخت ${number(summary.grossRevenue)} ہے، ${summary.orders} بل۔` }
      : { en: `${words.en}: ${result.en} of ${net.abs().toFixed(2)} from sales of ${summary.grossRevenue}.${missing ? ` The cost of ${missing} is not in it yet.` : ""}`, ur: `${words.ur} کا ${result.ur} ${number(net.abs())} ہے۔ فروخت ${number(summary.grossRevenue)}۔${missing ? ` اس میں ابھی ${missing} کی لاگت شامل نہیں۔` : ""}` },
    rows: [
      row("Bills", "بل", String(summary.orders)), row("Sales", "فروخت", summary.grossRevenue),
      ...(decimal(summary.tax).isZero() ? [] : [row("Tax", "ٹیکس", summary.tax)]),
      row("Cost of what was sold", "بکی چیزوں کی لاگت", summary.costOfGoods), row("Damaged or wasted", "ضائع", summary.waste),
      row("Expenses", "خرچے", summary.expenseTotal), row(net.isNegative() ? "Loss" : "Profit", result.ur, net.abs().toFixed(2)),
    ],
  };
}

/** The page that was asked for. Whether this user may open it is decided where pages are opened. */
export function findPage(shop: VoiceShop, spoken: string | null | undefined) {
  const aliases: Record<string, string[]> = {
    Dashboard: ["home", "main page", "ڈیش بورڈ", "ہوم"], Sales: ["sale page", "pos", "checkout", "bill page", "سیل", "سیلز"], Orders: ["bills", "آرڈر", "آرڈرز"],
    "Raw materials": ["raw material", "materials", "ingredients", "خام مال"], Recipes: ["recipe", "dishes", "ریسیپی", "ترکیب"],
    "Activity log": ["activity", "logs", "log"], "Demo users": ["demo", "demos"], Accounts: ["users", "account", "user page", "اکاؤنٹس"],
    Profit: ["profit and loss", "منافع"], Inventory: ["stock", "اسٹاک", "انوینٹری"], Products: ["product", "پروڈکٹس", "پروڈکٹ"],
    Customers: ["customer", "گاہک"], Suppliers: ["supplier", "سپلائر"], Expenses: ["expense", "خرچے", "خرچہ"], Reports: ["report", "رپورٹ"],
    Settings: ["setting", "سیٹنگز", "سیٹنگ"], Categories: ["category", "کیٹیگری"], Purchases: ["purchase", "خریداری"],
  };
  const name = (spoken ?? "").replace(/\b(page|open|show|the)\b|صفحہ|پیج|کھولو/gi, " ");
  const page = matchName(name, PAGE_NAMES.map((name) => ({ id: name, name, aliases: aliases[name] }))).resolved;
  if (!page) throw new UserError("Which page? Say its name, for example \"open sales\".", 422, "کون سا صفحہ؟ نام بولیں۔");
  if ((page.id === "Raw materials" || page.id === "Recipes") && !shop.kitchen) {
    throw new UserError(`${page.id} is a page of cooking shops, and this shop is a mart.`, 422, "یہ صفحہ صرف کھانا پکانے والی دکان کے لیے ہے۔");
  }
  return page.id;
}
