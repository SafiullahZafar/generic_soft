"use client";

import { FormEvent, useState } from "react";
import { ArrowLeft } from "lucide-react";
import type { AppRole, Feature } from "@/lib/access";
import { BusinessTypeField, ShopField } from "./dialogs";
import { kindOf, LimitField, problemText, request, type Account, type Shop } from "./shared";

/** One account on a page of its own: details, command limits and access. */
export default function ManageAccount({ account, shops, onBack, onActivity, onSaved }: {
  account: Account;
  shops: Shop[];
  onBack: () => void;
  onActivity: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(account.name);
  const [email, setEmail] = useState(account.email);
  const [password, setPassword] = useState("");
  const [role, setRole] = useState(account.role);
  const [shopId, setShopId] = useState(account.shopId);
  const [kind, setKind] = useState(() => kindOf(account));
  const kindChanged = kind.businessType !== account.businessType || kind.recipeMode !== account.recipeMode;
  const [isActive, setIsActive] = useState(account.isActive);
  const [features, setFeatures] = useState<Feature[]>(account.features ?? account.roleFeatures);
  // Undefined until changed, so a user keeps following the general limit unless given one of their own.
  const [voiceLimit, setVoiceLimit] = useState<number>();
  const [textLimit, setTextLimit] = useState<number>();
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const roleChanged = role !== account.role;

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setProblem("");
    const everything = account.roleFeatures.every((feature) => features.includes(feature));
    try {
      await request(`/api/control/accounts/${account.id}`, "PATCH", {
        name,
        ...kind,
        voiceLimit,
        textLimit,
        ...(account.isDemo ? {} : { email, shopId, ...(password ? { password } : {}) }),
        ...(account.isSuperAdmin ? {} : {
          isActive,
          ...(account.isDemo ? {} : { role }),
          // A different role has different pages, so its access starts complete.
          features: roleChanged || everything ? null : features,
        }),
      });
      onSaved();
      // The super admin now looks at another shop, so everything on screen must be loaded again.
      if (account.isSuperAdmin && (shopId !== account.shopId || kindChanged)) window.location.reload();
    } catch (error) {
      setProblem(problemText(error));
      setSaving(false);
    }
  }

  return <form className="control-page" onSubmit={save}>
    <div className="section-title">
      <div>
        <button type="button" className="control-back" onClick={onBack}><ArrowLeft size={14} />{account.isDemo ? "All demo users" : "All accounts"}</button>
        <h1>{account.name}</h1>
      </div>
      <button type="button" className="button button-outline" onClick={onActivity}>See activity</button>
    </div>
    <div className="control-cards">
      <section className="panel product-form">
        <h2>Details</h2>
        <label>Name<input required maxLength={160} value={name} onChange={(event) => setName(event.target.value)} /></label>
        {!account.isDemo && <>
          <label>Email<input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <label>New password<input type="password" autoComplete="new-password" minLength={12} maxLength={200} value={password}
            placeholder="Leave empty to keep the current one" onChange={(event) => setPassword(event.target.value)} /></label>
          {!account.isSuperAdmin && <label>Role<select value={role} onChange={(event) => setRole(event.target.value as AppRole)}>
            <option value="ADMIN">Admin</option><option value="MANAGER">Manager</option><option value="CASHIER">Cashier</option>
          </select></label>}
          <ShopField shops={shops} value={shopId} onChange={(id) => {
            setShopId(id);
            const shop = shops.find((candidate) => candidate.id === id);
            if (shop) setKind(kindOf(shop));
          }} />
          {shopId !== account.shopId && <p className="modal-label">{account.isSuperAdmin
            ? "You will see that shop's data on every page."
            : "They will be signed out and then see only that shop. Records they already made stay in the old shop."}</p>}
        </>}
        <BusinessTypeField value={kind} onChange={setKind} />
        {kindChanged && shopId === account.shopId && <p className="modal-label">This counts for everyone in this shop at once. Nothing they saved is removed.</p>}
        {!account.isSuperAdmin && <label className="checkbox-field"><input type="checkbox" checked={isActive} onChange={(event) => setIsActive(event.target.checked)} />Can sign in</label>}
      </section>
      <div className="control-column">
        <section className="panel product-form">
          <h2>Commands per hour</h2>
          <LimitField label="Voice commands" value={voiceLimit ?? account.voiceLimit} onChange={setVoiceLimit} />
          <LimitField label="Text commands" value={textLimit ?? account.textLimit} onChange={setTextLimit} />
          <p className="modal-label">Used this hour: {account.voiceUsed} voice, {account.textUsed} text. 0 means none.</p>
        </section>
        {!account.isSuperAdmin && <section className="panel product-form">
          <h2>Can use</h2>
          {roleChanged ? <p className="modal-label">Save the new role first, then choose its access.</p> : <>
            <div className="control-quick">
              <button type="button" className="button button-outline" onClick={() => setFeatures(account.roleFeatures)}>All</button>
              <button type="button" className="button button-outline" onClick={() => setFeatures([])}>None</button>
            </div>
            <div className="control-features">{account.roleFeatures.map((feature) => <label key={feature} className="checkbox-field">
              <input type="checkbox" checked={features.includes(feature)} onChange={(event) => setFeatures((current) =>
                event.target.checked ? [...current, feature] : current.filter((item) => item !== feature))} />
              {feature === "Voice" ? "Voice and text" : feature}
            </label>)}</div>
          </>}
        </section>}
      </div>
    </div>
    {problem && <p className="form-error" role="alert">{problem}</p>}
    <div className="modal-actions control-save">
      <button type="button" className="button button-outline" onClick={onBack}>Cancel</button>
      <button className="button button-accent" disabled={saving}>{saving ? "Saving…" : "Save changes"}</button>
    </div>
  </form>;
}
