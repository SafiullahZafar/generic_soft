"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { UNLIMITED, type AppRole, type Feature } from "@/lib/access";
import type { BusinessType, RecipeMode } from "@prisma/client";
import type { systemSettingsInput } from "@/server/control-service";
import type { z } from "zod";

export type Account = {
  id: string;
  name: string;
  email: string;
  role: AppRole;
  isDemo: boolean;
  isActive: boolean;
  isSuperAdmin: boolean;
  isLive: boolean;
  features: Feature[] | null;
  roleFeatures: Feature[];
  voiceLimit: number;
  textLimit: number;
  voiceUsed: number;
  textUsed: number;
  totalCommands: number;
  device: string | null;
  lastSeenAt: string | null;
  shopId: string;
  businessType: BusinessType;
  recipeMode: RecipeMode;
};
export type ShopKind = { businessType: BusinessType; recipeMode: RecipeMode };
export type Shop = ShopKind & { id: string; name: string };
export const kindOf = ({ businessType, recipeMode }: ShopKind): ShopKind => ({ businessType, recipeMode });
export const businessTypeNames: Record<BusinessType, string> = { MART: "Mart", KITCHEN: "Cooking" };
export type SystemSettings = z.infer<typeof systemSettingsInput>;
export type Overview = {
  accounts: Account[];
  demos: Account[];
  demoCount: number;
  shops: Shop[];
  live: { staff: number; demos: number };
  settings: SystemSettings;
};
export type Visit = {
  id: number;
  name: string;
  email: string | null;
  device: string;
  startedAt: string;
  lastSeenAt: string;
  isLive: boolean;
  commands: number;
};

export const REFRESH_MS = 15_000;
export const NEW_SHOP = "new";

export async function request<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const result: unknown = await response.json();
  if (!response.ok) {
    throw new Error(typeof result === "object" && result !== null && "error" in result ? String(result.error) : "The request failed.");
  }
  return result as T;
}

export const problemText = (error: unknown) => error instanceof Error ? error.message : "Something went wrong.";
export const dateTime = (value: string) => new Date(value).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

export function duration(from: string, to: string) {
  const minutes = Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60_000);
  if (minutes < 1) return "under 1 min";
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/**
 * The part of the address after "#": the account being managed, or the activity filter. Kept in the
 * address so that the browser's Back button and a page refresh work.
 */
export function useAddressChoice() {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener("hashchange", onChange);
      return () => window.removeEventListener("hashchange", onChange);
    },
    () => decodeURIComponent(window.location.hash.slice(1)),
    () => "",
  );
}

/** Accounts, demo users and settings, refreshed while the page is open. */
export function useOverview() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [problem, setProblem] = useState("");
  const load = useCallback(async () => {
    try {
      setOverview(await request<Overview>("/api/control/accounts"));
      setProblem("");
    } catch (error) {
      setProblem(problemText(error));
    }
  }, []);
  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    const timer = window.setInterval(() => void load(), REFRESH_MS);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [load]);
  return { overview, problem, load };
}

/** Commands per hour as a plain number, or unlimited. */
export function LimitField({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  const [text, setText] = useState(value === UNLIMITED ? "" : String(value));
  const unlimited = value === UNLIMITED;
  return <div className="control-limit">
    <label>{label}<input type="number" min={0} max={10000} step={1} required={!unlimited} disabled={unlimited}
      placeholder={unlimited ? "Unlimited" : ""} value={unlimited ? "" : text}
      onChange={(event) => {
        setText(event.target.value);
        onChange(Math.max(0, Math.trunc(Number(event.target.value)) || 0));
      }} /></label>
    <label className="checkbox-field"><input type="checkbox" checked={unlimited} aria-label={`${label}: unlimited`}
      onChange={(event) => {
        if (!event.target.checked && !text) setText("4");
        onChange(event.target.checked ? UNLIMITED : Number(text || 4));
      }} />Unlimited</label>
  </div>;
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="modal modal-wide" role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal-heading"><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
      {children}
    </section>
  </div>;
}
