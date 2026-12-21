import { Prisma } from "@prisma/client";

export type DecimalValue = Prisma.Decimal | string | number;

export function decimal(value: DecimalValue): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

export function money(value: DecimalValue): Prisma.Decimal {
  return decimal(value).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function quantity(value: DecimalValue): Prisma.Decimal {
  return decimal(value).toDecimalPlaces(3, Prisma.Decimal.ROUND_HALF_UP);
}

export function sumDecimals(values: DecimalValue[]): Prisma.Decimal {
  return values.reduce<Prisma.Decimal>((sum, value) => sum.plus(value), new Prisma.Decimal(0));
}

export function calculateOrderTotals(
  items: { unitPrice: DecimalValue; quantity: DecimalValue }[],
  discount: DecimalValue,
  taxRate: DecimalValue,
) {
  const lineTotals = items.map((item) => money(decimal(item.unitPrice).mul(item.quantity)));
  const subtotal = sumDecimals(lineTotals);
  const roundedDiscount = money(discount);
  if (roundedDiscount.isNegative() || roundedDiscount.gt(subtotal)) {
    throw new RangeError("Discount must be between zero and the sale subtotal.");
  }

  const tax = money(subtotal.minus(roundedDiscount).mul(taxRate).div(100));
  return {
    lineTotals,
    subtotal,
    discount: roundedDiscount,
    tax,
    total: subtotal.minus(roundedDiscount).plus(tax),
  };
}

export function calculateLineTotals(items: { unitCost: DecimalValue; quantity: DecimalValue }[]) {
  const lineTotals = items.map((item) => money(decimal(item.unitCost).mul(item.quantity)));
  return { lineTotals, total: sumDecimals(lineTotals) };
}

export function allocateMoney(total: DecimalValue, weights: DecimalValue[]): Prisma.Decimal[] {
  const amount = money(total);
  const weightTotal = sumDecimals(weights);
  if (weightTotal.isZero()) return weights.map(() => new Prisma.Decimal(0));

  let allocated = new Prisma.Decimal(0);
  return weights.map((weight, index) => {
    if (index === weights.length - 1) return amount.minus(allocated);
    const share = money(amount.mul(weight).div(weightTotal));
    allocated = allocated.plus(share);
    return share;
  });
}

export function stockDelta(value: DecimalValue, direction: "ADD" | "REMOVE") {
  const amount = decimal(value);
  return direction === "REMOVE" ? amount.negated() : amount;
}
