import { decimal, quantity, type DecimalValue } from "../../lib/decimal-math";

export type ProductUnit = "KG" | "PIECE" | "LITER";
export type InputUnit = "KG" | "GRAM" | "PIECE" | "DOZEN" | "LITER" | "ML";

const inputFamilies: Record<InputUnit, "WEIGHT" | "COUNT" | "VOLUME"> = {
  KG: "WEIGHT",
  GRAM: "WEIGHT",
  PIECE: "COUNT",
  DOZEN: "COUNT",
  LITER: "VOLUME",
  ML: "VOLUME",
};

const baseUnits: Record<ProductUnit, "KG" | "PIECE" | "LITER"> = {
  KG: "KG",
  PIECE: "PIECE",
  LITER: "LITER",
};

export function normalizeQuantity(value: DecimalValue, from: InputUnit, to: ProductUnit) {
  const input = decimal(value);
  if (!input.isPositive() || input.decimalPlaces() > 3) {
    throw new RangeError("Quantity must be positive and have no more than 3 decimal places.");
  }

  const target = baseUnits[to];
  if (inputFamilies[from] !== inputFamilies[target]) {
    throw new RangeError(`Cannot convert ${from.toLowerCase()} to ${target.toLowerCase()}.`);
  }
  if (from === "DOZEN" && !input.mod(0.5).isZero()) {
    throw new RangeError("Dozen quantities must use half-dozen increments.");
  }
  if (from === "PIECE" && !input.isInteger()) {
    throw new RangeError("Piece quantities must be whole numbers.");
  }

  const normalized = from === "GRAM" || from === "ML"
    ? input.div(1000)
    : from === "DOZEN"
      ? input.mul(12)
      : input;

  if (target === "PIECE" && !normalized.isInteger()) {
    throw new RangeError("Piece quantities must convert to whole pieces.");
  }
  if (normalized.decimalPlaces() > 3) {
    throw new RangeError("Converted quantity exceeds the supported precision.");
  }
  return quantity(normalized);
}

export function isValidBaseQuantity(value: DecimalValue, unit: ProductUnit) {
  const amount = decimal(value);
  if (!amount.isPositive() || amount.decimalPlaces() > 3) return false;
  return unit !== "PIECE" || amount.isInteger();
}

