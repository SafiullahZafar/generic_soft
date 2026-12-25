"use client";

import { useState } from "react";
import { CircleCheckBig, History, Plus, Search, ShoppingCart, SlidersHorizontal, Trash2 } from "lucide-react";
import { Dialog, problemText, request } from "../control/shared";
import { FormDialog, LearningTag } from "./parts";
import { plain, quantityText, unitNames, useLoaded, type Material, type Money, type Unit } from "./shared";

type Entry = { id: number; type: "BUY" | "WASTE" | "COUNT"; quantity: string; unitCost: string; total: string | null; note: string | null; date: string };
type Period = {
  id: number; date: string; note: string | null; periodStart: string; periodUsed: string; uses: { sold: string; product: { name: string } }[];
};

const isLow = (material: Material) => Number(material.stock) <= Number(material.reorderLevel);
const value = (material: Material) => Math.max(0, Number(material.stock)) * Number(material.averageCost);

function PriceChange({ now, before }: { now: number; before: number | null }) {
  if (before === null || !before || now === before) return null;
  const percent = Math.abs(((now - before) / before) * 100);
  return <span className={now > before ? "price-up" : "price-down"}>{now > before ? "▲" : "▼"} {percent < 1 ? "<1" : Math.round(percent)}%</span>;
}

/** What the kitchen buys to cook with: stock, today's price and every earlier price. */
export default function MaterialsPage({ average, money, onNotice, onChanged }: { average: boolean; money: Money; onNotice: (message: string) => void; onChanged: () => void }) {
  const { data, problem, load } = useLoaded<{ materials: Material[] }>("/api/materials");
  const [search, setSearch] = useState("");
  const [lowOnly, setLowOnly] = useState(false);
  const [open, setOpen] = useState<"buy" | "add" | null>(null);
  const [viewed, setViewed] = useState<Material | null>(null);
  const [adjusted, setAdjusted] = useState<Material | null>(null);
  const [finished, setFinished] = useState<Material | null>(null);
  const [removed, setRemoved] = useState<Material | null>(null);
  const materials = data?.materials ?? [];
  const wanted = search.trim().toLowerCase();
  const rows = materials.filter((material) => material.name.toLowerCase().includes(wanted) && (!lowOnly || isLow(material)));

  function refresh(message: string) {
    onNotice(message);
    void load();
    onChanged();
  }
  function done(message: string) {
    setOpen(null);
    setAdjusted(null);
    setFinished(null);
    setRemoved(null);
    refresh(message);
  }

  return <div className="control-page">
    <div className="section-title">
      <div><p className="eyebrow">KITCHEN</p><h1>Raw materials</h1></div>
      <div className="section-actions">
        <button className="button button-outline" onClick={() => setOpen("add")}><Plus size={15} />Add raw material</button>
        <button className="button button-accent" disabled={!materials.length} onClick={() => setOpen("buy")}><ShoppingCart size={15} />Enter today’s buying</button>
      </div>
    </div>
    {average && <p className="modal-label">Enter what you buy, and press <strong>Finished</strong> when something runs out. The software then works out how much one dish takes, and gets more exact each time.</p>}
    <div className="control-live">
      <span className="panel"><small>Raw materials</small><strong>{data ? materials.length : "–"}</strong></span>
      <span className="panel"><small>Low or finished</small><strong>{data ? materials.filter(isLow).length : "–"}</strong></span>
      <span className="panel"><small>Value in stock</small><strong>{data ? money(materials.reduce((sum, material) => sum + value(material), 0)) : "–"}</strong></span>
    </div>
    <section className="panel products-table-panel">
      <div className="control-filters">
        <label className="search-field"><Search size={15} /><input type="search" placeholder="Search raw materials" aria-label="Search" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <select className="select-small" aria-label="Stock" value={lowOnly ? "low" : "all"} onChange={(event) => setLowOnly(event.target.value === "low")}>
          <option value="all">All</option><option value="low">Low or finished</option>
        </select>
      </div>
      {problem && <p className="report-error" role="alert">{problem}</p>}
      {!data && !problem && <div className="loading-banner"><span />Loading…</div>}
      {data && <div className="table-scroll"><table className="data-table">
        <thead><tr><th>RAW MATERIAL</th><th>IN STOCK</th><th>LAST PRICE</th><th>AVERAGE PRICE</th><th>VALUE</th><th></th></tr></thead>
        <tbody>{rows.map((material) => <tr key={material.id}>
          <td><button className="control-name name-button" onClick={() => setViewed(material)}>{material.name}</button></td>
          <td>{quantityText(material.stock, material.unit)}{isLow(material) && <span className="health-tag health-low">{Number(material.stock) <= 0 ? "Finished" : "Low"}</span>}{average && material.learning && <LearningTag />}</td>
          <td>{material.lastCost === null ? "–" : <>{money(material.lastCost)} / {unitNames[material.unit]} <PriceChange now={Number(material.lastCost)} before={material.previousCost === null ? null : Number(material.previousCost)} /></>}</td>
          <td>{money(material.averageCost)}</td>
          <td className="amount-cell">{money(value(material))}</td>
          <td><div className="row-actions">
            {average && <button className="button button-outline" aria-label={`${material.name} is finished`} onClick={() => setFinished(material)}><CircleCheckBig size={14} />Finished</button>}
            <button className="button button-outline" onClick={() => setViewed(material)}><History size={14} />Prices</button>
            <button className="icon-button tiny" title={average ? "Waste" : "Waste or count"} aria-label={`${average ? "Waste" : "Waste or count"} ${material.name}`} onClick={() => setAdjusted(material)}><SlidersHorizontal size={15} /></button>
            <button className="icon-button tiny delete-button" title="Delete" aria-label={`Delete ${material.name}`} onClick={() => setRemoved(material)}><Trash2 size={15} /></button>
          </div></td>
        </tr>)}</tbody>
      </table>
      {!rows.length && <div className="empty-state"><strong>{materials.length ? "Nothing matches" : "No raw materials yet"}</strong>
        <span>{materials.length ? "Change the search or filter." : "Add what you buy to cook with, for example chicken, flour or oil."}</span></div>}</div>}
    </section>
    {open === "add" && <AddDialog onClose={() => setOpen(null)} onSaved={(name) => done(`${name} added.`)} />}
    {open === "buy" && <BuyDialog materials={materials} money={money} onClose={() => setOpen(null)} onSaved={() => done("Buying saved. Recipe costs are up to date.")} />}
    {adjusted && <AdjustDialog material={adjusted} average={average} onClose={() => setAdjusted(null)} onSaved={() => done("Stock updated.")} />}
    {finished && <FinishDialog material={finished} onClose={() => setFinished(null)} onSaved={done} />}
    {viewed && <HistoryDialog key={viewed.id} material={materials.find((item) => item.id === viewed.id) ?? viewed} money={money} onClose={() => setViewed(null)} onChanged={refresh} />}
    {removed && <FormDialog title={`Delete ${removed.name}?`} action="Delete" danger onClose={() => setRemoved(null)} onSave={async () => {
      await request(`/api/materials/${removed.id}`, "DELETE");
      done(`${removed.name} deleted.`);
    }}><p className="confirm-copy">It leaves this list. Earlier profit reports stay as they are.</p></FormDialog>}
  </div>;
}

function AddDialog({ onClose, onSaved }: { onClose: () => void; onSaved: (name: string) => void }) {
  const [name, setName] = useState("");
  const [unit, setUnit] = useState<Unit>("KG");
  const [quantity, setQuantity] = useState("");
  const [total, setTotal] = useState("");
  const [reorderLevel, setReorderLevel] = useState("");
  const step = unit === "PIECE" ? 1 : "any";
  return <FormDialog title="Add raw material" action="Add" onClose={onClose} onSave={async () => {
    await request("/api/materials", "POST", {
      name, unit, reorderLevel: reorderLevel || "0", ...(Number(quantity) > 0 ? { quantity, total: total || "0" } : {}),
    });
    onSaved(name.trim());
  }}>
    <label>Name<input autoFocus required maxLength={160} placeholder="For example chicken" value={name} onChange={(event) => setName(event.target.value)} /></label>
    <div className="form-grid">
      <label>Bought by<select value={unit} onChange={(event) => setUnit(event.target.value as Unit)}>
        <option value="KG">Kilogram</option><option value="LITER">Liter</option><option value="PIECE">Piece</option>
      </select></label>
      <label>Warn me when stock is at<input type="number" min={0} step={step} placeholder="0" value={reorderLevel} onChange={(event) => setReorderLevel(event.target.value)} /></label>
      <label>In stock now ({unitNames[unit]}, optional)<input type="number" min={0} step={step} value={quantity} onChange={(event) => setQuantity(event.target.value)} /></label>
      <label>Total paid for it<input type="number" min={0} step="0.01" required={Number(quantity) > 0} value={total} onChange={(event) => setTotal(event.target.value)} /></label>
    </div>
  </FormDialog>;
}

type Line = { quantity: string; price: string; total: string };
const emptyLine: Line = { quantity: "", price: "", total: "" };

/** One day's buying: only the rows that are filled in are saved. */
function BuyDialog({ materials, money, onClose, onSaved }: { materials: Material[]; money: Money; onClose: () => void; onSaved: () => void }) {
  const [today] = useState(() => localDate(new Date()));
  const [date, setDate] = useState(today);
  const [lines, setLines] = useState<Record<number, Line>>({});
  const filled = materials.filter((material) => Number(lines[material.id]?.quantity) > 0);
  const total = filled.reduce((sum, material) => sum + Number(lines[material.id].total || 0), 0);

  function change(id: number, field: keyof Line, text: string) {
    setLines((current) => {
      const line = { ...(current[id] ?? emptyLine), [field]: text };
      const quantity = Number(line.quantity);
      // People know either the price of one kg or the whole bill, so each fills in the other.
      if (field === "total") line.price = quantity > 0 && text ? plain(Number(text) / quantity) : line.price;
      else line.total = quantity > 0 && line.price ? String(Number((quantity * Number(line.price)).toFixed(2))) : "";
      return { ...current, [id]: line };
    });
  }

  return <FormDialog title="Enter buying" action={filled.length ? `Save ${filled.length} (${money(total)})` : "Save"} onClose={onClose} onSave={async () => {
    if (!filled.length) throw new Error("Enter how much you bought of at least one raw material.");
    const missing = filled.find((material) => !(Number(lines[material.id].total) > 0));
    if (missing) throw new Error(`Enter the price of ${missing.name}.`);
    await request("/api/materials/buy", "POST", {
      date: date === today ? new Date().toISOString() : new Date(`${date}T12:00:00`).toISOString(),
      items: filled.map((material) => ({ materialId: material.id, quantity: lines[material.id].quantity, total: lines[material.id].total })),
    });
    onSaved();
  }}>
    <label>Date<input type="date" required max={today} value={date} onChange={(event) => setDate(event.target.value)} /></label>
    <p className="modal-label">Fill in only what you bought. Enter the price of one, or the total.</p>
    <div className="buy-lines">
      <div className="buy-line buy-head" aria-hidden="true"><span>Raw material</span><span>Quantity</span><span>Price of one</span><span>Total</span></div>
      {materials.map((material) => {
        const line = lines[material.id] ?? emptyLine;
        return <div className="buy-line" key={material.id}>
          <span><strong>{material.name}</strong><small>{material.lastCost === null ? "Never bought" : `Last ${money(material.lastCost)}`}</small></span>
          <input type="number" min={0} step={material.unit === "PIECE" ? 1 : "any"} placeholder={unitNames[material.unit]} aria-label={`${material.name} quantity`} value={line.quantity} onChange={(event) => change(material.id, "quantity", event.target.value)} />
          <input type="number" min={0} step="any" placeholder={`per ${unitNames[material.unit]}`} aria-label={`${material.name} price of one`} value={line.price} onChange={(event) => change(material.id, "price", event.target.value)} />
          <input type="number" min={0} step="0.01" placeholder="total" aria-label={`${material.name} total`} value={line.total} onChange={(event) => change(material.id, "total", event.target.value)} />
        </div>;
      })}
    </div>
  </FormDialog>;
}

function localDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Says that a material ran out, which is what the average use is worked out from. */
function FinishDialog({ material, onClose, onSaved }: { material: Material; onClose: () => void; onSaved: (message: string) => void }) {
  const [left, setLeft] = useState("0");
  return <FormDialog title={`${material.name} finished?`} action="Save" onClose={onClose} onSave={async () => {
    const { use } = await request<{ use: { used: string; sold: string } | null }>(`/api/materials/${material.id}/entries`, "POST", { type: "COUNT", quantity: left || "0" });
    if (!use) return onSaved("Stock updated.");
    const used = `${quantityText(use.used, material.unit)} ${material.name} used`;
    onSaved(Number(use.sold) > 0 ? `${used} for ${Number(use.sold)} sold. The average is updated.` : `${used}, but nothing made of it was sold, so there is nothing to learn from.`);
  }}>
    <label>How much is still there? ({unitNames[material.unit]})
      <input autoFocus required type="number" min={0} step={material.unit === "PIECE" ? 1 : "any"} value={left} onChange={(event) => setLeft(event.target.value)} /></label>
    <p className="modal-label">Leave 0 if it is all gone. Do this before you enter new buying of {material.name}, and enter spoiled goods as waste first.</p>
  </FormDialog>;
}

function AdjustDialog({ material, average, onClose, onSaved }: { material: Material; average: boolean; onClose: () => void; onSaved: () => void }) {
  const [type, setType] = useState<"WASTE" | "COUNT">("WASTE");
  const [quantity, setQuantity] = useState("");
  const [note, setNote] = useState("");
  return <FormDialog title={material.name} action="Save" onClose={onClose} onSave={async () => {
    await request(`/api/materials/${material.id}/entries`, "POST", { type, quantity, note });
    onSaved();
  }}>
    {!average && <label>What happened<select value={type} onChange={(event) => setType(event.target.value as "WASTE" | "COUNT")}>
      <option value="WASTE">Some was spoiled or thrown away</option><option value="COUNT">I counted what is really there</option>
    </select></label>}
    <label>{type === "WASTE" ? "How much was wasted" : "How much is there"} ({unitNames[material.unit]})
      <input autoFocus required type="number" min={0} step={material.unit === "PIECE" ? 1 : "any"} value={quantity} onChange={(event) => setQuantity(event.target.value)} /></label>
    <label>Note (optional)<input maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} /></label>
    <p className="modal-label">The software shows {quantityText(material.stock, material.unit)}. {average ? "Waste" : "What is missing"} counts as a loss in Profit.</p>
  </FormDialog>;
}

function HistoryDialog({ material, money, onClose, onChanged }: { material: Material; money: Money; onClose: () => void; onChanged: (message: string) => void }) {
  const { data, problem, load } = useLoaded<{ buys: Entry[]; changes: Entry[]; periods: Period[] }>(`/api/materials/${material.id}/entries`);
  const [name, setName] = useState(material.name);
  const [reorderLevel, setReorderLevel] = useState(String(Number(material.reorderLevel)));
  const [busy, setBusy] = useState(false);
  const [saveProblem, setSaveProblem] = useState("");
  const [confirming, setConfirming] = useState<number | null>(null);
  const day = (date: string) => new Date(date).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });

  async function run(message: string, work: () => Promise<unknown>) {
    setBusy(true);
    setSaveProblem("");
    try {
      await work();
      setConfirming(null);
      onChanged(message);
      await load();
    } catch (error) {
      setSaveProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  }
  const remove = (entry: Pick<Entry, "id" | "date">) => confirming === entry.id
    ? <button className="button button-danger" disabled={busy} onClick={() => void run("Entry removed.", () => request(`/api/materials/${material.id}/entries/${entry.id}`, "DELETE"))}>Remove?</button>
    : <button className="icon-button tiny delete-button" aria-label={`Remove entry of ${day(entry.date)}`} onClick={() => setConfirming(entry.id)}><Trash2 size={14} /></button>;
  const costs = data?.buys.map((entry) => Number(entry.unitCost)) ?? [];

  return <Dialog title={material.name} onClose={onClose}>
    <div className="history">
      {costs.length > 0 && <div className="control-live">
        <span className="panel"><small>Lowest price</small><strong>{money(Math.min(...costs))}</strong></span>
        <span className="panel"><small>Highest price</small><strong>{money(Math.max(...costs))}</strong></span>
        <span className="panel"><small>Average in stock</small><strong>{money(material.averageCost)}</strong></span>
      </div>}
      {(problem || saveProblem) && <p className="form-error" role="alert">{problem || saveProblem}</p>}
      {!data && !problem && <div className="loading-banner"><span />Loading…</div>}
      {data && <div className="table-scroll"><table className="data-table">
        <thead><tr><th>BOUGHT ON</th><th>QUANTITY</th><th>PRICE / {unitNames[material.unit].toUpperCase()}</th><th>TOTAL</th><th></th></tr></thead>
        <tbody>{data.buys.map((entry, index) => <tr key={entry.id}>
          <td>{day(entry.date)}</td><td>{quantityText(entry.quantity, material.unit)}</td>
          <td>{money(entry.unitCost)} <PriceChange now={Number(entry.unitCost)} before={costs[index + 1] ?? null} /></td>
          <td className="amount-cell">{money(entry.total ?? 0)}</td><td>{remove(entry)}</td>
        </tr>)}</tbody>
      </table>{!data.buys.length && <div className="empty-state"><strong>Nothing bought yet</strong></div>}</div>}
      {Boolean(data?.periods.length) && <div className="table-scroll"><table className="data-table">
        <thead><tr><th>LASTED</th><th>USED</th><th>SOLD IN THAT TIME</th><th></th></tr></thead>
        <tbody>{data?.periods.map((period) => <tr key={period.id}>
          <td>{day(period.periodStart)} – {day(period.date)}{period.note && <small className="period-note">{period.note}</small>}</td><td>{quantityText(period.periodUsed, material.unit)}</td>
          <td className="period-sold">{period.uses.map((use) => `${Number(use.sold)} ${use.product.name}`).join(", ") || "Nothing"}</td><td>{remove(period)}</td>
        </tr>)}</tbody>
      </table></div>}
      {Boolean(data?.changes.length) && <div className="table-scroll"><table className="data-table">
        <thead><tr><th>WASTE AND COUNTS</th><th>CHANGE</th><th>NOTE</th><th></th></tr></thead>
        <tbody>{data?.changes.map((entry) => <tr key={entry.id}>
          <td>{day(entry.date)} · {entry.type === "WASTE" ? "wasted" : "counted"}</td><td>{quantityText(entry.quantity, material.unit)}</td><td>{entry.note || "–"}</td><td>{remove(entry)}</td>
        </tr>)}</tbody>
      </table></div>}
      <form className="product-form history-edit" onSubmit={(event) => {
        event.preventDefault();
        void run("Changes saved.", () => request(`/api/materials/${material.id}`, "PATCH", { name, reorderLevel: reorderLevel || "0" }));
      }}>
        <label>Name<input required maxLength={160} value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label>Warn me at ({unitNames[material.unit]})<input type="number" min={0} step="any" value={reorderLevel} onChange={(event) => setReorderLevel(event.target.value)} /></label>
        <button className="button button-outline" disabled={busy}>Save</button>
      </form>
    </div>
  </Dialog>;
}
