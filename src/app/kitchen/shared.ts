"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { problemText, request } from "../control/shared";

export type Unit = "KG" | "PIECE" | "LITER";
export type Money = (amount: number | string) => string;
export type Material = {
  id: number;
  name: string;
  unit: Unit;
  stock: string;
  reorderLevel: string;
  averageCost: string;
  lastCost: string | null;
  previousCost: string | null;
  /** Used in a recipe, but not known yet how much of it. */
  learning: boolean;
};
export type Dish = {
  id: number;
  name: string;
  category: string;
  image: string | null;
  price: string;
  makes: string;
  cost: string;
  learning: boolean;
  portionsLeft: string | null;
  ingredients: { materialId: number; quantity: string; typedQuantity: string | null; share: string }[];
};

export const unitNames: Record<Unit, string> = { KG: "kg", LITER: "liter", PIECE: "piece" };
/** Units a quantity can be typed in, and how much of the material's own unit each one is. */
export const inputUnits: Record<Unit, { name: string; size: number }[]> = {
  KG: [{ name: "kg", size: 1 }, { name: "gram", size: 0.001 }],
  LITER: [{ name: "liter", size: 1 }, { name: "ml", size: 0.001 }],
  PIECE: [{ name: "piece", size: 1 }],
};

/** Up to 4 decimals, as the server accepts them. */
export const plain = (value: number) => String(Number(value.toFixed(4)));

export function quantityText(value: number | string, unit: Unit) {
  const quantity = Number(value);
  if (unit === "PIECE") return `${quantity.toLocaleString("en-US")} ${Math.abs(quantity) === 1 ? "piece" : "pieces"}`;
  const small = inputUnits[unit][1];
  return small && quantity !== 0 && Math.abs(quantity) < 1
    ? `${Number((quantity / small.size).toFixed(1))} ${small.name}`
    : `${Number(quantity.toFixed(3)).toLocaleString("en-US")} ${unitNames[unit]}`;
}

export type Health = "loss" | "low" | "good" | "unknown";
/** Whether selling at this price earns money. Under 15 percent counts as low. */
export function profitHealth(cost: number, price: number): Health {
  if (cost <= 0 || price <= 0) return "unknown";
  if (price <= cost) return "loss";
  return (price - cost) / price < 0.15 ? "low" : "good";
}
export const marginText = (cost: number, price: number) => price > 0 ? `${Math.round(((price - cost) / price) * 100)}%` : "–";

/** Loads something once the page opens, and again whenever load is called. */
export function useLoaded<T>(url: string) {
  const [data, setData] = useState<T | null>(null);
  const [problem, setProblem] = useState("");
  const latest = useRef(0);
  const load = useCallback(async () => {
    // Only the newest request may fill the page, however late an older one answers.
    const mine = ++latest.current;
    try {
      const result = await request<T>(url);
      if (mine !== latest.current) return;
      setData(result);
      setProblem("");
    } catch (error) {
      if (mine === latest.current) setProblem(problemText(error));
    }
  }, [url]);
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  return { data, problem, load };
}
