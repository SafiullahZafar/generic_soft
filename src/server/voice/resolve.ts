import type { Prisma } from "@prisma/client";
import { normalizeText } from "@/server/services/normalize-text";
import { money } from "@/lib/decimal-math";
import { phoneticKey, usesDifferentScript } from "@/server/voice/phonetic";
import { voiceBrainResponseSchema } from "@/lib/validation";
import type { z } from "zod";

type EntityReader = Pick<Prisma.TransactionClient, "customer" | "product" | "expenseCategory">;
type VoiceResult = z.infer<typeof voiceBrainResponseSchema>["result"];
type Ranked = { id: string | number; name: string; score: number };

function similarity(left: string, right: string) {
  const a = Array.from(left);
  const b = Array.from(right);
  if (!a.length || !b.length) return 0;
  const previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let row = 1; row <= a.length; row += 1) {
    let diagonal = previous[0];
    previous[0] = row;
    for (let column = 1; column <= b.length; column += 1) {
      const above = previous[column];
      previous[column] = Math.min(
        previous[column] + 1,
        previous[column - 1] + 1,
        diagonal + (a[row - 1] === b[column - 1] ? 0 : 1),
      );
      diagonal = above;
    }
  }
  return 1 - previous[b.length] / Math.max(a.length, b.length);
}

function nameScore(spoken: string, name: string) {
  if (spoken === name) return 1;
  const spelling = similarity(spoken, name);
  // "chips" for "Lays Chips": worth offering, not certain enough to pick alone.
  const words = name.split(" ");
  const closest = spoken.split(" ").map((said) => Math.max(...words.map((word) => similarity(said, word))));
  const contained = spoken.length > 2 && Math.min(...closest) >= 0.7 ? Math.min(...closest) * 0.8 : 0;
  if (!usesDifferentScript(spoken, name)) return Math.max(spelling, contained);
  const spokenKey = phoneticKey(spoken);
  const nameKey = phoneticKey(name);
  if (!spokenKey || !nameKey) return spelling;
  // Two-letter outlines such as "cheeni"/"China" match too easily to decide without the user.
  if (spokenKey === nameKey) return spokenKey.replaceAll(" ", "").length >= 3 ? 0.95 : 0.8;
  return Math.max(spelling, similarity(spokenKey, nameKey) * 0.8);
}

function choose<T extends Ranked>(ranked: T[]) {
  const sorted = ranked.sort((left, right) => right.score - left.score).slice(0, 5);
  const exact = sorted.filter((candidate) => candidate.score === 1);
  if (exact.length === 1) return { resolved: exact[0], candidates: exact };
  if (exact.length > 1) return { resolved: null, candidates: exact };
  const first = sorted[0];
  const second = sorted[1];
  if (first?.score >= 0.85 && (!second || first.score - second.score >= 0.08)) {
    return { resolved: first, candidates: [first] };
  }
  return {
    resolved: null,
    candidates: sorted.filter((candidate) => candidate.score >= Math.max(0.5, (first?.score ?? 0) - 0.12)),
  };
}

type Named = { name: string; aliases?: string[] };

/** How well the closest of these names fits what was said, from 0 to 1. */
export function matchScore(spoken: string, row: Named) {
  const normalized = normalizeText(spoken);
  if (!normalized) return 0;
  return Math.max(...[row.name, ...(row.aliases ?? [])].map((name) => nameScore(normalized, normalizeText(name))));
}

/** Finds the one record that was meant; `resolved` is null when that is not certain. */
export function matchName<T extends Named & { id: string | number }>(spoken: string | null | undefined, rows: T[]) {
  const ranked = rows.map((row) => ({ ...row, score: matchScore(spoken ?? "", row) })).filter((row) => row.score >= 0.5);
  return choose(ranked);
}

export async function resolveCustomer(reader: EntityReader, input: string) {
  const normalized = normalizeText(input);
  if (!normalized) return { resolved: null, candidates: [] as Ranked[] };
  const customers = await reader.customer.findMany({
    where: { archived: false },
    include: { aliases: { select: { alias: true, normalizedAlias: true } } },
  });
  const ranked = customers.map((customer) => {
    const names = [normalizeText(customer.name), ...customer.aliases.map((alias) => alias.normalizedAlias)];
    return {
      id: customer.id,
      name: customer.name,
      score: names.reduce((best, name) => Math.max(best, nameScore(normalized, name)), 0),
    };
  }).filter((candidate) => candidate.score >= 0.5);
  return choose(ranked);
}

export async function resolveProduct(reader: EntityReader, input: string, price?: string | null) {
  const normalized = normalizeText(input);
  const products = await reader.product.findMany({
    where: { isActive: true, isSystem: false },
    include: { aliases: { select: { normalizedAlias: true } } },
  });
  const ranked = products.map((product) => {
    const names = [normalizeText(product.name), ...product.aliases.map((alias) => alias.normalizedAlias)];
    return {
      id: product.id,
      name: product.name,
      score: names.reduce((best, name) => Math.max(best, nameScore(normalized, name)), 0),
      price: product.price.toFixed(2),
      unit: product.unit,
    };
  }).filter((candidate) => candidate.score >= 0.5);
  const match = choose(ranked);
  const selected = match.resolved;
  const roundedPrice = price === null || price === undefined ? null : money(price).toFixed(2);
  const priceMismatch = Boolean(selected && roundedPrice && selected.price !== roundedPrice);
  return { ...match, priceMismatch, price: roundedPrice };
}

export async function resolveExpenseCategory(reader: EntityReader, note: string | null | undefined) {
  const normalized = normalizeText(note ?? "");
  const categories = await reader.expenseCategory.findMany({
    orderBy: { name: "asc" },
    include: { aliases: { select: { normalizedAlias: true } } },
  });
  const candidates = categories.map(({ id, name }) => ({ id, name }));
  if (normalized) {
    const exact = categories.filter((category) =>
      [normalizeText(category.name), ...category.aliases.map((alias) => alias.normalizedAlias)].includes(normalized),
    );
    if (exact.length === 1) return { id: exact[0].id, name: exact[0].name, ambiguous: false, candidates };
    if (exact.length > 1) return { id: null, name: null, ambiguous: true, candidates };
  }
  const general = categories.find((category) => normalizeText(category.name) === "general");
  return { id: general?.id ?? null, name: general?.name ?? null, ambiguous: false, candidates };
}

export function normalizeInputUnit(value: string) {
  const normalized = normalizeText(value);
  if (["kg", "kilo", "kilogram", "kilograms", "کلو", "کلوگرام"].includes(normalized)) return "KG";
  if (["g", "gram", "grams", "گرم", "گرام"].includes(normalized)) return "GRAM";
  if (["l", "liter", "litre", "liters", "لیٹر", "لیتر"].includes(normalized)) return "LITER";
  if (["ml", "milliliter", "millilitre", "ملی لیٹر"].includes(normalized)) return "ML";
  if (["piece", "pieces", "pcs", "item", "items", "عدد", "پیس"].includes(normalized)) return "PIECE";
  if (["dozen", "dozens", "doz", "درجن"].includes(normalized)) return "DOZEN";
  return null;
}

export async function resolveVoiceEntities(reader: EntityReader, result: VoiceResult) {
  const customer = result.customer && result.action !== "add_customer"
    ? await resolveCustomer(reader, result.customer)
    : { resolved: null, candidates: [] };
  const category = result.action === "add_expense"
    ? await resolveExpenseCategory(reader, result.note)
    : null;
  const isNewProduct = result.action === "add_product";
  const isSale = result.action === "add_bill" || result.action === "add_credit";
  const quickSale = !isSale ? null : await reader.product.findFirst({
    where: { isSystem: true, sku: "SYSTEM-QUICK-SALE", isActive: true },
  });

  const items = await Promise.all((isNewProduct ? [] : result.items).map(async (item) => {
    const product = await resolveProduct(reader, item.name, item.price);
    const resolved = product.resolved;
    const productUnit = resolved?.unit ?? null;
    const inputUnit = item.unit ? normalizeInputUnit(item.unit) : productUnit ?? "PIECE";
    const compatible = inputUnit !== null && productUnit !== null &&
      ((inputUnit === "KG" || inputUnit === "GRAM") && productUnit === "KG" ||
        (inputUnit === "PIECE" || inputUnit === "DOZEN") && productUnit === "PIECE" ||
        inputUnit === "ML" && productUnit === "LITER" ||
        inputUnit === productUnit);
    return {
      name: item.name,
      quantity: item.quantity ?? "1",
      inputUnit: inputUnit ?? item.unit ?? "PIECE",
      price: product.price ?? null,
      resolvedProductId: resolved?.id ?? null,
      candidateProductIds: [
        ...product.candidates.map((candidate) => candidate.id),
        ...(!resolved && quickSale ? [quickSale.id] : []),
      ],
      candidateProducts: [
        ...product.candidates.map((candidate) => ({
        id: candidate.id,
        name: candidate.name,
        price: candidate.price,
        unit: candidate.unit,
        score: candidate.score,
        })),
        ...(!resolved && quickSale ? [{
          id: quickSale.id,
          name: quickSale.name,
          price: quickSale.price.toFixed(2),
          unit: quickSale.unit,
          score: 0,
        }] : []),
      ],
      needsProductChoice: !resolved,
      needsUnitChoice: Boolean(resolved && !compatible),
      needsPriceChoice: isSale && product.priceMismatch,
    };
  }));
  if (isSale && result.items.length === 0 && quickSale) {
    items.push({
      name: "Quick sale",
      quantity: "1",
      inputUnit: "PIECE",
      price: result.amount ?? null,
      resolvedProductId: quickSale.id,
      candidateProductIds: [quickSale.id],
      candidateProducts: [{
        id: quickSale.id,
        name: quickSale.name,
        price: quickSale.price.toFixed(2),
        unit: quickSale.unit,
        score: 1,
      }],
      needsProductChoice: false,
      needsUnitChoice: false,
      needsPriceChoice: false,
    });
  }

  return {
    customer: {
      resolvedId: customer.resolved?.id ?? null,
      candidates: customer.candidates.map(({ id, name, score }) => ({ id, name, score })),
      needsChoice: Boolean(result.customer && !customer.resolved),
    },
    category,
    items,
    quickSaleProductId: quickSale?.id ?? null,
  };
}
