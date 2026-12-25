"use client";

import { useEffect, useState } from "react";
import { dateTime, duration, problemText, REFRESH_MS, request, useAddressChoice, useOverview, type Visit } from "./shared";

type Log = { visits: Visit[]; pageCount: number };
type Period = "all" | "today" | "week";

function periodStart(period: Period) {
  if (period === "all") return null;
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  if (period === "week") start.setDate(start.getDate() - 6);
  return start.toISOString();
}

function VisitTable({ who, period }: { who: string; period: Period }) {
  const [page, setPage] = useState(1);
  const [log, setLog] = useState<Log | null>(null);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    let active = true;
    const from = periodStart(period);
    const query = new URLSearchParams({
      page: String(page),
      ...(["all", "staff", "demo"].includes(who) ? { who } : { userId: who }),
      ...(from ? { from } : {}),
    });
    const load = () => request<Log>(`/api/control/visits?${query}`)
      .then((result) => { if (active) { setLog(result); setProblem(""); } })
      .catch((error: unknown) => { if (active) setProblem(problemText(error)); });
    void load();
    const timer = window.setInterval(() => void load(), REFRESH_MS);
    return () => { active = false; window.clearInterval(timer); };
  }, [who, period, page]);

  return <>
    {problem && <p className="report-error" role="alert">{problem}</p>}
    {!log && !problem && <div className="loading-banner"><span />Loading…</div>}
    {log && <div className="table-scroll"><table className="data-table">
      <thead><tr><th>USER</th><th>DEVICE</th><th>FROM</th><th>LAST SEEN</th><th>TIME USED</th><th>COMMANDS</th></tr></thead>
      <tbody>{log.visits.map((visit) => <tr key={visit.id}>
        <td><strong>{visit.name}</strong>{visit.email && <small className="control-sub">{visit.email}</small>}</td>
        <td>{visit.device}</td>
        <td>{dateTime(visit.startedAt)}</td>
        <td>{visit.isLive ? <span className="status-pill"><span />Live now</span> : dateTime(visit.lastSeenAt)}</td>
        <td>{duration(visit.startedAt, visit.lastSeenAt)}</td>
        <td>{visit.commands}</td>
      </tr>)}</tbody>
    </table>
    {!log.visits.length && <div className="empty-state"><strong>No activity here</strong></div>}
    {log.pageCount > 1 && <div className="pagination">
      <button className="button button-outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
      <span>Page {page} of {log.pageCount}</span>
      <button className="button button-outline" disabled={page >= log.pageCount} onClick={() => setPage(page + 1)}>Next</button>
    </div>}</div>}
  </>;
}

/** Super admin log of visits: who, when, how long, on which device and how many commands. */
export default function ActivityPage() {
  const { overview } = useOverview();
  const who = useAddressChoice() || "all";
  const [period, setPeriod] = useState<Period>("all");

  return <div className="control-page">
    <div className="section-title"><div><p className="eyebrow">SUPER ADMIN</p><h1>Activity log</h1></div></div>
    <section className="panel products-table-panel">
      <div className="control-filters">
        <select className="select-small" aria-label="Who" value={who} onChange={(event) => { window.location.hash = event.target.value; }}>
          <option value="all">Everyone</option><option value="staff">All accounts</option><option value="demo">All demo users</option>
          {overview && <>
            <optgroup label="One account">{overview.accounts.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}</optgroup>
            <optgroup label="One demo user">{overview.demos.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}</optgroup>
          </>}
        </select>
        <select className="select-small" aria-label="When" value={period} onChange={(event) => setPeriod(event.target.value as Period)}>
          <option value="all">Any time</option><option value="today">Today</option><option value="week">Last 7 days</option>
        </select>
      </div>
      <VisitTable key={`${who} ${period}`} who={who} period={period} />
    </section>
  </div>;
}
