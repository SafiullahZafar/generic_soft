"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { Dialog } from "../control/shared";
import { ProductPicture } from "../product-picture";
import { HealthTag } from "../kitchen/parts";
import { marginText, profitHealth, quantityText, useLoaded, type Dish, type Material, type Money, type Unit } from "../kitchen/shared";

type CatalogProduct = { id: number; name: string; category: string; price: number; costPrice: number; emoji: string; unit: Unit; madeToOrder: boolean };
type Report = {
  summary: { grossRevenue: string; tax: string; costOfGoods: string; waste: string; expenseTotal: string; netProfit: string; materialsBought: string };
  learning: string[];
  products: { productId: number; name: string; category: string; unitsSold: string; netSales: string; costOfGoods: string; waste: string; estimatedProfit: string }[];
};
type Period = "today" | "7" | "30" | "month" | "custom";
type Show = "all" | "sold" | "loss" | "low";

function reportUrl(period: Period, from: string, to: string) {
  const start = new Date();
  const end = new Date();
  start.setHours(0, 0, 0, 0);
  // To the end of today, so that a sale made a moment from now is included on refresh.
  end.setHours(23, 59, 59, 999);
  if (period === "7") start.setDate(start.getDate() - 6);
  if (period === "30") start.setDate(start.getDate() - 29);
  if (period === "month") start.setDate(1);
  const range = period === "custom" && from && to
    ? { from: new Date(`${from}T00:00:00`), to: new Date(`${to}T23:59:59.999`) }
    : { from: start, to: end };
  return `/api/reports?${new URLSearchParams({
    from: range.from.toISOString(), to: range.to.toISOString(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  })}`;
}

/** Cost, price, profit and loss of every product, and what is left after all costs. */
export default function ProfitPage({ products, kitchen, money }: { products: CatalogProduct[]; kitchen: boolean; money: Money }) {
  const [period, setPeriod] = useState<Period>("today");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [search, setSearch] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [opened, setOpened] = useState<CatalogProduct | null>(null);
  const { data, problem } = useLoaded<Report>(reportUrl(period, from, to));
  const summary = data?.summary;
  const reported = new Map(data?.products.map((row) => [row.productId, row]));
  const catalogIds = new Set(products.map((product) => product.id));
  const rows = [
    ...products.map((product) => ({ product, report: reported.get(product.id) })),
    // Deleted since, but sold in this period.
    ...(data?.products ?? []).filter((row) => !catalogIds.has(row.productId)).map((report) => ({
      product: { id: report.productId, name: report.name, category: report.category, price: 0, costPrice: 0, emoji: "📦", unit: "PIECE" as Unit, madeToOrder: false }, report,
    })),
  ].map((row) => ({ ...row, profit: Number(row.report?.estimatedProfit ?? 0), health: profitHealth(row.product.costPrice, row.product.price) }))
    .filter((row) => row.product.name.toLowerCase().includes(search.trim().toLowerCase()))
    .filter((row) => show === "all" || (show === "sold" && Number(row.report?.unitsSold) > 0)
      || (show === "loss" && (row.health === "loss" || row.profit < 0)) || (show === "low" && row.health === "low"))
    .sort((a, b) => b.profit - a.profit || a.product.name.localeCompare(b.product.name));
  const cards = summary ? [
    ["Sales without tax", Number(summary.grossRevenue) - Number(summary.tax)],
    ["Cost of what was sold", Number(summary.costOfGoods)],
    ["Wasted or lost", Number(summary.waste)],
    ["Expenses", Number(summary.expenseTotal)],
    ...(kitchen ? [["Raw materials bought", Number(summary.materialsBought)] as const] : []),
  ] as const : [];
  const net = Number(summary?.netProfit ?? 0);

  return <div className="control-page">
    <div className="section-title"><div><p className="eyebrow">PROFIT AND LOSS</p><h1>Profit</h1></div></div>
    <div className="control-filters panel">
      <select className="select-small" aria-label="Period" value={period} onChange={(event) => setPeriod(event.target.value as Period)}>
        <option value="today">Today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="month">This month</option><option value="custom">Choose dates</option>
      </select>
      {period === "custom" && <>
        <input className="select-small" type="date" aria-label="From" max={to || undefined} value={from} onChange={(event) => setFrom(event.target.value)} />
        <input className="select-small" type="date" aria-label="To" min={from || undefined} value={to} onChange={(event) => setTo(event.target.value)} />
      </>}
    </div>
    {problem && <p className="report-error" role="alert">{problem}</p>}
    {!data && !problem && <div className="loading-banner"><span />Loading…</div>}
    {summary && <div className="profit-cards">
      <span className={`panel profit-net ${net < 0 ? "profit-net-loss" : ""}`}><small>{net < 0 ? "Net loss" : "Net profit"}</small><strong>{money(Math.abs(net))}</strong></span>
      {cards.map(([label, amount]) => <span className="panel" key={label}><small>{label}</small><strong>{money(amount)}</strong></span>)}
    </div>}
    {kitchen && summary && <p className="modal-label">Raw materials count as a cost when they are used in a sale, not on the day you buy them.</p>}
    {kitchen && Boolean(data?.learning.length) && <p className="modal-label"><strong>Profit is too high for now:</strong> it is not known yet how much is used of {data!.learning.join(", ")}. The cost is added to these sales when you mark it as finished in Raw materials.</p>}
    <section className="panel products-table-panel">
      <div className="control-filters">
        <label className="search-field"><Search size={15} /><input type="search" placeholder="Search products" aria-label="Search" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <select className="select-small" aria-label="Show" value={show} onChange={(event) => setShow(event.target.value as Show)}>
          <option value="all">All products</option><option value="sold">Sold in this period</option><option value="loss">Making a loss</option><option value="low">Low profit</option>
        </select>
      </div>
      <div className="table-scroll"><table className="data-table">
        <thead><tr><th>PRODUCT</th><th>COST</th><th>PRICE</th><th>PROFIT EACH</th><th>MARGIN</th><th>SOLD</th><th>SALES</th><th>WASTED</th><th>PROFIT / LOSS</th></tr></thead>
        <tbody>{rows.map(({ product, report, profit, health }) => {
          const known = catalogIds.has(product.id);
          return <tr key={product.id}>
            <td><span className="product-cell"><span className="product-thumb thumb-0"><ProductPicture image={product.emoji} /></span><span>
              {known ? <button className="control-name name-button" onClick={() => setOpened(product)}>{product.name}</button> : <strong>{product.name}</strong>}
              <small>{known ? product.category : "Deleted product"}</small></span></span></td>
            <td>{known && product.costPrice ? money(product.costPrice) : "–"}</td><td>{known ? money(product.price) : "–"}</td>
            <td className={health === "loss" ? "money-loss" : ""}>{known && product.costPrice ? money(product.price - product.costPrice) : "–"}{known && <HealthTag health={health} />}</td>
            <td>{known && product.costPrice ? marginText(product.costPrice, product.price) : "–"}</td>
            <td>{Number(report?.unitsSold ?? 0)}</td><td>{money(report?.netSales ?? 0)}</td>
            <td>{Number(report?.waste) ? money(report!.waste) : "–"}</td>
            <td className={profit < 0 ? "money-loss" : "amount-cell"}>{money(profit)}</td>
          </tr>;
        })}</tbody>
      </table>{!rows.length && <div className="empty-state"><strong>Nothing matches these filters</strong></div>}</div>
    </section>
    {opened && <Dialog title={opened.name} onClose={() => setOpened(null)}>
      {opened.madeToOrder ? <Ingredients product={opened} money={money} /> : <Prices product={opened} money={money} />}
    </Dialog>}
  </div>;
}

function Prices({ product, money }: { product: CatalogProduct; money: Money }) {
  const { data, problem } = useLoaded<{ buys: { id: number; date: string; supplier: string; quantity: string; unitCost: string }[] }>(`/api/products/${product.id}/prices`);
  if (problem) return <p className="form-error" role="alert">{problem}</p>;
  if (!data) return <div className="loading-banner"><span />Loading…</div>;
  if (!data.buys.length) return <div className="empty-state"><strong>No received purchases yet</strong><span>Its cost of {money(product.costPrice)} was typed in by hand. Prices from Purchases are listed here.</span></div>;
  return <div className="table-scroll"><table className="data-table">
    <thead><tr><th>BOUGHT ON</th><th>SUPPLIER</th><th>QUANTITY</th><th>PRICE OF ONE</th><th>PROFIT AT TODAY’S PRICE</th></tr></thead>
    <tbody>{data.buys.map((buy) => <tr key={buy.id}>
      <td>{new Date(buy.date).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })}</td><td>{buy.supplier}</td>
      <td>{quantityText(buy.quantity, product.unit)}</td><td className="amount-cell">{money(buy.unitCost)}</td>
      <td className={Number(buy.unitCost) > product.price ? "money-loss" : ""}>{money(product.price - Number(buy.unitCost))}</td>
    </tr>)}</tbody>
  </table></div>;
}

function Ingredients({ product, money }: { product: CatalogProduct; money: Money }) {
  const dishes = useLoaded<{ dishes: Dish[] }>("/api/dishes");
  const materials = useLoaded<{ materials: Material[] }>("/api/materials");
  const problem = dishes.problem || materials.problem;
  if (problem) return <p className="form-error" role="alert">{problem}</p>;
  if (!dishes.data || !materials.data) return <div className="loading-banner"><span />Loading…</div>;
  const dish = dishes.data.dishes.find((item) => item.id === product.id);
  const byId = new Map(materials.data.materials.map((material) => [material.id, material]));
  return <div className="table-scroll"><table className="data-table">
    <thead><tr><th>IN ONE {product.name.toUpperCase()}</th><th>AMOUNT</th><th>AVERAGE PRICE</th><th>COST</th></tr></thead>
    <tbody>{dish?.ingredients.map((item) => {
      const material = byId.get(item.materialId);
      const quantity = Number(item.quantity) / Number(dish.makes);
      return material && <tr key={item.materialId}><td>{material.name}</td><td>{quantity > 0 ? quantityText(quantity, material.unit) : "Still learning"}</td><td>{money(material.averageCost)}</td>
        <td className="amount-cell">{money(quantity * Number(material.averageCost))}</td></tr>;
    })}</tbody>
  </table></div>;
}
