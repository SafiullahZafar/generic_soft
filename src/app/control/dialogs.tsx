"use client";

import { FormEvent, useState } from "react";
import type { AppRole } from "@/lib/access";
import { Dialog, LimitField, NEW_SHOP, problemText, request, type Account, type Shop, type SystemSettings } from "./shared";

/** The shop whose data the account sees. Accounts in one shop share everything in it. */
export function ShopField({ shops, value, onChange }: { shops: Shop[]; value: string; onChange: (value: string) => void }) {
  return <label>Shop data<select value={value} onChange={(event) => onChange(event.target.value)}>
    <option value={NEW_SHOP}>New private shop (starts empty)</option>
    {shops.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}{shop.id === "main" ? " (main)" : ""}</option>)}
  </select></label>;
}

export function NewAccountDialog({ shops, onClose, onSaved }: { shops: Shop[]; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<AppRole>("ADMIN");
  const [shopId, setShopId] = useState(NEW_SHOP);
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setProblem("");
    try {
      await request("/api/control/accounts", "POST", { name, email, password, role, shopId });
      onSaved();
    } catch (error) {
      setProblem(problemText(error));
      setSaving(false);
    }
  }

  return <Dialog title="Add account" onClose={onClose}>
    <form className="product-form" onSubmit={save}>
      <label>Name<input autoFocus required maxLength={160} value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label>Email<input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      <label>Password (12 characters or more)<input type="password" autoComplete="new-password" required minLength={12} maxLength={200} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
      <label>Role<select value={role} onChange={(event) => {
        const next = event.target.value as AppRole;
        setRole(next);
        // An admin gets a shop of their own; other staff work in an existing one.
        setShopId(next === "ADMIN" ? NEW_SHOP : "main");
      }}>
        <option value="ADMIN">Admin</option><option value="MANAGER">Manager</option><option value="CASHIER">Cashier</option>
      </select></label>
      <ShopField shops={shops} value={shopId} onChange={setShopId} />
      {problem && <p className="form-error" role="alert">{problem}</p>}
      <div className="modal-actions">
        <button type="button" className="button button-outline" onClick={onClose}>Cancel</button>
        <button className="button button-accent" disabled={saving}>{saving ? "Saving…" : "Add account"}</button>
      </div>
    </form>
  </Dialog>;
}

export function MessageDialog({ account, onClose, onSent }: { account: Account; onClose: () => void; onSent: () => void }) {
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState("");
  const [sending, setSending] = useState(false);

  async function send(event: FormEvent) {
    event.preventDefault();
    setSending(true);
    setProblem("");
    try {
      await request("/api/control/messages", "POST", { userId: account.id, message });
      onSent();
    } catch (error) {
      setProblem(problemText(error));
      setSending(false);
    }
  }

  return <Dialog title={`Message to ${account.name}`} onClose={onClose}>
    <form className="product-form" onSubmit={send}>
      <label>Message<textarea autoFocus required rows={4} maxLength={500} dir="auto" value={message} onChange={(event) => setMessage(event.target.value)} /></label>
      <p className="modal-label">Only {account.name} sees it{account.isLive ? ", within about 20 seconds." : ", the next time they open the software."}</p>
      {problem && <p className="form-error" role="alert">{problem}</p>}
      <div className="modal-actions">
        <button type="button" className="button button-outline" onClick={onClose}>Cancel</button>
        <button className="button button-accent" disabled={sending || !message.trim()}>{sending ? "Sending…" : "Send"}</button>
      </div>
    </form>
  </Dialog>;
}

export function DemoSettingsDialog({ settings, onClose, onSaved }: { settings: SystemSettings; onClose: () => void; onSaved: () => void }) {
  const [draft, setDraft] = useState(settings);
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setProblem("");
    try {
      await request("/api/control/settings", "PUT", draft);
      onSaved();
    } catch (error) {
      setProblem(problemText(error));
      setSaving(false);
    }
  }

  return <Dialog title="Settings for all demo users" onClose={onClose}>
    <form className="product-form" onSubmit={save}>
      <LimitField label="Voice commands per hour" value={draft.demoVoiceLimit} onChange={(demoVoiceLimit) => setDraft((current) => ({ ...current, demoVoiceLimit }))} />
      <LimitField label="Text commands per hour" value={draft.demoTextLimit} onChange={(demoTextLimit) => setDraft((current) => ({ ...current, demoTextLimit }))} />
      <p className="modal-label">0 means none. A demo user with a limit of their own keeps it.</p>
      <label className="checkbox-field"><input type="checkbox" checked={draft.demoEnabled}
        onChange={(event) => setDraft((current) => ({ ...current, demoEnabled: event.target.checked }))} />Show “Try the demo” on the sign-in page</label>
      {problem && <p className="form-error" role="alert">{problem}</p>}
      <div className="modal-actions">
        <button type="button" className="button button-outline" onClick={onClose}>Cancel</button>
        <button className="button button-accent" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
      </div>
    </form>
  </Dialog>;
}
