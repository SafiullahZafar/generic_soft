"use client";

import { useState } from "react";
import { Plus, Search, Trash2, X } from "lucide-react";
import { request } from "../control/shared";
import { PhotoField, ProductPicture, savePhoto } from "../product-picture";
import { FormDialog, HealthTag, LearningTag } from "./parts";
import { inputUnits, marginText, plain, profitHealth, quantityText, useLoaded, type Dish, type Material, type Money } from "./shared";

type ReadyProduct = { id: number; name: string; category: string; price: number; emoji: string };

/** Products the kitchen makes: what goes into each one, what that costs and what it earns. */
export default function RecipesPage({ average, money, categories, readyProducts, onNotice, onChanged, onOpenMaterials }: {
  /** The software works out the amounts itself. */
  average: boolean;
  money: Money;
  categories: string[];
  readyProducts: ReadyProduct[];
  onNotice: (message: string) => void;
  onChanged: () => void;
  onOpenMaterials: () => void;
}) {
  const dishes = useLoaded<{ dishes: Dish[] }>("/api/dishes");
  const materials = useLoaded<{ materials: Material[] }>("/api/materials");
  const [search, setSearch] = useState("");
  const [edited, setEdited] = useState<Dish | "new" | null>(null);
  const [removed, setRemoved] = useState<Dish | null>(null);
  const all = dishes.data?.dishes ?? [];
  const rows = all.filter((dish) => `${dish.name} ${dish.category}`.toLowerCase().includes(search.trim().toLowerCase()));
  const problem = dishes.problem || materials.problem;
  const noMaterials = materials.data?.materials.length === 0;

  function done(message: string) {
    setEdited(null);
    setRemoved(null);
    onNotice(message);
    void dishes.load();
    onChanged();
  }

  return <div className="control-page">
    <div className="section-title">
      <div><p className="eyebrow">KITCHEN</p><h1>Recipes</h1></div>
      <button className="button button-accent" disabled={!materials.data || noMaterials} onClick={() => setEdited("new")}><Plus size={15} />New recipe</button>
    </div>
    {problem && <p className="report-error" role="alert">{problem}</p>}
    {noMaterials && !all.length ? <section className="panel empty-state"><strong>Add your raw materials first</strong>
      <span>A recipe is made of them, so its cost follows the prices you pay.</span>
      <button className="button button-accent" onClick={onOpenMaterials}>Open raw materials</button></section>
      : <section className="panel products-table-panel">
        <div className="control-filters"><label className="search-field"><Search size={15} /><input type="search" placeholder="Search recipes" aria-label="Search" value={search} onChange={(event) => setSearch(event.target.value)} /></label></div>
        {!dishes.data && !problem && <div className="loading-banner"><span />Loading…</div>}
        {dishes.data && <div className="table-scroll"><table className="data-table">
          <thead><tr><th>PRODUCT</th><th>COST TO MAKE</th><th>PRICE</th><th>PROFIT EACH</th><th>MARGIN</th><th>CAN MAKE</th><th></th></tr></thead>
          <tbody>{rows.map((dish) => {
            const cost = Number(dish.cost);
            const price = Number(dish.price);
            return <tr key={dish.id}>
              <td><span className="product-cell"><span className="product-thumb thumb-0"><ProductPicture image={dish.image ?? "🍽️"} /></span><span><strong>{dish.name}</strong><small>{dish.category}</small></span></span></td>
              <td>{dish.learning ? <LearningTag /> : money(cost)}</td><td>{money(price)}</td>
              {dish.learning ? <><td>–</td><td>–</td></> : <><td className={price < cost ? "money-loss" : "amount-cell"}>{money(price - cost)}<HealthTag health={profitHealth(cost, price)} /></td>
                <td>{marginText(cost, price)}</td></>}
              <td>{dish.portionsLeft === null ? "–" : Number(dish.portionsLeft) > 0 ? Number(dish.portionsLeft).toLocaleString("en-US") : <span className="health-tag health-low">Buy materials</span>}</td>
              <td><div className="row-actions">
                <button className="button button-outline" disabled={!materials.data} aria-label={`Edit ${dish.name}`} onClick={() => setEdited(dish)}>Edit</button>
                <button className="icon-button tiny delete-button" title="Delete" aria-label={`Delete ${dish.name}`} onClick={() => setRemoved(dish)}><Trash2 size={15} /></button>
              </div></td>
            </tr>;
          })}</tbody>
        </table>{!rows.length && <div className="empty-state"><strong>{all.length ? "Nothing matches" : "No recipes yet"}</strong><span>{all.length ? "Change the search." : "Add a product you make and what goes into it."}</span></div>}</div>}
      </section>}
    {edited && materials.data && <RecipeDialog average={average} dish={edited === "new" ? null : edited} materials={materials.data.materials} categories={categories}
      readyProducts={readyProducts} money={money} onClose={() => setEdited(null)} onSaved={(name) => done(`${name} saved.`)} />}
    {removed && <FormDialog title={`Delete ${removed.name}?`} action="Delete" danger onClose={() => setRemoved(null)} onSave={async () => {
      await request(`/api/products/${removed.id}`, "DELETE");
      done(`${removed.name} deleted.`);
    }}><p className="confirm-copy">The product and its recipe are removed.</p></FormDialog>}
  </div>;
}

type Row = { key: number; materialId: string; amount: string; unit: number; share: string };

/** How much of a raw material a dish takes, next to the other dishes made of it. */
const shares = [["0.5", "Half of others"], ["1", "Normal"], ["1.5", "1.5 times"], ["2", "2 times"], ["3", "3 times"], ["4", "4 times"], ["6", "6 times"], ["8", "8 times"]];

function startRows(dish: Dish | null, materials: Material[], average: boolean): Row[] {
  if (!dish) return [{ key: 0, materialId: "", amount: "", unit: 0, share: "1" }];
  return dish.ingredients.map((item, key) => {
    // Only what a person typed is typed again; the learned amount is shown next to it.
    const quantity = Number((average ? item.typedQuantity : item.quantity) ?? 0);
    const units = inputUnits[materials.find((material) => material.id === item.materialId)?.unit ?? "KG"];
    const unit = quantity > 0 && quantity < 1 && units.length > 1 ? 1 : 0;
    return { key, materialId: String(item.materialId), amount: quantity > 0 ? plain(quantity / units[unit].size) : "", unit, share: String(Number(item.share)) };
  });
}

function RecipeDialog({ average, dish, materials, categories, readyProducts, money, onClose, onSaved }: {
  average: boolean;
  dish: Dish | null;
  materials: Material[];
  categories: string[];
  readyProducts: ReadyProduct[];
  money: Money;
  onClose: () => void;
  onSaved: (name: string) => void;
}) {
  const [productId, setProductId] = useState(dish?.id ?? 0);
  const [name, setName] = useState(dish?.name ?? "");
  const [category, setCategory] = useState(dish?.category ?? categories[0] ?? "");
  const [price, setPrice] = useState(dish ? String(Number(dish.price)) : "");
  const [makes, setMakes] = useState(dish ? String(Number(dish.makes)) : "1");
  const [image, setImage] = useState(dish?.image ?? "🍽️");
  const [photo, setPhoto] = useState("");
  const [rows, setRows] = useState(() => startRows(dish, materials, average));
  const change = (key: number, fields: Partial<Row>) => setRows((current) => current.map((row) => row.key === key ? { ...row, ...fields } : row));
  const lines = rows.map((row) => {
    const material = materials.find((item) => item.id === Number(row.materialId));
    const typed = material ? Number(row.amount) * inputUnits[material.unit][row.unit].size : 0;
    const saved = average ? dish?.ingredients.find((item) => item.materialId === material?.id) : undefined;
    // Differs from the typed amount only once the average is known.
    const learned = saved && Number(saved.quantity) > 0 && Number(saved.quantity) !== Number(saved.typedQuantity) ? Number(saved.quantity) : null;
    const quantity = learned ?? typed;
    return { row, material, typed, learned, quantity, cost: material ? quantity * Number(material.averageCost) : 0 };
  });
  const cost = Number(makes) > 0 ? lines.reduce((sum, line) => sum + line.cost, 0) / Number(makes) : 0;
  const learning = average && lines.some((line) => line.material && line.quantity === 0);
  const unpriced = lines.find((line) => line.material && Number(line.material.averageCost) === 0);

  async function save() {
    const saved = await request<{ product: { id: number } }>(productId ? `/api/dishes/${productId}` : "/api/dishes", productId ? "PUT" : "POST", {
      name, category, price, makes,
      ingredients: lines.filter((line) => line.material).map((line) => average
        ? { materialId: line.material!.id, ...(line.typed > 0 ? { quantity: plain(line.typed) } : {}), share: line.row.share }
        : { materialId: line.material!.id, quantity: plain(line.quantity) }),
    });
    // From here on a second try must change this product instead of adding another.
    setProductId(saved.product.id);
    if (photo) await savePhoto(saved.product.id, photo);
    onSaved(name.trim());
  }

  return <FormDialog title={dish ? `Recipe: ${dish.name}` : "New recipe"} action="Save recipe" onClose={onClose} onSave={save}>
    <PhotoField image={photo || image} onChange={setPhoto} />
    {!dish && readyProducts.length > 0 && <label>Recipe for<select value={readyProducts.some((product) => product.id === productId) ? productId : 0} onChange={(event) => {
      const product = readyProducts.find((item) => item.id === Number(event.target.value));
      setProductId(product?.id ?? 0);
      if (!product) return;
      setName(product.name);
      setCategory(product.category);
      setPrice(String(product.price));
      setImage(product.emoji);
    }}><option value={0}>A new product</option>{readyProducts.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select></label>}
    <label>Product name<input required maxLength={160} placeholder="For example chicken burger" value={name} onChange={(event) => setName(event.target.value)} /></label>
    <div className="form-grid">
      <label>Category<input required maxLength={80} list="recipe-categories" value={category} onChange={(event) => setCategory(event.target.value)} />
        <datalist id="recipe-categories">{categories.map((item) => <option key={item} value={item} />)}</datalist></label>
      <label>Selling price of one<input required type="number" min="0.01" step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} /></label>
    </div>
    {!average && <label>This recipe makes how many?<input required type="number" min="0.001" step="0.001" value={makes} onChange={(event) => setMakes(event.target.value)} /></label>}
    <p className="modal-label">{average ? "What goes into it. Leave the amount empty if you do not know it: the software works it out." : "What goes into it"}</p>
    <div className={`recipe-rows ${average ? "recipe-rows-average" : ""}`}>{lines.map(({ row, material, learned, cost: lineCost }) => <div className="recipe-row" key={row.key}>
      <select required aria-label="Raw material" value={row.materialId} onChange={(event) => change(row.key, { materialId: event.target.value, unit: 0 })}>
        <option value="">Choose</option>
        {materials.filter((item) => item.id === material?.id || !rows.some((other) => Number(other.materialId) === item.id)).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
      <input required={!average} type="number" min={0} step="any" placeholder={average ? "Not known" : "How much"} aria-label={`Amount of ${material?.name ?? "raw material"}`} value={row.amount} onChange={(event) => change(row.key, { amount: event.target.value })} />
      <select aria-label="Unit" disabled={!material} value={row.unit} onChange={(event) => change(row.key, { unit: Number(event.target.value) })}>
        {(material ? inputUnits[material.unit] : [{ name: "unit" }]).map((unit, index) => <option key={unit.name} value={index}>{unit.name}</option>)}
      </select>
      {average ? <select aria-label={`${material?.name ?? "Raw material"} compared with other dishes`} value={row.share} onChange={(event) => change(row.key, { share: event.target.value })}>
        {(shares.some(([value]) => value === row.share) ? shares : [...shares, [row.share, `${row.share} times`]]).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select> : <span className="recipe-cost">{material ? money(lineCost) : "–"}</span>}
      <button type="button" className="icon-button tiny" disabled={rows.length === 1} aria-label={`Remove ${material?.name ?? "row"}`} onClick={() => setRows((current) => current.filter((item) => item.key !== row.key))}><X size={14} /></button>
      {learned !== null && material && <small className="recipe-learned">Learned: {quantityText(learned / Number(makes), material.unit)} in one, {money(lineCost / Number(makes))}</small>}
    </div>)}</div>
    {average && <p className="modal-label">The last choice is only for raw materials used in several dishes: a family burger with twice the chicken is “2 times”.</p>}
    <button type="button" className="button button-outline" disabled={rows.length >= materials.length} onClick={() => setRows((current) => [...current, { key: Math.max(...current.map((row) => row.key)) + 1, materialId: "", amount: "", unit: 0, share: "1" }])}><Plus size={14} />Add raw material</button>
    {learning ? <p className="modal-label">The cost and profit appear once every raw material in it was finished one time.</p> : <div className="recipe-sum" aria-live="polite">
      <span><small>Cost of one</small><strong>{money(cost)}</strong></span>
      <span><small>Profit on one</small><strong className={Number(price) < cost ? "money-loss" : ""}>{price ? money(Number(price) - cost) : "–"}</strong></span>
      <span><small>Margin</small><strong>{price ? marginText(cost, Number(price)) : "–"}</strong></span>
      {price && <HealthTag health={profitHealth(cost, Number(price))} />}
    </div>}
    {unpriced && !learning && <p className="modal-label">{unpriced.material?.name} has no price yet, so the real cost is higher. Enter its buying in Raw materials.</p>}
  </FormDialog>;
}
