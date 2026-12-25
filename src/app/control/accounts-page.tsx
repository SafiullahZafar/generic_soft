"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MessageSquare, Plus, Search, Settings, Trash2 } from "lucide-react";
import { UNLIMITED } from "@/lib/access";
import { DemoSettingsDialog, MessageDialog, NewAccountDialog } from "./dialogs";
import ManageAccount from "./manage-account";
import { businessTypeNames, dateTime, Dialog, problemText, request, useAddressChoice, useOverview, type Account } from "./shared";

type Status = "all" | "live" | "away" | "off" | "used-up";

const reached = (used: number, limit: number) => limit !== UNLIMITED && used >= limit;
const usedUp = (account: Account) => reached(account.voiceUsed, account.voiceLimit) || reached(account.textUsed, account.textLimit);

function matchesStatus(account: Account, status: Status) {
  if (status === "live") return account.isLive;
  if (status === "away") return account.isActive && !account.isLive;
  if (status === "off") return !account.isActive;
  if (status === "used-up") return usedUp(account);
  return true;
}

function Use({ used, limit }: { used: number; limit: number }) {
  return <span className={reached(used, limit) ? "control-use used-up" : "control-use"}>{used} of {limit === UNLIMITED ? "unlimited" : limit}</span>;
}

/** Super admin list of the accounts, or of the demo users. Opening one shows its own page. */
export default function AccountsPage({ kind, onNotice }: { kind: "staff" | "demo"; onNotice: (message: string) => void }) {
  const router = useRouter();
  const { overview, problem, load } = useOverview();
  const managedId = useAddressChoice();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<Status>("all");
  const [role, setRole] = useState("all");
  const [shop, setShop] = useState("all");
  const [type, setType] = useState("all");
  const [open, setOpen] = useState<"add" | "settings" | null>(null);
  const [recipient, setRecipient] = useState<Account | null>(null);
  const [removing, setRemoving] = useState<Account | null>(null);
  const [removeProblem, setRemoveProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const isDemo = kind === "demo";
  const all = (isDemo ? overview?.demos : overview?.accounts) ?? [];
  const wanted = search.trim().toLowerCase();
  const rows = all.filter((account) =>
    (!wanted || account.name.toLowerCase().includes(wanted) || (!isDemo && account.email.toLowerCase().includes(wanted))) &&
    matchesStatus(account, status) && (role === "all" || account.role === role) && (shop === "all" || account.shopId === shop) && (type === "all" || account.businessType === type));
  const filtered = Boolean(wanted) || status !== "all" || role !== "all" || shop !== "all" || type !== "all";
  const managed = all.find((account) => account.id === managedId);

  function done(message: string) {
    setOpen(null);
    setRecipient(null);
    setRemoving(null);
    onNotice(message);
    void load();
  }

  async function remove(account: Account) {
    setBusy(true);
    setRemoveProblem("");
    try {
      const { result } = await request<{ result: "deleted" | "switched_off" }>(`/api/control/accounts/${account.id}`, "DELETE");
      done(result === "deleted" ? `${account.name} deleted.` : `${account.name} has sales history, so the login was switched off instead.`);
    } catch (error) {
      setRemoveProblem(problemText(error));
    } finally {
      setBusy(false);
    }
  }

  const back = () => { window.location.hash = ""; };
  if (managed && overview) {
    return <ManageAccount key={managed.id} account={managed} shops={overview.shops} onBack={back}
      onActivity={() => router.push(`/activity#${managed.id}`)} onSaved={() => { back(); done("Changes saved."); }} />;
  }

  return <div className="control-page">
    <div className="section-title">
      <div><p className="eyebrow">SUPER ADMIN</p><h1>{isDemo ? "Demo users" : "Accounts"}</h1></div>
      {isDemo
        ? <button className="button button-accent" disabled={!overview} onClick={() => setOpen("settings")}><Settings size={15} />Demo settings</button>
        : <button className="button button-accent" disabled={!overview} onClick={() => setOpen("add")}><Plus size={15} />Add account</button>}
    </div>
    <div className="control-live">
      <span className="panel"><small>{isDemo ? "All demo users" : "All accounts"}</small><strong>{overview ? (isDemo ? overview.demoCount : all.length) : "–"}</strong></span>
      <span className="panel"><small>Live now</small><strong>{overview ? (isDemo ? overview.live.demos : overview.live.staff) : "–"}</strong></span>
      <span className="panel"><small>Used all commands</small><strong>{overview ? all.filter(usedUp).length : "–"}</strong></span>
    </div>
    <section className="panel products-table-panel">
      <div className="control-filters">
        <label className="search-field"><Search size={15} /><input type="search" placeholder={isDemo ? "Search, for example demo_3" : "Search name or email"}
          aria-label="Search" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <select className="select-small" aria-label="Status" value={status} onChange={(event) => setStatus(event.target.value as Status)}>
          <option value="all">Any status</option><option value="live">Live now</option><option value="away">Not live</option>
          <option value="used-up">Used all commands</option><option value="off">Switched off</option>
        </select>
        <select className="select-small" aria-label="Business type" value={type} onChange={(event) => setType(event.target.value)}>
          <option value="all">Mart and cooking</option><option value="MART">Mart</option><option value="KITCHEN">Cooking</option>
        </select>
        {!isDemo && <>
          <select className="select-small" aria-label="Role" value={role} onChange={(event) => setRole(event.target.value)}>
            <option value="all">Any role</option><option value="ADMIN">Admin</option><option value="MANAGER">Manager</option><option value="CASHIER">Cashier</option>
          </select>
          <select className="select-small" aria-label="Shop" value={shop} onChange={(event) => setShop(event.target.value)}>
            <option value="all">Any shop</option>{overview?.shops.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </>}
        {filtered && <button className="button button-outline" onClick={() => { setSearch(""); setStatus("all"); setRole("all"); setShop("all"); setType("all"); }}>Clear</button>}
      </div>
      {problem && <p className="report-error" role="alert">{problem}</p>}
      {!overview && !problem && <div className="loading-banner"><span />Loading…</div>}
      {overview && <div className="table-scroll"><table className="data-table">
        <thead><tr><th>USER</th>{!isDemo && <th>SHOP</th>}<th>TYPE</th><th>STATUS</th><th>DEVICE</th><th>VOICE THIS HOUR</th><th>TEXT THIS HOUR</th><th>ALL TIME</th><th></th></tr></thead>
        <tbody>{rows.map((account) => <tr key={account.id}>
          <td><a className="control-name" href={`#${account.id}`}>{account.name}</a>
            {!isDemo && <small className="control-sub">{account.email}</small>}</td>
          {!isDemo && <td>{overview.shops.find((item) => item.id === account.shopId)?.name ?? "–"}<small className="control-sub">{account.isSuperAdmin ? "super admin" : account.role.toLowerCase()}</small></td>}
          <td>{businessTypeNames[account.businessType]}</td>
          <td>{!account.isActive ? <span className="status-pill status-muted"><span />Switched off</span>
            : account.isLive ? <span className="status-pill"><span />Live now</span>
              : account.lastSeenAt ? dateTime(account.lastSeenAt) : "Never opened"}</td>
          <td>{account.device ?? "–"}</td>
          <td><Use used={account.voiceUsed} limit={account.voiceLimit} /></td>
          <td><Use used={account.textUsed} limit={account.textLimit} /></td>
          <td>{account.totalCommands}</td>
          <td><div className="row-actions">
            <a className="button button-outline" href={`#${account.id}`} aria-label={`Manage ${account.name}`}>Manage</a>
            <button className="icon-button tiny" aria-label={`Message ${account.name}`} title="Send a message" onClick={() => setRecipient(account)}><MessageSquare size={15} /></button>
            {!account.isSuperAdmin && <button className="icon-button tiny delete-button" aria-label={`Delete ${account.name}`} title="Delete" onClick={() => { setRemoveProblem(""); setRemoving(account); }}><Trash2 size={15} /></button>}
          </div></td>
        </tr>)}</tbody>
      </table>
      {!rows.length && <div className="empty-state"><strong>{filtered ? "Nothing matches these filters" : isDemo ? "No demo users yet" : "No accounts"}</strong></div>}</div>}
    </section>
    {open === "add" && overview && <NewAccountDialog shops={overview.shops} onClose={() => setOpen(null)} onSaved={() => done("Account added.")} />}
    {open === "settings" && overview && <DemoSettingsDialog settings={overview.settings} onClose={() => setOpen(null)} onSaved={() => done("Demo settings saved.")} />}
    {recipient && <MessageDialog account={recipient} onClose={() => setRecipient(null)} onSent={() => done(`Message sent to ${recipient.name}.`)} />}
    {removing && <Dialog title={`Delete ${removing.name}?`} onClose={() => setRemoving(null)}>
      <p className="confirm-copy">{removing.isDemo
        ? "This removes the demo user and everything in their demo shop. This cannot be undone."
        : "They can no longer sign in. If they have sales history, the login is switched off and the records are kept."}</p>
      {removeProblem && <p className="form-error" role="alert">{removeProblem}</p>}
      <div className="modal-actions">
        <button className="button button-outline" onClick={() => setRemoving(null)}>Cancel</button>
        <button className="button button-danger" disabled={busy} onClick={() => void remove(removing)}>Delete</button>
      </div>
    </Dialog>}
  </div>;
}
