"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Check, CircleDollarSign, Plus, Search, Users } from "lucide-react";

type AppRole = "ADMIN" | "MANAGER" | "CASHIER";
type Customer = {
  id: string;
  name: string;
  phone: string | null;
  archived: boolean;
  aliases: { id: number; alias: string }[];
  balance: string | number;
};
type LedgerEntry = {
  id: string;
  type: string;
  amount: string | number;
  createdAt: string;
  order: { orderNumber: string } | null;
  payment: { method: string } | null;
  createdBy: { name: string } | null;
};
type CustomerDetail = Customer & { ledger: LedgerEntry[] };

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body: unknown = await response.json();
  if (!response.ok) {
    const message = typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
      ? body.error
      : `Request failed (${response.status}).`;
    throw new Error(message);
  }
  return body as T;
}

export default function CustomerWorkspace({ role, currency }: { role: AppRole; currency: string }) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [selected, setSelected] = useState<CustomerDetail | null>(null);
  const [search, setSearch] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [aliases, setAliases] = useState("");
  const [openingBalance, setOpeningBalance] = useState("0.00");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("CASH");
  const [paymentNote, setPaymentNote] = useState("");

  const canManage = role !== "CASHIER";
  const money = (value: string | number) => new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
  }).format(Number(value));

  const refreshSelected = useCallback(async (id: string) => {
    const result = await request<{ customer: CustomerDetail }>(`/api/customers/${id}`);
    setSelected(result.customer);
  }, []);

  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({ limit: "100", search });
    if (showArchived) query.set("archived", "true");
    request<{ customers: Customer[] }>(`/api/customers?${query}`)
      .then(({ customers: result }) => {
        if (!active) return;
        setCustomers(result);
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : "Unable to load customers.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [search, showArchived]);

  function startCreate() {
    setEditingId(null);
    setName("");
    setPhone("");
    setAliases("");
    setOpeningBalance("0.00");
    setError("");
  }

  function startEdit(customer: Customer) {
    setEditingId(customer.id);
    setName(customer.name);
    setPhone(customer.phone ?? "");
    setAliases(customer.aliases.map((alias) => alias.alias).join(", "));
    setOpeningBalance("0.00");
    setError("");
  }

  async function saveCustomer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    const payload = {
      name: name.trim(),
      phone: phone.trim() || null,
      aliases: aliases.split(",").map((alias) => alias.trim()).filter(Boolean),
      ...(!editingId ? { openingBalance } : {}),
    };
    try {
      const path = editingId ? `/api/customers/${editingId}` : "/api/customers";
      const result = await request<{ customer: Customer }>(path, {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      setSelectedId(result.customer.id);
      setEditingId(null);
      setNotice(editingId ? "Customer updated." : "Customer added.");
      const query = new URLSearchParams({ limit: "100", search });
      if (showArchived) query.set("archived", "true");
      const list = await request<{ customers: Customer[] }>(`/api/customers?${query}`);
      setCustomers(list.customers);
      await refreshSelected(result.customer.id);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save customer.");
    } finally {
      setSaving(false);
    }
  }

  async function recordPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await request(`/api/customers/${selected.id}/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: paymentAmount, method: paymentMethod, note: paymentNote }),
      });
      setPaymentAmount("");
      setPaymentNote("");
      setNotice("Payment recorded.");
      await refreshSelected(selected.id);
      const query = new URLSearchParams({ limit: "100", search });
      if (showArchived) query.set("archived", "true");
      const list = await request<{ customers: Customer[] }>(`/api/customers?${query}`);
      setCustomers(list.customers);
    } catch (paymentError) {
      setError(paymentError instanceof Error ? paymentError.message : "Unable to record payment.");
    } finally {
      setSaving(false);
    }
  }

  async function archiveCustomer() {
    if (!selected) return;
    setSaving(true);
    setError("");
    setConfirmArchive(false);
    try {
      await request(`/api/customers/${selected.id}`, { method: "DELETE" });
      setSelected(null);
      setSelectedId("");
      setNotice("Customer archived.");
      const query = new URLSearchParams({ limit: "100", search });
      if (showArchived) query.set("archived", "true");
      const list = await request<{ customers: Customer[] }>(`/api/customers?${query}`);
      setCustomers(list.customers);
    } catch (archiveError) {
      setError(archiveError instanceof Error ? archiveError.message : "Unable to archive customer.");
    } finally {
      setSaving(false);
    }
  }

  async function restoreCustomer(customer: Customer) {
    setSaving(true);
    setError("");
    try {
      await request(`/api/customers/${customer.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ archived: false }),
      });
      setSelected(null);
      setSelectedId("");
      setNotice("Customer restored.");
      const query = new URLSearchParams({ limit: "100", search });
      if (showArchived) query.set("archived", "true");
      const list = await request<{ customers: Customer[] }>(`/api/customers?${query}`);
      setCustomers(list.customers);
    } catch (restoreError) {
      setError(restoreError instanceof Error ? restoreError.message : "Unable to restore customer.");
    } finally {
      setSaving(false);
    }
  }

  async function selectCustomer(customer: Customer) {
    setSelectedId(customer.id);
    setError("");
    try {
      await refreshSelected(customer.id);
      setConfirmArchive(false);
      setPaymentAmount("");
    } catch (selectError) {
      setError(selectError instanceof Error ? selectError.message : "Unable to load customer details.");
    }
  }

  const balance = Number(selected?.balance ?? 0);

  return (
    <div className="customers-page">
      <div className="section-title">
        <div><p className="eyebrow">CUSTOMER ACCOUNTS</p><h1>Customers</h1></div>
        {canManage && <button className="button button-accent" onClick={startCreate}><Plus size={16} />Add customer</button>}
      </div>
      {(error || notice) && <p className={error ? "report-error" : "customer-notice"} role={error ? "alert" : "status"}>{error || notice}</p>}
      <div className="customers-layout">
        <section className="panel customers-list-panel">
          <div className="panel-heading">
            <div><p className="eyebrow">DIRECTORY</p><h2>{showArchived ? "Archived customers" : "Active customers"}</h2></div>
            <button className="text-link" onClick={() => { setLoading(true); setError(""); setShowArchived((value) => !value); }}>{showArchived ? "Show active" : "Show archived"}</button>
          </div>
          <div className="customers-toolbar">
            <label className="search-field"><Search size={16} /><input placeholder="Search name, phone or alias" value={search} onChange={(event) => { setLoading(true); setError(""); setSearch(event.target.value); }} /></label>
          </div>
          <div className="table-scroll">
            <table className="data-table customers-table">
              <thead><tr><th>CUSTOMER</th><th>PHONE</th><th>BALANCE</th><th>STATUS</th></tr></thead>
              <tbody>{customers.map((customer) => {
                const customerBalance = Number(customer.balance);
                return <tr key={customer.id} className={selectedId === customer.id ? "customer-row-selected" : ""}>
                  <td><button className="customer-name-button" onClick={() => void selectCustomer(customer)}>{customer.name}</button></td>
                  <td>{customer.phone || "—"}</td>
                  <td className="amount-cell">{customerBalance > 0 ? `Due ${money(customerBalance)}` : customerBalance < 0 ? `Advance ${money(Math.abs(customerBalance))}` : "Settled"}</td>
                  <td>{customer.archived ? "Archived" : "Active"}</td>
                </tr>;
              })}</tbody>
            </table>
            {loading ? <div className="loading-banner"><span />Loading customers…</div> : customers.length === 0
              ? <div className="empty-state"><Users size={23} /><strong>No customers found</strong><span>{search ? "Try another search." : "Add a customer to start tracking balances."}</span></div>
              : null}
          </div>
        </section>

        <div className="customer-side-column">
          {canManage && <section className="panel customer-form-panel">
            <div className="panel-heading"><div><p className="eyebrow">{editingId ? "EDIT PROFILE" : "NEW ACCOUNT"}</p><h2>{editingId ? "Edit customer" : "Add customer"}</h2></div></div>
            <form className="product-form" onSubmit={saveCustomer}>
              <label>Name<input required maxLength={160} value={name} onChange={(event) => setName(event.target.value)} /></label>
              <label>Phone<input maxLength={40} value={phone} onChange={(event) => setPhone(event.target.value)} /></label>
              <label>Aliases <small>Separate names with commas</small><input value={aliases} onChange={(event) => setAliases(event.target.value)} /></label>
              {!editingId && <label>Opening balance<input type="number" min="0" step="0.01" value={openingBalance} onChange={(event) => setOpeningBalance(event.target.value)} /></label>}
              <div className="modal-actions"><button type="button" className="button button-outline" onClick={startCreate}>Clear</button><button className="button button-accent" type="submit" disabled={saving}>{saving ? "Saving…" : editingId ? "Save customer" : "Add customer"}</button></div>
            </form>
          </section>}

          <section className="panel customer-ledger-panel">
            <div className="panel-heading"><div><p className="eyebrow">ACCOUNT LEDGER</p><h2>{selected?.name ?? "Select a customer"}</h2></div></div>
            {!selected ? <div className="empty-state"><CircleDollarSign size={23} /><strong>Customer details</strong><span>Select a customer to view their balance, ledger and payment options.</span></div> : <>
              <div className="customer-balance-card">
                <span>{balance > 0 ? "Amount due" : balance < 0 ? "Customer advance" : "Current balance"}</span>
                <strong>{money(Math.abs(balance))}</strong>
                {selected.archived && <small>Archived account</small>}
              </div>
              {canManage && !selected.archived && <div className="customer-actions">
                <button className="text-link" onClick={() => startEdit(selected)}>Edit profile</button>
                <button className="text-link" onClick={() => setConfirmArchive(true)}>Archive customer</button>
              </div>}
              {canManage && selected.archived && <button className="button button-outline customer-restore" disabled={saving} onClick={() => void restoreCustomer(selected)}>Restore customer</button>}
              {confirmArchive && <div className="customer-confirm" role="alertdialog" aria-label="Confirm customer archive">
                <strong>Archive {selected.name}?</strong><span>Customers with a non-zero balance cannot be archived.</span>
                <div><button className="button button-outline" onClick={() => setConfirmArchive(false)}>Cancel</button><button className="button button-danger" disabled={saving} onClick={() => void archiveCustomer()}>Confirm archive</button></div>
              </div>}
              {!selected.archived && <form className="product-form customer-payment-form" onSubmit={recordPayment}>
                <p className="eyebrow">RECORD PAYMENT</p>
                <div className="form-grid">
                  <label>Amount<input type="number" min="0.01" step="0.01" required value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} /></label>
                  <label>Method<select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}><option value="CASH">Cash</option><option value="CARD">Card</option><option value="BANK_TRANSFER">Bank transfer</option><option value="OTHER">Other</option></select></label>
                </div>
                <label>Note (optional)<input maxLength={500} value={paymentNote} onChange={(event) => setPaymentNote(event.target.value)} /></label>
                <button className="button button-accent" type="submit" disabled={saving}>{saving ? "Saving…" : "Record payment"} <Check size={15} /></button>
              </form>}
              <div className="customer-ledger-list">
                <h3>Recent activity</h3>
                {selected.ledger.length ? selected.ledger.map((entry) => <div className="customer-ledger-row" key={entry.id}>
                  <span><strong>{entry.type.replace("_", " ")}</strong><small>{new Date(entry.createdAt).toLocaleString()} {entry.order ? `· ${entry.order.orderNumber}` : ""}{entry.payment ? `· ${entry.payment.method.replace("_", " ")}` : ""}</small></span>
                  <b>{Number(entry.amount) < 0 ? "−" : "+"}{money(Math.abs(Number(entry.amount)))}</b>
                </div>) : <p className="customer-ledger-empty">No ledger entries yet.</p>}
              </div>
            </>}
          </section>
        </div>
      </div>
    </div>
  );
}
