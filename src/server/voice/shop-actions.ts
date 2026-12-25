import "server-only";

import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import { decimal, money } from "@/lib/decimal-math";
import type { AppRole, Feature } from "@/lib/access";
import { UserError } from "@/lib/user-error";
import {
  dishInput, expenseCategoryInput, materialBuyInput, materialEntryInput, materialInput, materialUpdateInput, productCategoryInput,
  purchaseInput, settingsInput, supplierInput, supplierPaymentInput, type voiceBrainResponseSchema,
} from "@/lib/validation";
import { voiceFormSchema, type VoiceForm, type VoiceFormField, type VoiceFormInput, type VoiceFormValues, type Words } from "@/lib/voice-form";
import { setCustomerArchived } from "@/server/services/customer-service";
import { deleteCategory, deleteExpense, deleteProduct, deleteSupplier } from "@/server/services/delete-service";
import {
  adjustMaterial, buyMaterials, createMaterial, dishCost, isLearning, recipeInclude, removeMaterial, removeMaterialEntry, saveDish,
} from "@/server/services/material-service";
import { normalizeText } from "@/server/services/normalize-text";
import { refundOrder } from "@/server/services/order-service";
import { findOrCreateCategory } from "@/server/services/product-service";
import { cancelPurchase, createPurchase, paySupplier, receivePurchase, unreceivePurchase } from "@/server/services/purchase-service";
import { matchName, matchScore, normalizeInputUnit } from "@/server/voice/resolve";

export type VoiceStep = z.infer<typeof voiceBrainResponseSchema>["result"];
type Client = Prisma.TransactionClient;
type Unit = "KG" | "PIECE" | "LITER";

/** The shop and the person a command belongs to. */
export type VoiceShop = {
  db: PrismaClient;
  userId: string;
  role: AppRole;
  features: Feature[];
  kitchen: boolean;
  /** The shop learns the amounts of its recipes by itself. */
  average: boolean;
  checkAmount: (value: string | null | undefined, field: string) => void;
};
type SaveContext = Omit<VoiceShop, "db"> & { db: Client; draftId: string; values: VoiceFormValues };
type Prepared = { form: VoiceForm; needsReview: boolean };
type Saved = {
  resultRef: string;
  recordId: string | number;
  message: Words;
  /** What undoVoiceForm needs; without it the change cannot be undone. */
  undo?: Undo;
};

const entriesSchema = z.array(z.object({ materialId: z.number(), entryId: z.number() }));
const costsSchema = z.array(z.object({ productId: z.number(), before: z.string().nullable(), after: z.string() }));
const undoSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("buy"), entries: entriesSchema, newMaterials: z.array(z.number()),
    purchaseId: z.string().nullable(), costs: costsSchema, newSupplierId: z.number().nullable(),
  }),
  z.object({ type: z.literal("stock"), entries: entriesSchema }),
  z.object({
    type: z.literal("dish"), id: z.number(), newMaterials: z.array(z.number()),
    previous: z.object({
      name: z.string(), category: z.string(), price: z.string(), makes: z.string(),
      ingredients: z.array(z.object({ materialId: z.number(), quantity: z.string().optional(), share: z.string().optional() })),
    }).nullable(),
  }),
  z.object({ type: z.literal("materials"), ids: z.array(z.number()) }),
  z.object({ type: z.literal("supplier"), id: z.number() }),
  z.object({ type: z.literal("supplierPayment"), id: z.string(), supplierId: z.number() }),
  z.object({ type: z.literal("receive"), id: z.string(), costs: costsSchema }),
  z.object({ type: z.literal("category"), id: z.number(), expense: z.boolean() }),
  z.object({ type: z.literal("archived"), id: z.string() }),
  z.object({ type: z.literal("change"), record: z.string(), field: z.string(), before: z.string(), after: z.string() }),
]);
type Undo = z.infer<typeof undoSchema>;

// ---------- Small helpers ----------

export function requireFeature(shop: Pick<VoiceShop, "role" | "features">, feature: Feature, adminOnly = false) {
  if (shop.role === "CASHIER" || !shop.features.includes(feature) || (adminOnly && shop.role !== "ADMIN")) {
    throw new UserError("Your role cannot use voice for this action.", 403, "آپ کو اس کام کی اجازت نہیں ہے۔");
  }
}

function requireKitchen(shop: Pick<VoiceShop, "kitchen">) {
  if (!shop.kitchen) {
    throw new UserError(
      "Recipes and raw materials are for cooking shops, and this shop is set up as a mart. The super admin can change that on the Accounts page.",
      422,
      "ترکیبیں اور خام مال صرف کھانا پکانے والی دکان کے لیے ہیں۔ سپر ایڈمن اسے اکاؤنٹس میں بدل سکتا ہے۔",
    );
  }
}

const unclear = (en: string, ur: string) => new UserError(en, 422, ur);
const same = (left: string, right: string) => normalizeText(left) === normalizeText(right);
const plain = (value: Prisma.Decimal | string) => decimal(value).toDecimalPlaces(4).toString();
const field = (key: string, en: string, ur: string, type: VoiceFormField["type"], more: Partial<VoiceFormField> = {}) =>
  ({ key, label: { en, ur }, type, ...more });
const names = (rows: { name: string }[]) => rows.map(({ name }) => ({ value: name, label: name }));

const UNIT_NAMES: Record<Unit, string> = { KG: "kg", LITER: "liter", PIECE: "piece" };
/** How much of a stock unit one spoken unit is. */
const INPUT_UNITS: Record<string, { base: Unit; size: string; label: string }> = {
  KG: { base: "KG", size: "1", label: "kg" },
  GRAM: { base: "KG", size: "0.001", label: "gram" },
  LITER: { base: "LITER", size: "1", label: "liter" },
  ML: { base: "LITER", size: "0.001", label: "ml" },
  PIECE: { base: "PIECE", size: "1", label: "piece" },
  DOZEN: { base: "PIECE", size: "12", label: "dozen" },
};
const unitOptions = Object.entries(INPUT_UNITS).map(([value, unit]) => ({ value, label: unit.label }));
const unitField = field("unit", "Unit", "اکائی", "select", { options: unitOptions, required: true });
const amountText = (quantity: Prisma.Decimal, unit: Unit) => unit === "PIECE" ? plain(quantity) : `${plain(quantity)} ${UNIT_NAMES[unit]}`;

function readNumber(text: string | undefined, what: string) {
  if (!text || !/^\d+(?:\.\d+)?$/.test(text)) throw new UserError(`Enter ${what} as a number.`, 422);
  return decimal(text);
}

function readQuantity(row: Record<string, string>, name: string, unit: Unit, allowZero = false) {
  const spoken = INPUT_UNITS[row.unit];
  if (!spoken) throw new UserError(`Choose the unit of ${name}.`, 422);
  if (spoken.base !== unit) throw new UserError(`${name} is measured in ${UNIT_NAMES[unit]}.`, 422);
  const quantity = readNumber(row.quantity, `the quantity of ${name}`).mul(spoken.size);
  if (!allowZero && !quantity.gt(0)) throw new UserError(`Enter the quantity of ${name}.`, 422);
  if (quantity.gt(1_000_000)) throw new UserError(`The quantity of ${name} is too large.`, 422);
  return quantity;
}

const buyExample = ({ name, unit }: { name: string; unit: Unit }) => `"bought ${unit === "PIECE" ? "50" : `5 ${UNIT_NAMES[unit]}`} ${name} for 2000"`;

type Thing = { kind: "material" | "product"; id: number; name: string; unit: Unit; aliases?: string[] };

/** Everything that has a stock of its own: raw materials and ready goods. Dishes have none. */
async function stockedThings(client: Client | PrismaClient, kitchen: boolean): Promise<Thing[]> {
  const [products, materials] = await Promise.all([
    client.product.findMany({
      where: { isActive: true, isSystem: false, trackStock: true },
      select: { id: true, name: true, unit: true, aliases: { select: { alias: true } } },
      orderBy: { name: "asc" },
    }),
    kitchen ? client.material.findMany({ where: { isActive: true }, select: { id: true, name: true, unit: true }, orderBy: { name: "asc" } }) : [],
  ]);
  return [
    ...materials.map((row) => ({ kind: "material" as const, ...row })),
    ...products.map(({ aliases, ...row }) => ({ kind: "product" as const, ...row, aliases: aliases.map(({ alias }) => alias) })),
  ];
}

/** Like matchName, but "bun" is also certain when only one name, such as "Burger bun", has that word. */
function matchStocked(spoken: string, things: Thing[]) {
  const match = matchName(spoken, things);
  const words = normalizeText(spoken).split(" ");
  const complete = match.candidates.filter((thing) => words.every((word) => normalizeText(thing.name).split(" ").includes(word)));
  return { ...match, resolved: match.resolved ?? (complete.length === 1 ? complete[0] : null) };
}

const materialsOnly = async (client: Client | PrismaClient) => (await stockedThings(client, true)).filter((row) => row.kind === "material");

/** The unit to show: the spoken one, or else the one the thing is kept in. */
function unitFor(spoken: string | null | undefined, thing: { unit: Unit } | null) {
  return (spoken ? normalizeInputUnit(spoken) : null) ?? thing?.unit ?? "PIECE";
}

const unsure = (step: VoiceStep) => step.needs_review || (step.confidence !== undefined && step.confidence < 0.7);

function ready(form: VoiceFormInput, needsReview: boolean): Prepared {
  return { form: voiceFormSchema.parse(form), needsReview };
}

async function newMaterial(context: SaveContext, name: string, unitName: string) {
  requireFeature(context, "Inventory");
  const unit = INPUT_UNITS[unitName]?.base;
  if (!unit) throw new UserError(`Choose the unit of ${name}.`, 422);
  const material = await createMaterial(context.db, materialInput.parse({ name, unit }), context.userId);
  return { kind: "material" as const, id: material.id, name: material.name, unit: material.unit };
}

// ---------- Which stock is meant ----------

/** Splits a stock command of a cooking shop into raw materials and ready goods. */
export async function splitStockStep(shop: VoiceShop, step: VoiceStep) {
  const [materials, products] = await Promise.all([
    materialsOnly(shop.db),
    shop.db.product.findMany({
      where: { isActive: true, isSystem: false }, select: { name: true, aliases: { select: { alias: true } } },
    }),
  ]);
  const isMaterial = (name: string) => {
    const best = Math.max(0, ...materials.map((row) => matchScore(name, row)));
    const product = Math.max(0, ...products.map((row) => matchScore(name, { name: row.name, aliases: row.aliases.map(({ alias }) => alias) })));
    // Something new that comes into a kitchen is most likely an ingredient.
    return best >= 0.5 && best >= product || (step.action === "add_stock" && product < 0.5);
  };
  return {
    materials: step.items.filter((item) => isMaterial(item.name)),
    products: step.items.filter((item) => !isMaterial(item.name)),
  };
}

/** Stock of the raw materials that were asked for, or of those that run out first. */
export async function materialStock(shop: VoiceShop, items: VoiceStep["items"]) {
  const materials = await shop.db.material.findMany({ where: { isActive: true }, orderBy: { stock: "asc" } });
  const wanted = items.length
    ? materials.filter((row) => items.some((item) => matchName(item.name, materials).candidates.some((match) => match.id === row.id)))
    : materials;
  return wanted.slice(0, 10).map((row) => ({ name: row.name, stock: plain(row.stock.toDecimalPlaces(3)), unit: row.unit }));
}

// ---------- The actions ----------

type FormAction = {
  prepare: (shop: VoiceShop, step: VoiceStep) => Promise<Prepared>;
  save: (context: SaveContext) => Promise<Saved>;
};

/** The amount a person gave. In a shop that learns, the saved one may be the average instead. */
function typedAmount(average: boolean, item: { quantity: Prisma.Decimal; typedQuantity: Prisma.Decimal | null }) {
  const quantity = average ? item.typedQuantity : item.quantity;
  return quantity?.gt(0) ? plain(quantity) : undefined;
}

const addRecipe: FormAction = {
  async prepare(shop, step) {
    requireKitchen(shop);
    requireFeature(shop, "Products");
    const [materials, dishes, categories] = await Promise.all([
      materialsOnly(shop.db),
      shop.db.product.findMany({ where: { isActive: true, isSystem: false }, include: { category: true, ...recipeInclude } }),
      shop.db.category.findMany({ select: { name: true }, orderBy: { name: "asc" } }),
    ]);
    const match = matchName(step.name, dishes);
    const only = match.candidates.length === 1 ? match.candidates[0] : null;
    // "Add cheese to the burger recipe" means the only burger there is.
    const existing = match.resolved && match.resolved.score >= 0.95 ? match.resolved : !step.amount && only?.madeToOrder ? only : null;
    const rows = (existing?.recipe ?? []).map((item) => ({
      item: item.material.name, quantity: typedAmount(shop.average, item) ?? "", unit: item.material.unit as string,
    }));
    let missing = false;
    const unknown: string[] = [];
    for (const item of step.items) {
      const found = matchStocked(item.name, materials);
      const material = found.resolved;
      if (!item.quantity && !shop.average) missing = true;
      if (!material) unknown.push(item.name);
      const row = { item: material?.name ?? found.candidates[0]?.name ?? item.name, quantity: item.quantity ?? "", unit: unitFor(item.unit, material) };
      const index = rows.findIndex((other) => same(other.item, row.item));
      if (index >= 0) rows[index] = row;
      else rows.push(row);
    }
    const price = step.amount ?? existing?.price.toFixed(2) ?? "";
    return ready({
      title: existing
        ? { en: `Change the recipe of ${existing.name}?`, ur: `${existing.name} کی ترکیب بدلیں؟` }
        : missing || !price || !rows.length
          ? shop.average
            ? { en: "Tell me what goes in, and the selling price.", ur: "بتائیں اس میں کیا ڈلتا ہے، اور فروخت کی قیمت۔" }
            : { en: "Tell me how much of each thing goes in, and the selling price.", ur: "ہر چیز کی مقدار اور فروخت کی قیمت لکھیں۔" }
          : unknown.length
            ? { en: `Is this right? Not in your raw materials yet: ${unknown.join(", ")}.`, ur: `کیا یہ ٹھیک ہے؟ یہ ابھی خام مال میں نہیں: ${unknown.join("، ")}۔` }
          : { en: "Save this recipe?", ur: "یہ ترکیب محفوظ کریں؟" },
      hint: shop.average ? {
        en: "Leave a quantity empty if you do not know it: the software works it out. A new name is added to your raw materials.",
        ur: "مقدار معلوم نہ ہو تو خالی چھوڑ دیں، سافٹ ویئر خود نکال لے گا۔ نیا نام خام مال میں شامل ہو جائے گا۔",
      } : {
        en: "Pick a raw material from the list. A new name is added to your raw materials.",
        ur: "فہرست سے خام مال چنیں۔ نیا نام خام مال میں شامل ہو جائے گا۔",
      },
      fields: [
        field("name", "Dish name", "ڈش کا نام", "text", { required: true }),
        field("price", "Selling price", "فروخت کی قیمت", "number", { required: true }),
        ...(shop.average ? [] : [field("makes", "How many it makes", "کتنے بنتے ہیں", "number", { required: true })]),
        field("category", "Category", "قسم", "text", { options: names(categories), required: true }),
      ],
      columns: [
        field("item", "Raw material", "خام مال", "text", { options: names(materials), required: true }),
        field("quantity", "Quantity", "مقدار", "number", { required: !shop.average }),
        unitField,
      ],
      values: {
        fields: {
          name: existing?.name ?? step.name ?? "",
          price,
          ...(shop.average ? {} : { makes: step.count ?? (existing?.recipe.length ? plain(existing.recipeYield) : "1") }),
          category: existing?.category.name ?? "General",
        },
        rows: rows.length ? rows : [{ item: "", quantity: "", unit: "KG" }],
      },
    }, unsure(step) || Boolean(existing) || missing || unknown.length > 0 || !price || !rows.length || !step.name);
  },
  async save(context) {
    const { db, values } = context;
    requireKitchen(context);
    requireFeature(context, "Products");
    context.checkAmount(values.fields.price, "Price");
    const materials: Thing[] = await materialsOnly(db);
    const added: Thing[] = [];
    const used = new Map<number, Prisma.Decimal | null>();
    for (const row of values.rows) {
      if (!row.item) throw new UserError("Enter the name of every raw material, or remove the empty line.", 422);
      let material = [...materials, ...added].find((candidate) => same(candidate.name, row.item));
      if (!material) {
        material = await newMaterial(context, row.item, row.unit);
        added.push(material);
      }
      const quantity = context.average && !row.quantity ? null : readQuantity(row, material.name, material.unit);
      const before = used.get(material.id);
      used.set(material.id, before && quantity ? before.plus(quantity) : before ?? quantity);
    }
    const input = dishInput.parse({
      name: values.fields.name,
      category: values.fields.category,
      price: values.fields.price,
      makes: context.average ? 1 : values.fields.makes,
      ingredients: [...used].map(([materialId, quantity]) => ({ materialId, ...(quantity ? { quantity: plain(quantity) } : {}) })),
    });
    const existing = (await db.product.findMany({ where: { isActive: true, isSystem: false }, include: { category: true, recipe: true } }))
      .find((product) => same(product.name, input.name));
    const dish = await saveDish(db, input, existing?.id);
    const cost = dishCost(dish);
    const profit = dish.price.minus(cost);
    const newNames = added.map(({ name }) => name).join(", ");
    return {
      resultRef: `dish:${dish.id}`,
      recordId: dish.id,
      message: {
        en: `Recipe ${dish.name} saved. ` + (newNames
          ? `New raw materials: ${newNames}. Say what you paid for them, for example ${buyExample(added[0])}, so the cost is right.`
          : isLearning(dish) ? "I will work out how much goes in: just say when something is finished."
          : `One costs ${cost.toFixed(2)} and sells for ${dish.price.toFixed(2)}: ${profit.isNegative() ? "a loss" : "profit"} of ${profit.abs().toFixed(2)}.`),
        ur: `${dish.name} کی ترکیب محفوظ ہو گئی۔ ` + (newNames
          ? `نیا خام مال: ${newNames}۔ اس کی قیمت خرید بھی بتائیں۔`
          : isLearning(dish) ? "مقدار میں خود نکال لوں گا، بس بتا دیں جب کوئی چیز ختم ہو۔"
          : `ایک کی لاگت ${plain(cost)} اور ${profit.isNegative() ? "نقصان" : "منافع"} ${plain(profit.abs())} ہے۔`),
      },
      ...(existing && !existing.madeToOrder ? {} : {
        undo: {
          type: "dish" as const, id: dish.id, newMaterials: added.map(({ id }) => id),
          previous: existing ? {
            name: existing.name, category: existing.category.name, price: existing.price.toFixed(2), makes: plain(existing.recipeYield),
            ingredients: existing.recipe.map((item) => ({
              materialId: item.materialId, quantity: typedAmount(context.average, item), share: plain(item.share),
            })),
          } : null,
        },
      }),
    };
  },
};

const CASH_SUPPLIER = "Cash purchase";

const buy: FormAction = {
  async prepare(shop, step) {
    const [things, suppliers] = await Promise.all([
      stockedThings(shop.db, shop.kitchen),
      shop.db.supplier.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    ]);
    if (!step.items.length) throw unclear("Say what you bought, how much and for how much money.", "بتائیں کیا خریدا، کتنا اور کتنے کا۔");
    let doubtful = false;
    let goods = false;
    const rows = step.items.map((item) => {
      const match = matchName(item.name, things);
      const thing = match.resolved;
      if (!thing && !shop.kitchen && !match.candidates.length) {
        throw unclear(
          `There is no product called "${item.name}". Create it first, or say the name as it is in your list.`,
          `${item.name} نام کی کوئی پروڈکٹ نہیں ملی۔ پہلے اسے بنائیں یا صحیح نام بولیں۔`,
        );
      }
      goods ||= thing ? thing.kind === "product" : !shop.kitchen;
      const each = item.price ?? item.cost_price;
      const total = item.total ??
        (each && item.quantity ? money(decimal(each).mul(item.quantity)).toString() : step.items.length === 1 ? step.amount ?? "" : "");
      if (!thing || !item.quantity || !total) doubtful = true;
      return { item: thing?.name ?? match.candidates[0]?.name ?? item.name, quantity: item.quantity ?? "", unit: unitFor(item.unit, thing), total };
    });
    requireFeature(shop, goods ? "Purchases" : "Inventory");
    const supplier = matchName(step.name, suppliers);
    const supplierName = supplier.resolved?.name ?? step.name ?? "";
    const priceMissing = rows.some((row) => !row.total);
    return ready({
      title: priceMissing
        ? { en: "How much did you pay?", ur: "کتنے پیسے دیے؟" }
        : { en: "Save this buying?", ur: "یہ خریداری محفوظ کریں؟" },
      ...(shop.kitchen ? { hint: {
        en: "A name that is not in the list is added to your raw materials.", ur: "جو نام فہرست میں نہیں وہ خام مال میں شامل ہو جائے گا۔",
      } } : {}),
      fields: [
        field("supplier", "Bought from (optional)", "کس سے خریدا (اختیاری)", "text", { options: names(suppliers) }),
        field("paid", "Payment", "ادائیگی", "select", {
          required: true, options: [{ value: "ALL", label: "Paid / ادا کر دیا" }, { value: "NONE", label: "On credit / ادھار" }],
        }),
        field("date", "Date", "تاریخ", "date", { required: true }),
      ],
      columns: [
        field("item", "What", "چیز", "text", { options: names(things), required: true }),
        field("quantity", "Quantity", "مقدار", "number", { required: true }),
        unitField,
        field("total", "Total paid", "کل قیمت", "number", { required: true }),
      ],
      values: {
        fields: { supplier: supplierName, paid: step.payment === "credit" ? "NONE" : "ALL", date: spokenDate(step.date) },
        rows,
      },
    }, unsure(step) || doubtful || (step.payment === "credit" && goods && !supplierName) ||
      Boolean(step.name && !supplier.resolved && supplier.candidates.length));
  },
  async save(context) {
    const { db, values, userId } = context;
    const things = await stockedThings(db, context.kitchen);
    const materials = new Map<number, { quantity: Prisma.Decimal; total: Prisma.Decimal }>();
    const products = new Map<number, { quantity: Prisma.Decimal; total: Prisma.Decimal }>();
    const newMaterials: number[] = [];
    const bought: string[] = [];
    for (const row of values.rows) {
      let thing = things.find((candidate) => same(candidate.name, row.item));
      if (!thing) {
        if (!context.kitchen) throw new UserError(`There is no product called ${row.item || "that"}. Choose one from the list.`, 422);
        if (!row.item) throw new UserError("Enter what you bought, or remove the empty line.", 422);
        thing = await newMaterial(context, row.item, row.unit);
        things.push(thing);
        newMaterials.push(thing.id);
      }
      const quantity = readQuantity(row, thing.name, thing.unit);
      const total = readNumber(row.total, `what you paid for ${thing.name}`);
      context.checkAmount(total.toString(), "Amount");
      const group = thing.kind === "material" ? materials : products;
      const before = group.get(thing.id);
      group.set(thing.id, { quantity: quantity.plus(before?.quantity ?? 0), total: total.plus(before?.total ?? 0) });
      bought.push(`${amountText(quantity, thing.unit)} ${thing.name}`);
    }
    const supplierName = values.fields.supplier ?? "";
    const onCredit = values.fields.paid === "NONE";
    const day = readDate(values.fields.date);

    let entries: { materialId: number; entryId: number }[] = [];
    if (materials.size) {
      requireFeature(context, "Inventory");
      const note = [supplierName && `From ${supplierName}`, onCredit && "not paid yet"].filter(Boolean).join(", ");
      entries = await buyMaterials(db, materialBuyInput.parse({
        date: day, note: note || undefined,
        items: [...materials].map(([materialId, item]) => ({ materialId, quantity: plain(item.quantity), total: item.total.toString() })),
      }), userId);
    }

    let purchaseId: string | null = null;
    let costs: z.infer<typeof costsSchema> = [];
    let newSupplierId: number | null = null;
    let total = [...materials.values()].reduce((sum, item) => sum.plus(item.total), decimal(0));
    if (products.size) {
      requireFeature(context, "Purchases");
      if (onCredit && !supplierName) throw new UserError("Say which supplier you owe the money to.", 422);
      const wanted = supplierName || CASH_SUPPLIER;
      const suppliers = await db.supplier.findMany({ where: { isActive: true }, select: { id: true, name: true } });
      let supplier = suppliers.find((candidate) => same(candidate.name, wanted));
      if (!supplier) {
        supplier = await db.supplier.create({ data: { name: wanted }, select: { id: true, name: true } });
        newSupplierId = supplier.id;
      }
      const items = [...products].map(([productId, item]) => ({
        productId, quantity: item.quantity.toString(), costPrice: money(item.total.div(item.quantity)).toFixed(2),
      }));
      const goodsTotal = items.reduce((sum, item) => sum.plus(money(decimal(item.costPrice).mul(item.quantity))), decimal(0));
      const purchase = await createPurchase(db, purchaseInput.parse({
        invoiceNumber: `VOICE-${context.draftId.slice(0, 8).toUpperCase()}`, supplierId: supplier.id, date: day, items,
        amountPaid: onCredit ? "0" : goodsTotal.toFixed(2), paymentMethod: "CASH",
      }));
      purchaseId = purchase.id;
      costs = (await receivePurchase(db, purchase.id, userId)).costs;
      total = total.plus(purchase.total);
    }
    const from = products.size ? supplierName || CASH_SUPPLIER : supplierName;
    return {
      resultRef: purchaseId ? `purchase:${purchaseId}` : `materials:${entries[0]?.materialId ?? 0}`,
      recordId: purchaseId ?? entries[0]?.materialId ?? 0,
      message: {
        en: `Bought ${bought.join(", ")}${from ? ` from ${from}` : ""} for ${total.toFixed(2)}${onCredit ? ", on credit" : ""}. Stock and costs are updated.`,
        ur: `${bought.join("، ")} کی خریداری ${plain(total)} روپے میں لکھ دی۔${onCredit ? " رقم ادھار ہے۔" : ""} اسٹاک اور لاگت بدل گئی۔`,
      },
      undo: { type: "buy", entries, newMaterials, purchaseId, costs, newSupplierId },
    };
  },
};

function localDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function spokenDate(value: string | null | undefined) {
  const date = value ? new Date(value) : new Date();
  return localDate(Number.isNaN(date.getTime()) ? new Date() : date);
}

function readDate(value: string | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new UserError("Enter the date.", 422);
  if (value === localDate(new Date())) return new Date();
  const day = new Date(`${value}T12:00:00`);
  if (Number.isNaN(day.getTime()) || day > new Date()) throw new UserError("The date cannot be in the future.", 422);
  return day;
}

/** Rows with an existing thing and an amount, for waste and counting. */
async function stockRows(shop: VoiceShop, step: VoiceStep, things: Thing[]) {
  if (!step.items.length) throw unclear("Which one? Say its name too.", "کون سی چیز؟ نام بھی بولیں۔");
  let doubtful = false;
  const rows = step.items.map((item) => {
    const match = matchStocked(item.name, things);
    if (!match.candidates.length) {
      throw unclear(
        `There is no ${shop.kitchen ? "raw material or product" : "product"} with its own stock called "${item.name}".`,
        `${item.name} نام کی کوئی چیز اسٹاک میں نہیں ملی۔`,
      );
    }
    if (!match.resolved || !item.quantity) doubtful = true;
    return {
      item: match.resolved ? `${match.resolved.kind}:${match.resolved.id}` : "",
      quantity: item.quantity ?? "",
      unit: unitFor(item.unit, match.resolved ?? match.candidates[0]),
    };
  });
  const options = things.map((thing) => ({ value: `${thing.kind}:${thing.id}`, label: `${thing.name} (${UNIT_NAMES[thing.unit]})` }));
  return { rows, doubtful, options };
}

const stockColumns = (options: { value: string; label: string }[]) => [
  field("item", "What", "چیز", "select", { options, required: true }),
  field("quantity", "Quantity", "مقدار", "number", { required: true }),
  unitField,
];

/** Raw materials that were spoiled, spilled or eaten: a loss at their average price. */
const wasteMaterial: FormAction = {
  async prepare(shop, step) {
    requireFeature(shop, "Inventory");
    const { rows, doubtful, options } = await stockRows(shop, step, await materialsOnly(shop.db));
    return ready({
      title: { en: "Save this as waste?", ur: "اسے ضائع لکھیں؟" },
      columns: stockColumns(options),
      values: { fields: {}, rows },
    }, unsure(step) || doubtful);
  },
  async save(context) {
    requireFeature(context, "Inventory");
    const materials = await materialsOnly(context.db);
    const entries: z.infer<typeof entriesSchema> = [];
    const messages: Words[] = [];
    for (const row of context.values.rows) {
      const material = materials.find((candidate) => `material:${candidate.id}` === row.item);
      if (!material) throw new UserError("Choose a raw material.", 422);
      const quantity = readQuantity(row, material.name, material.unit);
      const entry = await adjustMaterial(context.db, material.id, materialEntryInput.parse({ type: "WASTE", quantity: plain(quantity) }), context.userId);
      if (entry) entries.push(entry);
      const { stock, averageCost } = await context.db.material.findUniqueOrThrow({ where: { id: material.id } });
      messages.push({
        en: `${amountText(quantity, material.unit)} ${material.name} wasted, a loss of ${money(quantity.mul(averageCost)).toFixed(2)}. ${amountText(stock, material.unit)} left.`,
        ur: `${material.name} ${amountText(quantity, material.unit)} ضائع لکھ دیا۔ نقصان ${plain(money(quantity.mul(averageCost)))}۔ باقی ${amountText(stock, material.unit)}۔`,
      });
    }
    return stockSaved(entries, messages);
  },
};

function stockSaved(entries: z.infer<typeof entriesSchema>, messages: Words[], id = entries[0]?.materialId ?? 0): Saved {
  return {
    resultRef: `stock:${id}`,
    recordId: id,
    message: { en: messages.map(({ en }) => en).join(" "), ur: messages.map(({ ur }) => ur).join(" ") },
    undo: { type: "stock", entries },
  };
}

const setStock: FormAction = {
  async prepare(shop, step) {
    requireFeature(shop, "Inventory");
    const { rows, doubtful, options } = await stockRows(shop, step, await stockedThings(shop.db, shop.kitchen));
    return ready({
      title: rows.every((row) => row.quantity && Number(row.quantity) === 0)
        ? { en: "Is this finished?", ur: "کیا یہ ختم ہو گیا؟" } : { en: "Set the stock to this?", ur: "اسٹاک اتنا کر دیں؟" },
      columns: stockColumns(options),
      values: { fields: {}, rows },
    }, unsure(step) || doubtful);
  },
  async save(context) {
    const { db, userId } = context;
    requireFeature(context, "Inventory");
    const things = await stockedThings(db, context.kitchen);
    const entries: z.infer<typeof entriesSchema> = [];
    const messages: Words[] = [];
    let first = 0;
    for (const row of context.values.rows) {
      const thing = things.find((candidate) => `${candidate.kind}:${candidate.id}` === row.item);
      if (!thing) throw new UserError("Choose something from the list.", 422);
      first ||= thing.id;
      const counted = readQuantity(row, thing.name, thing.unit, true);
      if (thing.kind === "material") {
        const entry = await adjustMaterial(db, thing.id, materialEntryInput.parse({ type: "COUNT", quantity: plain(counted) }), userId);
        if (entry) entries.push(entry);
        if (entry?.use) {
          const { used, sold } = entry.use;
          messages.push({
            en: `${thing.name}: ${amountText(used, thing.unit)} used for ${plain(sold)} sold, ${amountText(counted, thing.unit)} left.${sold.gt(0) ? " The average is updated." : ""}`,
            ur: `${thing.name}: ${amountText(used, thing.unit)} استعمال ہوا، ${plain(sold)} فروخت ہوئے، باقی ${amountText(counted, thing.unit)}۔${sold.gt(0) ? " اوسط اپ ڈیٹ ہو گئی۔" : ""}`,
          });
          continue;
        }
      } else {
        if (thing.unit === "PIECE" && !counted.isInteger()) throw new UserError(`${thing.name} is counted in whole pieces.`, 422);
        const product = await db.product.findUniqueOrThrow({ where: { id: thing.id } });
        const change = counted.toDecimalPlaces(3).minus(product.stock);
        if (!change.isZero()) {
          await db.product.update({ where: { id: thing.id }, data: { stock: { increment: change } } });
          await db.stockMovement.create({
            data: {
              productId: thing.id, userId, type: "ADJUSTMENT", quantity: change, unitCost: product.costPrice,
              reason: "CORRECTION", note: "Counted", source: "voice", voiceDraftId: context.draftId,
            },
          });
        }
      }
      messages.push({
        en: `${thing.name}: stock is now ${amountText(counted, thing.unit)}.`, ur: `${thing.name} کا اسٹاک اب ${amountText(counted, thing.unit)} ہے۔`,
      });
    }
    return stockSaved(entries, messages, first);
  },
};

const addMaterial: FormAction = {
  async prepare(shop, step) {
    requireKitchen(shop);
    requireFeature(shop, "Inventory");
    const spoken = step.items.length ? step.items : step.name ? [{ name: step.name, unit: null }] : [];
    if (!spoken.length) throw unclear("Which raw material? Say its name too.", "کون سا خام مال؟ نام بھی بولیں۔");
    return ready({
      title: { en: "Add to your raw materials?", ur: "خام مال میں شامل کریں؟" },
      hint: { en: "The unit cannot be changed later.", ur: "اکائی بعد میں نہیں بدل سکتی۔" },
      columns: [field("item", "Raw material", "خام مال", "text", { required: true }), unitField],
      values: { fields: {}, rows: spoken.map((item) => ({ item: item.name, unit: unitFor(item.unit, null) })) },
    }, unsure(step) || spoken.some((item) => !item.unit));
  },
  async save(context) {
    requireKitchen(context);
    const added: Thing[] = [];
    for (const row of context.values.rows) {
      if (!row.item) throw new UserError("Enter the name of the raw material.", 422);
      added.push(await newMaterial(context, row.item, row.unit));
    }
    if (!added.length) throw new UserError("Enter the name of the raw material.", 422);
    const list = added.map(({ name }) => name).join(", ");
    return {
      resultRef: `material:${added[0].id}`,
      recordId: added[0].id,
      message: {
        en: `Raw material ${list} added. When you buy it, say for example ${buyExample(added[0])}.`,
        ur: `خام مال ${list} شامل کر دیا۔`,
      },
      undo: { type: "materials", ids: added.map(({ id }) => id) },
    };
  },
};

const refundBill: FormAction = {
  async prepare(shop, step) {
    requireFeature(shop, "Orders");
    const customers = step.customer
      ? matchName(step.customer, await shop.db.customer.findMany({ where: { archived: false }, select: { id: true, name: true } })).candidates
      : [];
    const orders = step.customer && !customers.length ? [] : await shop.db.order.findMany({
      where: { status: "COMPLETED", ...(customers.length ? { customerId: { in: customers.map(({ id }) => id) } } : {}) },
      orderBy: { createdAt: "desc" },
      take: 20,
      include: { items: { select: { quantity: true, productName: true } }, customer: { select: { name: true } } },
    });
    if (!orders.length) {
      throw unclear(`There is no ${step.customer ? `bill of ${step.customer}` : "bill"} to refund.`, "واپس کرنے کے لیے کوئی بل نہیں ملا۔");
    }
    return ready({
      title: { en: "Refund this bill?", ur: "یہ بل واپس کریں؟" },
      button: { en: "Refund", ur: "واپس کریں" },
      hint: {
        en: "The money goes back to the customer. This cannot be undone.", ur: "رقم گاہک کو واپس ہو گی۔ یہ دوبارہ بحال نہیں ہو سکتا۔",
      },
      danger: true,
      fields: [field("order", "Bill", "بل", "select", {
        required: true,
        options: orders.map((order) => ({
          value: order.id,
          label: [
            order.items.map((item) => `${plain(item.quantity)} ${item.productName}`).join(", ").slice(0, 60), order.total.toFixed(2),
            order.customer?.name, order.createdAt.toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" }),
          ].filter(Boolean).join(" · "),
        })),
      })],
      values: { fields: { order: orders[0].id }, rows: [] },
    }, true);
  },
  async save(context) {
    requireFeature(context, "Orders");
    const order = await refundOrder(context.db, context.values.fields.order, context.userId);
    return {
      resultRef: `order:${order.id}`,
      recordId: order.id,
      message: { en: `Bill ${order.orderNumber} refunded: ${order.total.toFixed(2)}.`, ur: `بل واپس کر دیا۔ رقم ${plain(order.total)}۔` },
    };
  },
};

const addSupplier: FormAction = {
  async prepare(shop, step) {
    requireFeature(shop, "Suppliers");
    return ready({
      title: { en: "Add this supplier?", ur: "یہ سپلائر شامل کریں؟" },
      fields: [field("name", "Supplier name", "سپلائر کا نام", "text", { required: true }), field("phone", "Phone (optional)", "فون (اختیاری)", "text")],
      values: { fields: { name: step.name ?? step.customer ?? "", phone: step.value ?? "" }, rows: [] },
    }, unsure(step) || !(step.name ?? step.customer));
  },
  async save(context) {
    requireFeature(context, "Suppliers");
    const input = supplierInput.parse({ name: context.values.fields.name, phone: context.values.fields.phone || null });
    const existing = await context.db.supplier.findMany({ where: { isActive: true }, select: { name: true } });
    if (existing.some(({ name }) => same(name, input.name))) {
      throw new UserError(`${input.name} is already in your suppliers.`, 409, "یہ سپلائر پہلے سے موجود ہے۔");
    }
    const supplier = await context.db.supplier.create({ data: input });
    return {
      resultRef: `supplier:${supplier.id}`,
      recordId: supplier.id,
      message: { en: `Supplier ${supplier.name} added.`, ur: `سپلائر ${supplier.name} شامل کر دیا۔` },
      undo: { type: "supplier", id: supplier.id },
    };
  },
};

const payTheSupplier: FormAction = {
  async prepare(shop, step) {
    requireFeature(shop, "Suppliers");
    const suppliers = await shop.db.supplier.findMany({ where: { isActive: true }, orderBy: { name: "asc" } });
    const spoken = step.name ?? step.customer;
    const match = matchName(spoken, suppliers);
    if (!suppliers.length || (spoken && !match.candidates.length)) {
      throw unclear(`There is no supplier called "${spoken ?? ""}".`, `${spoken ?? ""} نام کا کوئی سپلائر نہیں ملا۔`);
    }
    return ready({
      title: { en: "Save this payment to the supplier?", ur: "سپلائر کو یہ ادائیگی لکھیں؟" },
      fields: [
        field("supplier", "Supplier", "سپلائر", "select", {
          required: true, options: suppliers.map((row) => ({ value: String(row.id), label: `${row.name} · ${row.balanceOwed.toFixed(2)}` })),
        }),
        field("amount", "Amount", "رقم", "number", { required: true }),
      ],
      values: { fields: { supplier: match.resolved ? String(match.resolved.id) : "", amount: step.amount ?? "" }, rows: [] },
    }, unsure(step) || !match.resolved || !step.amount);
  },
  async save(context) {
    requireFeature(context, "Suppliers");
    const id = Number(context.values.fields.supplier);
    context.checkAmount(context.values.fields.amount, "Amount");
    const input = supplierPaymentInput.parse({ amount: context.values.fields.amount, method: "CASH", note: "Voice payment" });
    const supplier = await context.db.supplier.findFirst({ where: { id, isActive: true } });
    if (supplier && input.amount.gt(supplier.balanceOwed)) {
      throw new UserError(
        `You owe ${supplier.name} only ${supplier.balanceOwed.toFixed(2)}.`, 409, `${supplier.name} کے صرف ${plain(supplier.balanceOwed)} روپے باقی ہیں۔`,
      );
    }
    const payment = await paySupplier(context.db, id, input);
    const left = supplier!.balanceOwed.minus(input.amount);
    return {
      resultRef: `supplier-payment:${payment.id}`,
      recordId: payment.id,
      message: {
        en: `Paid ${input.amount.toFixed(2)} to ${supplier!.name}. You still owe ${left.toFixed(2)}.`,
        ur: `${supplier!.name} کو ${plain(input.amount)} روپے دے دیے۔ باقی ${plain(left)}۔`,
      },
      undo: { type: "supplierPayment", id: payment.id, supplierId: id },
    };
  },
};

async function pendingPurchases(client: Client | PrismaClient) {
  const purchases = await client.purchase.findMany({
    where: { status: "PENDING" }, orderBy: { date: "desc" }, take: 100, include: { supplier: { select: { name: true } } },
  });
  return purchases.map((row) => ({
    id: row.id, name: row.supplier.name, aliases: [row.invoiceNumber], label: `${row.supplier.name} · ${row.invoiceNumber} · ${row.total.toFixed(2)}`,
  }));
}

const receiveThePurchase: FormAction = {
  async prepare(shop, step) {
    requireFeature(shop, "Purchases");
    const pending = await pendingPurchases(shop.db);
    const wanted = step.name ? matchName(step.name, pending).candidates : pending;
    if (!wanted.length) {
      throw unclear(
        step.name ? `Nothing is on the way from "${step.name}".` : "No ordered goods are waiting to arrive.", "آنے والا کوئی آرڈر نہیں ملا۔",
      );
    }
    return ready({
      title: { en: "Put these goods into stock?", ur: "یہ مال اسٹاک میں ڈالیں؟" },
      fields: [field("purchase", "Purchase", "خریداری", "select", {
        required: true, options: pending.map((row) => ({ value: row.id, label: row.label })),
      })],
      values: { fields: { purchase: wanted.length === 1 ? wanted[0].id : "" }, rows: [] },
    }, unsure(step) || wanted.length !== 1);
  },
  async save(context) {
    requireFeature(context, "Purchases");
    const { purchase, costs } = await receivePurchase(context.db, context.values.fields.purchase, context.userId);
    const goods = purchase.items.map((item) => `${plain(item.quantity)} ${item.product.name}`).join(", ");
    return {
      resultRef: `purchase:${purchase.id}`,
      recordId: purchase.id,
      message: { en: `Received from ${purchase.supplier.name}: ${goods}.`, ur: `${purchase.supplier.name} کا مال اسٹاک میں آ گیا: ${goods}۔` },
      undo: { type: "receive", id: purchase.id, costs },
    };
  },
};

const addCategory: FormAction = {
  async prepare(shop, step) {
    const expense = /expense|kharch|خرچ/i.test(step.kind ?? "");
    requireFeature(shop, expense ? "Expenses" : "Categories");
    return ready({
      title: { en: "Add this category?", ur: "یہ قسم شامل کریں؟" },
      fields: [
        field("name", "Category name", "قسم کا نام", "text", { required: true }),
        field("for", "For", "کس کے لیے", "select", {
          required: true, options: [{ value: "PRODUCT", label: "Products / پروڈکٹس" }, { value: "EXPENSE", label: "Expenses / خرچے" }],
        }),
      ],
      values: { fields: { name: step.name ?? "", for: expense ? "EXPENSE" : "PRODUCT" }, rows: [] },
    }, unsure(step) || !step.name);
  },
  async save(context) {
    const expense = context.values.fields.for === "EXPENSE";
    requireFeature(context, expense ? "Expenses" : "Categories");
    const input = (expense ? expenseCategoryInput : productCategoryInput).parse({ name: context.values.fields.name });
    const existing = expense
      ? await context.db.expenseCategory.findMany({ select: { name: true } })
      : await context.db.category.findMany({ select: { name: true } });
    if (existing.some(({ name }) => same(name, input.name))) {
      throw new UserError(`The category ${input.name} already exists.`, 409, "یہ قسم پہلے سے موجود ہے۔");
    }
    const category = expense
      ? await context.db.expenseCategory.create({ data: { name: input.name } })
      : await context.db.category.create({ data: { name: input.name } });
    return {
      resultRef: `category:${category.id}`,
      recordId: category.id,
      message: { en: `Category ${category.name} added.`, ur: `قسم ${category.name} شامل کر دی۔` },
      undo: { type: "category", id: category.id, expense },
    };
  },
};

// ---------- Changing and deleting any record ----------

const RECORD_KINDS = ["product", "material", "customer", "supplier", "category", "expense", "purchase", "shop"] as const;
type RecordKind = (typeof RECORD_KINDS)[number];
const kindFeature: Record<RecordKind, Feature> = {
  product: "Products", material: "Inventory", customer: "Customers", supplier: "Suppliers",
  category: "Categories", expense: "Expenses", purchase: "Purchases", shop: "Settings",
};
const kindNames: Record<RecordKind, Words> = {
  product: { en: "product", ur: "پروڈکٹ" }, material: { en: "raw material", ur: "خام مال" }, customer: { en: "customer", ur: "گاہک" },
  supplier: { en: "supplier", ur: "سپلائر" }, category: { en: "category", ur: "قسم" }, expense: { en: "expense", ur: "خرچہ" },
  purchase: { en: "purchase", ur: "خریداری" }, shop: { en: "shop", ur: "دکان" },
};

function spokenKind(value: string | null | undefined): RecordKind {
  const kind = (value ?? "").toLowerCase();
  if (/raw|material|ingredient/.test(kind)) return "material";
  if (/shop|store|setting|business/.test(kind)) return "shop";
  return RECORD_KINDS.find((candidate) => kind.startsWith(candidate.slice(0, 7))) ?? "product";
}

type RecordRow = { id: string; kind: RecordKind; name: string; label: string; aliases?: string[] };

/** Ids carry their kind ("product:12"), because a dish and a raw material can have the same name. */
async function recordsOf(client: Client | PrismaClient, kind: RecordKind, kitchen: boolean): Promise<RecordRow[]> {
  const rows = (list: { id: string | number; name: string; label?: string; aliases?: string[] }[], own: RecordKind = kind) =>
    list.map((row) => ({ ...row, id: `${own}:${row.id}`, kind: own, label: row.label ?? row.name }));
  switch (kind) {
    case "product":
    case "material": {
      const [products, materials] = await Promise.all([
        client.product.findMany({
          where: { isActive: true, isSystem: false }, orderBy: { name: "asc" },
          select: { id: true, name: true, aliases: { select: { alias: true } } },
        }),
        kitchen ? client.material.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [],
      ]);
      const goods = rows(products.map((row) => ({ ...row, aliases: row.aliases.map(({ alias }) => alias) })), "product");
      const raw = rows(materials.map((row) => ({ ...row, label: `${row.name} (raw material)` })), "material");
      // Whoever says "delete chicken" may not say which of the two lists it is in.
      return kind === "product" ? [...goods, ...raw] : [...raw, ...goods];
    }
    case "customer":
      return rows(await client.customer.findMany({ where: { archived: false }, orderBy: { name: "asc" }, select: { id: true, name: true } }));
    case "supplier":
      return rows(await client.supplier.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }));
    case "category":
      return rows(await client.category.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }));
    case "expense":
      return rows((await client.expense.findMany({ where: { voidedAt: null }, orderBy: { createdAt: "desc" }, take: 50 })).map((row) => ({
        id: row.id, name: row.description, label: `${row.description} · ${row.amount.toFixed(2)} · ${localDate(row.date)}`,
      })));
    case "purchase":
      return rows(await pendingPurchases(client));
    case "shop":
      return [{ id: "shop:1", kind: "shop", name: "shop", label: "Shop settings" }];
  }
}

function matchRecord(spoken: string | null | undefined, rows: RecordRow[], kind: RecordKind) {
  const match = matchName(spoken, rows);
  // "delete raw material chicken": the list that was named wins over an equal name in the other.
  const inKind = match.candidates.filter((row) => row.kind === kind);
  if (!match.resolved && inKind.length === 1 && inKind[0].score === 1) return { ...match, resolved: inKind[0] };
  return match;
}

function noRecord(kind: RecordKind, name: string | null | undefined) {
  return unclear(
    name ? `There is no ${kindNames[kind].en} called "${name}".` : `There is no ${kindNames[kind].en} yet.`,
    `${name ?? ""} ${kindNames[kind].ur} نہیں ملا۔`,
  );
}

const deleteRecord: FormAction = {
  async prepare(shop, step) {
    const kind = spokenKind(step.kind);
    if (kind === "shop") throw unclear("A shop cannot be deleted by voice.", "دکان آواز سے حذف نہیں ہو سکتی۔");
    requireFeature(shop, kindFeature[kind]);
    const records = await recordsOf(shop.db, kind, shop.kitchen);
    const spoken = step.name ?? step.items[0]?.name ?? step.customer ?? step.note;
    const match = matchRecord(spoken, records, kind);
    if (!records.length || (spoken && !match.candidates.length)) throw noRecord(kind, spoken);
    // "Delete the last expense" names none, so the newest one is offered.
    const chosen = match.resolved?.id ?? (!spoken && kind === "expense" ? records[0].id : "");
    return ready({
      title: kind === "customer" ? { en: "Archive this customer?", ur: "یہ گاہک فہرست سے ہٹائیں؟" }
        : kind === "purchase" ? { en: "Cancel this purchase?", ur: "یہ خریداری منسوخ کریں؟" }
          : { en: "Delete this for good?", ur: "ہمیشہ کے لیے حذف کریں؟" },
      button: { en: kind === "purchase" ? "Cancel the purchase" : kind === "customer" ? "Archive" : "Delete", ur: "ہاں، ہٹا دیں" },
      danger: true,
      fields: [field("record", kindNames[kind].en.replace(/^./, (letter) => letter.toUpperCase()), kindNames[kind].ur, "select", {
        required: true, options: records.map((row) => ({ value: row.id, label: row.label })),
      })],
      values: { fields: { record: chosen }, rows: [] },
    }, true);
  },
  async save(context) {
    const { db } = context;
    const { kind, id, name } = await readRecord(context);
    if (kind === "product") await deleteProduct(db, Number(id));
    else if (kind === "material") await removeMaterial(db, Number(id));
    else if (kind === "customer") await setCustomerArchived(db, id, true).catch(plainError);
    else if (kind === "supplier") await deleteSupplier(db, Number(id));
    else if (kind === "category") await deleteCategory(db, Number(id));
    else if (kind === "expense") await deleteExpense(db, id);
    else if (kind === "purchase") await cancelPurchase(db, id);
    else throw new UserError("This cannot be deleted by voice.", 422);
    return {
      resultRef: `${kind}:${id}`,
      recordId: id,
      message: kind === "purchase" ? { en: `Purchase from ${name} cancelled.`, ur: `${name} کی خریداری منسوخ کر دی۔` }
        : { en: `${name} ${kind === "customer" ? "archived" : "deleted"}.`, ur: `${name} ہٹا دیا۔` },
      ...(kind === "customer" ? { undo: { type: "archived" as const, id } } : {}),
    };
  },
};

function plainError(error: unknown): never {
  throw error instanceof Error && error.constructor === Error ? new UserError(error.message) : error;
}

async function readRecord(context: SaveContext) {
  const record = context.values.fields.record ?? "";
  const kind = RECORD_KINDS.find((candidate) => record.startsWith(`${candidate}:`));
  if (!kind) throw new UserError("Choose one from the list.", 422);
  requireFeature(context, kindFeature[kind], kind === "shop");
  const row = (await recordsOf(context.db, kind, context.kitchen)).find((candidate) => candidate.id === record);
  if (!row) throw new UserError("It is no longer there. Please start again.");
  return { record, kind, id: record.slice(kind.length + 1), name: row.name };
}

const FIELD_NAMES: Record<string, Words> = {
  name: { en: "Name", ur: "نام" }, price: { en: "Selling price", ur: "فروخت کی قیمت" }, cost_price: { en: "Cost price", ur: "قیمت خرید" },
  low_stock: { en: "Low stock alert at", ur: "کم اسٹاک کی حد" }, category: { en: "Category", ur: "قسم" }, phone: { en: "Phone", ur: "فون" },
  address: { en: "Address", ur: "پتہ" }, email: { en: "Email", ur: "ای میل" }, currency: { en: "Currency", ur: "کرنسی" }, tax: { en: "Tax %", ur: "ٹیکس %" },
};
const kindFields: Partial<Record<RecordKind, string[]>> = {
  product: ["name", "price", "cost_price", "low_stock", "category"],
  material: ["name", "low_stock"],
  customer: ["name", "phone"],
  supplier: ["name", "phone", "address", "email"],
  category: ["name"],
  shop: ["name", "phone", "address", "currency", "tax"],
};
const CURRENCIES: [RegExp, string][] = [[/^(rs|rupee|rupees|pkr|روپ)/i, "PKR"], [/^(dollar|\$|usd)/i, "USD"], [/^(euro|eur)/i, "EUR"], [/^(pound|gbp)/i, "GBP"], [/^(dirham|aed)/i, "AED"]];

const changeRecord: FormAction = {
  async prepare(shop, step) {
    let kind = spokenKind(step.kind);
    requireFeature(shop, kindFeature[kind], kind === "shop");
    const records = await recordsOf(shop.db, kind, shop.kitchen);
    const spoken = kind === "shop" ? "shop" : step.name ?? step.items[0]?.name ?? step.customer;
    const match = kind === "shop" ? { resolved: records[0], candidates: records } : matchRecord(spoken, records, kind);
    if (!match.candidates.length && (spoken || !records.length)) throw noRecord(kind, spoken);
    kind = match.resolved?.kind ?? kind;
    const fields = kindFields[kind];
    if (!fields) throw unclear("Open its page to change that.", "اسے بدلنے کے لیے اس کا صفحہ کھولیں۔");
    const chosen = fields.includes(step.field ?? "") ? step.field! : "";
    const spokenValue = step.value ?? step.items[0]?.price ?? step.items[0]?.cost_price ?? step.amount ?? "";
    const value = chosen === "currency"
      ? CURRENCIES.find(([pattern]) => pattern.test(spokenValue))?.[1] ?? spokenValue.toUpperCase()
      : ["price", "cost_price", "low_stock", "tax"].includes(chosen) ? spokenValue.replace(/[^\d.]/g, "") : spokenValue;
    return ready({
      title: { en: "Save this change?", ur: "یہ تبدیلی محفوظ کریں؟" },
      fields: [
        field("record", "What", "کس کا", "select", {
          required: true, options: records.filter((row) => row.kind === kind).map((row) => ({ value: row.id, label: row.label })),
        }),
        field("field", "Change", "کیا بدلنا ہے", "select", {
          required: true, options: fields.map((name) => ({ value: name, label: `${FIELD_NAMES[name].en} / ${FIELD_NAMES[name].ur}` })),
        }),
        field("value", "New value", "نئی معلومات", "text", { required: true }),
      ],
      values: { fields: { record: match.resolved?.id ?? "", field: chosen, value }, rows: [] },
    }, unsure(step) || !match.resolved || !chosen || !value);
  },
  async save(context) {
    const { record, kind, name } = await readRecord(context);
    const { field: changed, value } = context.values.fields;
    if (!kindFields[kind]?.includes(changed)) throw new UserError("Choose what to change.", 422);
    if (!value) throw new UserError("Enter the new value.", 422);
    if (changed === "price") context.checkAmount(value, "Price");
    const before = await writeField(context.db, record, changed, value);
    const label = FIELD_NAMES[changed];
    const owner = kind === "shop" ? { en: "Shop", ur: "دکان" } : { en: name, ur: name };
    return {
      resultRef: record,
      recordId: record,
      message: {
        en: `${owner.en}: ${label.en.toLowerCase()} changed${before ? ` from ${before}` : ""} to ${value}.`,
        ur: `${owner.ur} کا ${label.ur} ${value} کر دیا۔`,
      },
      undo: { type: "change", record, field: changed, before, after: value },
    };
  },
};

/** Changes one thing about a record and returns what it was. */
async function writeField(client: Client, record: string, name: string, value: string) {
  const [kind, id] = record.split(":") as [RecordKind, string];
  if (kind === "product") {
    const product = await client.product.findUniqueOrThrow({ where: { id: Number(id) }, include: { category: true } });
    const whole = product.unit === "PIECE";
    if (name === "name") {
      const input = z.string().trim().min(1).max(160).parse(value);
      const others = await client.product.findMany({ where: { isActive: true, id: { not: product.id } }, select: { name: true } });
      if (others.some((other) => same(other.name, input))) throw new UserError("A product with that name already exists.");
      await client.product.update({ where: { id: product.id }, data: { name: input } });
      return product.name;
    }
    if (name === "category") {
      const category = await findOrCreateCategory(client, productCategoryInput.parse({ name: value }).name);
      await client.product.update({ where: { id: product.id }, data: { categoryId: category.id } });
      return product.category.name;
    }
    const number = readNumber(value, "the new value");
    if (number.gt(1_000_000)) throw new UserError("That number is too large.", 422);
    if (name === "price") {
      if (!number.gt(0)) throw new UserError("Price must be greater than zero.", 422);
      await client.product.update({ where: { id: product.id }, data: { price: money(number) } });
      return product.price.toFixed(2);
    }
    if (name === "cost_price") {
      if (product.madeToOrder) throw new UserError(`The cost of ${product.name} comes from its recipe.`, 422);
      await client.product.update({ where: { id: product.id }, data: { costPrice: money(number) } });
      return product.costPrice?.toFixed(2) ?? "0";
    }
    if (product.madeToOrder) throw new UserError(`${product.name} has no stock of its own. Set the alert on its raw materials.`, 422);
    if (whole && !number.isInteger()) throw new UserError("Use a whole number.", 422);
    await client.product.update({ where: { id: product.id }, data: { reorderLevel: number } });
    return plain(product.reorderLevel);
  }
  if (kind === "material") {
    const material = await client.material.findUniqueOrThrow({ where: { id: Number(id) } });
    const input = materialUpdateInput.parse({
      name: name === "name" ? value : material.name, reorderLevel: name === "low_stock" ? readNumber(value, "the alert").toString() : material.reorderLevel.toString(),
    });
    if (name === "name" && await client.material.findFirst({ where: { name: input.name, isActive: true, id: { not: material.id } } })) {
      throw new UserError(`${input.name} is already in your raw materials.`);
    }
    await client.material.update({ where: { id: material.id }, data: input });
    return name === "name" ? material.name : plain(material.reorderLevel);
  }
  if (kind === "customer") {
    const customer = await client.customer.findUniqueOrThrow({ where: { id } });
    const text = name === "name" ? z.string().trim().min(1).max(160).parse(value) : z.string().trim().max(40).parse(value);
    await client.customer.update({ where: { id }, data: name === "name" ? { name: text } : { phone: text || null } });
    return (name === "name" ? customer.name : customer.phone) ?? "";
  }
  if (kind === "supplier") {
    const supplier = await client.supplier.findUniqueOrThrow({ where: { id: Number(id) } });
    const current = { name: supplier.name, phone: supplier.phone, address: supplier.address, email: supplier.email };
    const input = supplierInput.parse({ ...current, [name]: value || null });
    await client.supplier.update({ where: { id: supplier.id }, data: input });
    return current[name as keyof typeof current] ?? "";
  }
  if (kind === "category") {
    const category = await client.category.findUniqueOrThrow({ where: { id: Number(id) } });
    const input = productCategoryInput.parse({ name: value });
    if (await client.category.findFirst({ where: { name: input.name, id: { not: category.id } } })) throw new UserError(`The category ${input.name} already exists.`);
    await client.category.update({ where: { id: category.id }, data: input });
    return category.name;
  }
  const settings = await client.storeSettings.findFirst();
  if (!settings) throw new UserError("Save the shop settings once on the Settings page first.");
  const current = {
    name: settings.businessName, phone: settings.phone ?? "", address: settings.address ?? "", currency: settings.currency, tax: plain(settings.taxRate),
  };
  const next = { ...current, [name]: value };
  const input = settingsInput.parse({
    businessName: next.name || "My shop", phone: next.phone, address: next.address, currency: next.currency, taxRate: next.tax,
  });
  await client.storeSettings.update({
    where: { id: settings.id },
    data: { businessName: input.businessName, phone: input.phone, address: input.address, currency: input.currency, taxRate: input.taxRate },
  });
  return current[name as keyof typeof current];
}

// ---------- Used by the voice service ----------

const formActions: Partial<Record<VoiceStep["action"], FormAction>> = {
  add_recipe: addRecipe, buy, set_stock: setStock, add_material: addMaterial, refund_bill: refundBill, add_supplier: addSupplier,
  pay_supplier: payTheSupplier, receive_purchase: receiveThePurchase, add_category: addCategory, delete: deleteRecord, change: changeRecord,
  // Only for raw materials; ready goods are handled by the voice service itself.
  remove_stock: wasteMaterial,
};
export const FORM_ACTIONS = Object.keys(formActions).filter((action) => action !== "remove_stock") as VoiceStep["action"][];

export function prepareVoiceForm(shop: VoiceShop, step: VoiceStep) {
  return formActions[step.action]!.prepare(shop, step);
}

export async function saveVoiceForm(
  shop: Omit<VoiceShop, "db"> & { db: Client }, draft: { id: string; action: string }, form: VoiceForm, chosen: VoiceFormValues | undefined,
): Promise<Saved> {
  const values = {
    fields: { ...form.values.fields, ...chosen?.fields },
    rows: form.columns.length ? chosen?.rows ?? form.values.rows : [],
  };
  const check = (fields: VoiceFormField[], filled: Record<string, string>) => {
    for (const { key, label, type, options, required } of fields) {
      const value = filled[key] ?? "";
      if (required && !value) throw new UserError(`Fill in: ${label.en}.`, 422, `یہ خانہ بھریں: ${label.ur}`);
      if (type === "select" && value && !options.some((option) => option.value === value)) throw new UserError(`Choose ${label.en} from the list.`, 422);
    }
  };
  check(form.fields, values.fields);
  if (form.columns.length && !values.rows.length) throw new UserError("Add at least one line.", 422);
  for (const row of values.rows) check(form.columns, row);
  try {
    return await formActions[draft.action as VoiceStep["action"]]!.save({ ...shop, draftId: draft.id, values });
  } catch (error) {
    if (error instanceof z.ZodError) throw new UserError(error.issues[0]?.message ?? "Check what you entered.", 422);
    throw error;
  }
}

/** Reverses the stock changes a voice command made to ready goods. */
export async function undoStockMovements(client: Client, draftId: string, userId: string) {
  const movements = await client.stockMovement.findMany({ where: { voiceDraftId: draftId, source: "voice" } });
  for (const movement of movements) {
    const reversal = movement.quantity.negated();
    const updated = await client.product.updateMany({
      where: { id: movement.productId, ...(reversal.isNegative() ? { stock: { gte: movement.quantity } } : {}) },
      data: { stock: { increment: reversal } },
    });
    if (updated.count !== 1) throw new UserError("That stock has already been sold, so it cannot be undone.");
    if (["DAMAGED", "EXPIRED", "LOST"].includes(movement.reason)) {
      // Otherwise the profit reports would still count it as a loss.
      await client.stockMovement.update({ where: { id: movement.id }, data: { reason: `Undone: ${movement.reason.toLowerCase()}` } });
    }
    await client.stockMovement.create({
      data: {
        productId: movement.productId,
        userId,
        type: "ADJUSTMENT",
        quantity: reversal,
        reason: "Voice stock change undone",
        source: "voice",
        voiceDraftId: draftId,
      },
    });
  }
  return movements.length;
}

/** Takes back what saveVoiceForm did. */
export async function undoVoiceForm(client: Client, draft: { id: string; userId: string }, stored: unknown) {
  const parsed = undoSchema.safeParse(stored);
  if (!parsed.success) throw new UserError("This change cannot be undone by voice.");
  const undo = parsed.data;
  const removeEntries = async (entries: { materialId: number; entryId: number }[]) => {
    for (const entry of [...entries].reverse()) await removeMaterialEntry(client, entry.materialId, entry.entryId);
  };
  switch (undo.type) {
    case "buy":
      await removeEntries(undo.entries);
      for (const id of undo.newMaterials) await removeMaterial(client, id);
      if (undo.purchaseId) {
        const purchase = await unreceivePurchase(client, undo.purchaseId, draft.userId, undo.costs);
        await client.supplierPayment.deleteMany({ where: { purchaseId: purchase.id } });
        await client.supplier.update({
          where: { id: purchase.supplierId }, data: { balanceOwed: { decrement: purchase.total.minus(purchase.amountPaid) } },
        });
        await client.purchase.delete({ where: { id: purchase.id } });
      }
      if (undo.newSupplierId) await deleteSupplier(client, undo.newSupplierId);
      return;
    case "stock":
      await undoStockMovements(client, draft.id, draft.userId);
      return removeEntries(undo.entries);
    case "dish": {
      if (undo.previous) {
        await saveDish(client, dishInput.parse(undo.previous), undo.id);
      } else {
        if (await client.orderItem.count({ where: { productId: undo.id } })) throw new UserError("This dish has already been sold, so it cannot be undone.");
        await client.product.delete({ where: { id: undo.id } });
      }
      for (const id of undo.newMaterials) await removeMaterial(client, id);
      return;
    }
    case "materials":
      for (const id of undo.ids) await removeMaterial(client, id);
      return;
    case "supplier":
      return deleteSupplier(client, undo.id);
    case "supplierPayment": {
      const payment = await client.supplierPayment.findFirst({ where: { id: undo.id, supplierId: undo.supplierId } });
      if (!payment) throw new UserError("This payment has changed and can no longer be undone.");
      await client.supplierPayment.delete({ where: { id: payment.id } });
      await client.supplier.update({ where: { id: undo.supplierId }, data: { balanceOwed: { increment: payment.amount } } });
      return;
    }
    case "receive":
      await unreceivePurchase(client, undo.id, draft.userId, undo.costs);
      return;
    case "category":
      if (!undo.expense) return deleteCategory(client, undo.id);
      if (await client.expense.count({ where: { categoryId: undo.id } })) throw new UserError("This category is already used by an expense.");
      await client.expenseCategory.delete({ where: { id: undo.id } });
      return;
    case "archived":
      await setCustomerArchived(client, undo.id, false);
      return;
    case "change": {
      const current = await writeField(client, undo.record, undo.field, undo.before);
      const number = /^\d+(?:\.\d+)?$/;
      const unchanged = number.test(current) && number.test(undo.after) ? decimal(current).eq(undo.after) : current === undo.after;
      // The transaction is rolled back, so the newer value stays.
      if (!unchanged) throw new UserError("This has been changed again and can no longer be undone.");
    }
  }
}
