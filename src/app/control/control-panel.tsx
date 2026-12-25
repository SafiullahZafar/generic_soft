"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { MessageSquare, Plus, Settings, Trash2, X } from "lucide-react";
import type { AppRole, Feature } from "@/lib/access";
import type { systemSettingsInput } from "@/server/control-service";
import type { z } from "zod";

type Account = {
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
  voiceLimit: number | null;
  textLimit: number | null;
  voiceUsed: number;
  textUsed: number;
  totalCommands: number;
  device: string | null;
  lastSeenAt: string | null;
  shopId: string;
};
type Shop = { id: string; name: string };
type SystemSettings = z.infer<typeof systemSettingsInput>;
type Overview = {
  accounts: Account[];
  demos: Account[];
  demoCount: number;
  shops: Shop[];
  live: { staff: number; demos: number };
  settings: SystemSettings;
};
type Visit = {
  id: number;
  name: string;
  email: string | null;
  device: string;
  startedAt: string;
  lastSeenAt: string;
  isLive: boolean;
  commands: number;
};
type Tab = "accounts" | "demos" | "log" | "settings";

const REFRESH_MS = 15_000;
const UNLIMITED = -1;
const NEW_SHOP = "new";
const tabs: [Tab, string][] = [["accounts", "Accounts"], ["demos", "Demo users"], ["log", "Activity log"], ["settings", "Demo settings"]];

async function request<T>(url: string, method = "GET", body?: unknown): Promise<T> {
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

const problemText = (error: unknown) => error instanceof Error ? error.message : "Something went wrong.";
const dateTime = (value: string) => new Date(value).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

function duration(from: string, to: string) {
  const minutes = Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60_000);
  if (minutes < 1) return "under 1 min";
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** Choice of a normal limit, no limit, none at all, or a number of commands per hour. */
function LimitField({ label, value, defaultLabel, onChange }: {
  label: string;
  value: number | null;
  defaultLabel?: string;
  onChange: (value: number | null) => void;
}) {
  const kind = value === null ? "default" : value === UNLIMITED ? "unlimited" : value === 0 ? "off" : "number";
  return <div className="control-limit">
    <label>{label}<select value={kind} onChange={(event) => onChange(
      { default: null, unlimited: UNLIMITED, off: 0, number: 4 }[event.target.value as "default" | "unlimited" | "off" | "number"],
    )}>
      {defaultLabel && <option value="default">{defaultLabel}</option>}
      <option value="number">Number per hour</option>
      <option value="unlimited">Unlimited</option>
      <option value="off">Off</option>
    </select></label>
    {kind === "number" && <label>Commands per hour<input type="number" min={1} max={10000} required value={value ?? 1}
      onChange={(event) => onChange(Math.max(1, Math.trunc(Number(event.target.value)) || 1))} /></label>}
  </div>;
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="modal modal-wide" role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal-heading"><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
      {children}
    </section>
  </div>;
}

/** The shop whose data the account sees. Accounts in one shop share everything in it. */
function ShopField({ shops, value, onChange }: { shops: Shop[]; value: string; onChange: (value: string) => void }) {
  return <label>Shop data<select value={value} onChange={(event) => onChange(event.target.value)}>
    <option value={NEW_SHOP}>New private shop (starts empty)</option>
    {shops.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}{shop.id === "main" ? " (main)" : ""}</option>)}
  </select></label>;
}

function NewAccountDialog({ shops, onClose, onSaved }: { shops: Shop[]; onClose: () => void; onSaved: () => void }) {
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

function AccountDialog({ account, settings, shops, onClose, onSaved }: {
  account: Account;
  settings: SystemSettings;
  shops: Shop[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(account.name);
  const [email, setEmail] = useState(account.email);
  const [password, setPassword] = useState("");
  const [role, setRole] = useState(account.role);
  const [shopId, setShopId] = useState(account.shopId);
  const [isActive, setIsActive] = useState(account.isActive);
  const [features, setFeatures] = useState<Feature[]>(account.features ?? account.roleFeatures);
  const [voiceLimit, setVoiceLimit] = useState(account.voiceLimit);
  const [textLimit, setTextLimit] = useState(account.textLimit);
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const roleChanged = role !== account.role;
  const describe = (limit: number) => limit === UNLIMITED ? "unlimited" : limit === 0 ? "off" : `${limit} per hour`;

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setProblem("");
    const everything = account.roleFeatures.every((feature) => features.includes(feature));
    try {
      await request(`/api/control/accounts/${account.id}`, "PATCH", {
        name,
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
      // The super admin now looks at another shop, so everything on screen must be loaded again.
      if (account.isSuperAdmin && shopId !== account.shopId) window.location.reload();
      else onSaved();
    } catch (error) {
      setProblem(problemText(error));
      setSaving(false);
    }
  }

  return <Dialog title={`Manage ${account.name}`} onClose={onClose}>
    <form className="product-form" onSubmit={save}>
      <label>Name<input required maxLength={160} value={name} onChange={(event) => setName(event.target.value)} /></label>
      {!account.isDemo && <>
        <label>Email<input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label>New password<input type="password" autoComplete="new-password" minLength={12} maxLength={200} value={password}
          placeholder="Leave empty to keep the current one" onChange={(event) => setPassword(event.target.value)} /></label>
      </>}
      {!account.isDemo && !account.isSuperAdmin && <label>Role<select value={role} onChange={(event) => setRole(event.target.value as AppRole)}>
        <option value="ADMIN">Admin</option><option value="MANAGER">Manager</option><option value="CASHIER">Cashier</option>
      </select></label>}
      {!account.isDemo && <ShopField shops={shops} value={shopId} onChange={setShopId} />}
      {shopId !== account.shopId && <p className="modal-label">{account.isSuperAdmin
        ? "You will see that shop's data on every page."
        : "They will be signed out and then see only that shop. Records they already made stay in the old shop."}</p>}
      <LimitField label="Voice commands" value={voiceLimit} onChange={setVoiceLimit}
        defaultLabel={account.isDemo ? `Demo default (${describe(settings.demoVoiceLimit)})` : "Normal"} />
      <LimitField label="Text commands" value={textLimit} onChange={setTextLimit}
        defaultLabel={account.isDemo ? `Demo default (${describe(settings.demoTextLimit)})` : "Normal"} />
      {!account.isSuperAdmin && <>
        {roleChanged ? <p className="modal-label">Save the new role first, then choose its access.</p> : <fieldset className="control-features">
          <legend>Can use</legend>
          {account.roleFeatures.map((feature) => <label key={feature} className="checkbox-field">
            <input type="checkbox" checked={features.includes(feature)} onChange={(event) => setFeatures((current) =>
              event.target.checked ? [...current, feature] : current.filter((item) => item !== feature))} />
            {feature === "Voice" ? "Voice and text commands" : feature}
          </label>)}
        </fieldset>}
        <label className="checkbox-field"><input type="checkbox" checked={isActive} onChange={(event) => setIsActive(event.target.checked)} />Can sign in</label>
      </>}
      {problem && <p className="form-error" role="alert">{problem}</p>}
      <div className="modal-actions">
        <button type="button" className="button button-outline" onClick={onClose}>Cancel</button>
        <button className="button button-accent" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
      </div>
    </form>
  </Dialog>;
}

function MessageDialog({ account, onClose, onSent }: { account: Account; onClose: () => void; onSent: () => void }) {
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

function DemoSettings({ settings, onSaved }: { settings: SystemSettings; onSaved: () => void }) {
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
    } finally {
      setSaving(false);
    }
  }

  return <form className="product-form control-settings" onSubmit={save}>
    <label className="checkbox-field"><input type="checkbox" checked={draft.demoEnabled}
      onChange={(event) => setDraft({ ...draft, demoEnabled: event.target.checked })} />Show “Try the demo” on the sign-in page</label>
    <LimitField label="Voice commands for each demo user" value={draft.demoVoiceLimit}
      onChange={(value) => setDraft({ ...draft, demoVoiceLimit: value ?? 0 })} />
    <LimitField label="Text commands for each demo user" value={draft.demoTextLimit}
      onChange={(value) => setDraft({ ...draft, demoTextLimit: value ?? 0 })} />
    <p className="modal-label">A limit set on one demo user is used instead of these.</p>
    {problem && <p className="form-error" role="alert">{problem}</p>}
    <div className="modal-actions"><button className="button button-accent" disabled={saving}>{saving ? "Saving…" : "Save demo settings"}</button></div>
  </form>;
}

function ActivityLog() {
  const [who, setWho] = useState<"all" | "staff" | "demo">("all");
  const [page, setPage] = useState(1);
  const [log, setLog] = useState<{ visits: Visit[]; pageCount: number } | null>(null);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    let active = true;
    const load = () => request<{ visits: Visit[]; pageCount: number }>(`/api/control/visits?who=${who}&page=${page}`)
      .then((result) => { if (active) { setLog(result); setProblem(""); } })
      .catch((error: unknown) => { if (active) setProblem(problemText(error)); });
    void load();
    const timer = window.setInterval(() => void load(), REFRESH_MS);
    return () => { active = false; window.clearInterval(timer); };
  }, [who, page]);

  return <>
    <div className="control-toolbar"><select className="select-small" aria-label="Whose activity" value={who}
      onChange={(event) => { setWho(event.target.value as typeof who); setPage(1); }}>
      <option value="all">Everyone</option><option value="staff">Accounts only</option><option value="demo">Demo users only</option>
    </select></div>
    {problem && <p className="report-error" role="alert">{problem}</p>}
    <div className="table-scroll"><table className="data-table">
      <thead><tr><th>USER</th><th>DEVICE</th><th>FROM</th><th>LAST SEEN</th><th>TIME USED</th><th>COMMANDS</th></tr></thead>
      <tbody>{log?.visits.map((visit) => <tr key={visit.id}>
        <td><strong>{visit.name}</strong>{visit.email && <small className="control-sub">{visit.email}</small>}</td>
        <td>{visit.device}</td>
        <td>{dateTime(visit.startedAt)}</td>
        <td>{visit.isLive ? <span className="status-pill"><span />Live now</span> : dateTime(visit.lastSeenAt)}</td>
        <td>{duration(visit.startedAt, visit.lastSeenAt)}</td>
        <td>{visit.commands}</td>
      </tr>)}</tbody>
    </table>
    {log && !log.visits.length && <div className="empty-state"><strong>No activity yet</strong></div>}
    {log && <div className="pagination">
      <button className="button button-outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
      <span>Page {page} of {log.pageCount}</span>
      <button className="button button-outline" disabled={page >= log.pageCount} onClick={() => setPage(page + 1)}>Next</button>
    </div>}</div>
  </>;
}

/** Super admin page: accounts, demo users, their limits and access, messages and the activity log. */
export default function ControlPanel({ onNotice }: { onNotice: (message: string) => void }) {
  const [tab, setTab] = useState<Tab>("accounts");
  const [overview, setOverview] = useState<Overview | null>(null);
  const [problem, setProblem] = useState("");
  const [adding, setAdding] = useState(false);
  const [managed, setManaged] = useState<Account | null>(null);
  const [recipient, setRecipient] = useState<Account | null>(null);
  const [removing, setRemoving] = useState<Account | null>(null);
  const [busy, setBusy] = useState(false);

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

  function done(message: string) {
    setAdding(false);
    setManaged(null);
    setRecipient(null);
    setRemoving(null);
    onNotice(message);
    void load();
  }

  async function remove(account: Account) {
    setBusy(true);
    try {
      const { result } = await request<{ result: "deleted" | "switched_off" }>(`/api/control/accounts/${account.id}`, "DELETE");
      done(result === "deleted" ? `${account.name} deleted.` : `${account.name} has sales history, so the login was switched off instead.`);
    } catch (error) {
      setRemoving(null);
      setProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  }

  function use(account: Account, kind: "voice" | "text") {
    const used = kind === "voice" ? account.voiceUsed : account.textUsed;
    const own = kind === "voice" ? account.voiceLimit : account.textLimit;
    const demoDefault = kind === "voice" ? overview!.settings.demoVoiceLimit : overview!.settings.demoTextLimit;
    const limit = own ?? (account.isDemo ? demoDefault : null);
    return `${used} / ${limit === null ? "normal" : limit === UNLIMITED ? "unlimited" : limit === 0 ? "off" : limit}`;
  }

  const rows = tab === "demos" ? overview?.demos : overview?.accounts;

  return <div className="control-page">
    <div className="section-title"><div><p className="eyebrow">SUPER ADMIN</p><h1>Control</h1></div><button className="button button-accent" disabled={!overview} onClick={() => setAdding(true)}><Plus size={15} />Add account</button></div>
    <div className="control-live">
      <span className="panel"><small>Accounts live now</small><strong>{overview?.live.staff ?? "–"}</strong></span>
      <span className="panel"><small>Demo users live now</small><strong>{overview?.live.demos ?? "–"}</strong></span>
      <span className="panel"><small>All demo users</small><strong>{overview?.demoCount ?? "–"}</strong></span>
    </div>
    <section className="panel products-table-panel">
      <div className="control-tabs" role="tablist">{tabs.map(([key, label]) =>
        <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? "active" : ""} onClick={() => setTab(key)}>{label}</button>)}
      </div>
      {problem && <p className="report-error" role="alert">{problem}</p>}
      {!overview && !problem && <div className="loading-banner"><span />Loading…</div>}
      {overview && (tab === "accounts" || tab === "demos") && <div className="table-scroll"><table className="data-table">
        <thead><tr><th>USER</th>{tab === "accounts" && <th>SHOP</th>}<th>STATUS</th><th>DEVICE</th><th>VOICE THIS HOUR</th><th>TEXT THIS HOUR</th><th>ALL COMMANDS</th><th></th></tr></thead>
        <tbody>{rows?.map((account) => <tr key={account.id}>
          <td><strong>{account.name}</strong><small className="control-sub">{account.isDemo ? "Demo user" : account.email}</small></td>
          {tab === "accounts" && <td>{overview.shops.find((shop) => shop.id === account.shopId)?.name ?? "–"}<small className="control-sub">{account.role.toLowerCase()}</small></td>}
          <td>{!account.isActive ? <span className="status-pill status-muted"><span />Switched off</span>
            : account.isLive ? <span className="status-pill"><span />Live now</span>
              : account.lastSeenAt ? dateTime(account.lastSeenAt) : "Never opened"}</td>
          <td>{account.device ?? "–"}</td>
          <td>{use(account, "voice")}</td>
          <td>{use(account, "text")}</td>
          <td>{account.totalCommands}</td>
          <td><div className="row-actions">
            <button className="icon-button tiny" aria-label={`Message ${account.name}`} title="Send a message" onClick={() => setRecipient(account)}><MessageSquare size={15} /></button>
            <button className="icon-button tiny" aria-label={`Manage ${account.name}`} title="Limits and access" onClick={() => setManaged(account)}><Settings size={15} /></button>
            {!account.isSuperAdmin && <button className="icon-button tiny delete-button" aria-label={`Delete ${account.name}`} title="Delete" onClick={() => setRemoving(account)}><Trash2 size={15} /></button>}
          </div></td>
        </tr>)}</tbody>
      </table>
      {!rows?.length && <div className="empty-state"><strong>{tab === "demos" ? "No demo users yet" : "No accounts"}</strong></div>}</div>}
      {overview && tab === "log" && <ActivityLog />}
      {overview && tab === "settings" && <DemoSettings settings={overview.settings} onSaved={() => done("Demo settings saved.")} />}
    </section>
    {adding && overview && <NewAccountDialog shops={overview.shops} onClose={() => setAdding(false)} onSaved={() => done("Account added.")} />}
    {managed && overview && <AccountDialog account={managed} shops={overview.shops} settings={overview.settings} onClose={() => setManaged(null)} onSaved={() => done("Changes saved.")} />}
    {recipient && <MessageDialog account={recipient} onClose={() => setRecipient(null)} onSent={() => done(`Message sent to ${recipient.name}.`)} />}
    {removing && <Dialog title={`Delete ${removing.name}?`} onClose={() => setRemoving(null)}>
      <p className="confirm-copy">{removing.isDemo
        ? "This removes the demo user and everything in their demo shop. This cannot be undone."
        : "They can no longer sign in. If they have sales history, the login is switched off and the records are kept."}</p>
      <div className="modal-actions">
        <button className="button button-outline" onClick={() => setRemoving(null)}>Cancel</button>
        <button className="button button-danger" disabled={busy} onClick={() => void remove(removing)}>Delete</button>
      </div>
    </Dialog>}
  </div>;
}
