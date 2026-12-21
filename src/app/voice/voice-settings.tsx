"use client";

import { useEffect, useState } from "react";
import { Check, Save } from "lucide-react";

type AliasProduct = { id: number; name: string; aliases: { alias: string }[] };
type AliasCategory = { id: number; name: string; aliases: { alias: string }[] };

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body: unknown = await response.json();
  if (!response.ok) {
    const message = typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
      ? body.error
      : "Unable to update aliases.";
    throw new Error(message);
  }
  return body as T;
}

export default function VoiceAliasSettings() {
  const [products, setProducts] = useState<AliasProduct[]>([]);
  const [categories, setCategories] = useState<AliasCategory[]>([]);
  const [productAliases, setProductAliases] = useState<Record<number, string>>({});
  const [categoryAliases, setCategoryAliases] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([
      requestJson<{ products: AliasProduct[] }>("/api/products"),
      requestJson<{ categories: AliasCategory[] }>("/api/expense-categories"),
    ]).then(([productResponse, categoryResponse]) => {
      if (!active) return;
      setProducts(productResponse.products);
      setCategories(categoryResponse.categories);
      setProductAliases(Object.fromEntries(productResponse.products.map((product) => [
        product.id,
        product.aliases.map((item) => item.alias).join(", "),
      ])));
      setCategoryAliases(Object.fromEntries(categoryResponse.categories.map((category) => [
        category.id,
        category.aliases.map((item) => item.alias).join(", "),
      ])));
    }).catch((failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : "Unable to load aliases.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  async function saveProduct(product: AliasProduct) {
    setSaving(`product-${product.id}`);
    setError("");
    setSaved("");
    try {
      const aliases = (productAliases[product.id] ?? "").split(",").map((alias) => alias.trim()).filter(Boolean);
      await requestJson(`/api/products/${product.id}/aliases`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ aliases }),
      });
      setSaved(`product-${product.id}`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to save product aliases.");
    } finally {
      setSaving("");
    }
  }

  async function saveCategory(category: AliasCategory) {
    setSaving(`category-${category.id}`);
    setError("");
    setSaved("");
    try {
      const aliases = (categoryAliases[category.id] ?? "").split(",").map((alias) => alias.trim()).filter(Boolean);
      await requestJson(`/api/expense-categories/${category.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: category.name, aliases }),
      });
      setSaved(`category-${category.id}`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to save expense aliases.");
    } finally {
      setSaving("");
    }
  }

  return (
    <section className="panel voice-alias-settings">
      <div className="panel-heading">
        <div><p className="eyebrow">VOICE MATCHING</p><h2>Names and aliases</h2></div>
      </div>
      <p className="voice-settings-copy">Add Urdu, Roman Urdu, Punjabi, or alternate spellings separated by commas. The voice matcher uses normalized aliases.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      {loading ? <div className="loading-banner"><span />Loading aliases…</div> : (
        <div className="voice-alias-grid">
          <div className="voice-alias-list">
            <h3>Products</h3>
            {products.map((product) => {
              const key = `product-${product.id}`;
              return <label className="voice-alias-row" key={key}>
                <span><strong>{product.name}</strong><small>Product names</small></span>
                <input aria-label={`${product.name} aliases`} value={productAliases[product.id] ?? ""} onChange={(event) => setProductAliases((current) => ({ ...current, [product.id]: event.target.value }))} placeholder="e.g. milk, doodh, دودھ" />
                <button className="button button-outline" disabled={saving === key} onClick={() => void saveProduct(product)} type="button">
                  {saved === key ? <Check size={15} /> : <Save size={15} />}{saving === key ? "Saving…" : saved === key ? "Saved" : "Save"}
                </button>
              </label>;
            })}
          </div>
          <div className="voice-alias-list">
            <h3>Expense categories</h3>
            {categories.map((category) => {
              const key = `category-${category.id}`;
              return <label className="voice-alias-row" key={key}>
                <span><strong>{category.name}</strong><small>Expense phrases</small></span>
                <input aria-label={`${category.name} aliases`} value={categoryAliases[category.id] ?? ""} onChange={(event) => setCategoryAliases((current) => ({ ...current, [category.id]: event.target.value }))} placeholder="e.g. electricity, bijli" />
                <button className="button button-outline" disabled={saving === key} onClick={() => void saveCategory(category)} type="button">
                  {saved === key ? <Check size={15} /> : <Save size={15} />}{saving === key ? "Saving…" : saved === key ? "Saved" : "Save"}
                </button>
              </label>;
            })}
          </div>
        </div>
      )}
    </section>
  );
}
