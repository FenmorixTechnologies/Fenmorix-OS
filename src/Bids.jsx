// Clients & Bids (module "bids"): any business's clients, its price list, and bids / quotes with won / lost tracking.
// Server: server/bids.js. Math: src/bidsShared.js (the server recomputes every save; the screen shows the same numbers live).
import React, { useEffect, useMemo, useState } from "react";
import { ClipboardList, LayoutGrid, Plus, Users, ListChecks, Settings, Printer, Copy, Send, Trash2, ArrowUp, ArrowDown, Award, X, Check, FileText, Building2, Phone, Mail, StickyNote } from "lucide-react";
import AppShell from "./AppShell.jsx";
import { cardStyle, inputStyle, btn } from "./App.jsx";
import { STATUSES, STATUS_LABEL, OPEN, totals, unitPrice, money, cleanLine } from "./bidsShared.js";

const INK = "#13233F", SOFT = "#4B5565", LINE = "#DDE2EA", BRICK = "#C8102E", SAGE = "#2E7D4F", AMBER = "#9A6200", BLUE = "#1D5FA8";
const STATUS_COLOR = { draft: SOFT, sent: BLUE, won: SAGE, lost: BRICK, no_bid: SOFT, declined: SOFT };
const lbl = { fontSize: 12, fontWeight: 700, color: SOFT, display: "block", marginBottom: 3 };
const inp = () => ({ ...inputStyle, margin: 0, width: "100%", boxSizing: "border-box" });
async function api(path, body) {
  const r = await fetch(`/api/bids${path}`, body === undefined ? { credentials: "same-origin" }
    : { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-SGFD": "1" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "That didn't work.");
  return j;
}
const pad = n => String(n).padStart(2, "0");
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fmtDay = d => d ? new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
const fmtDue = d => d ? new Date(d).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
const dueText = d => { if (!d) return ""; const h = (new Date(d) - Date.now()) / 36e5; return h < 0 ? "past due" : h < 24 ? "due today" : h < 48 ? "due tomorrow" : `due in ${Math.round(h / 24)} days`; };
const Field = ({ label, children, style }) => <label style={{ display: "block", ...style }}><span style={lbl}>{label}</span>{children}</label>;
const Card = ({ title, children, right, label }) => <section aria-label={label || title} style={{ ...cardStyle, padding: 16, marginBottom: 14 }}>
  {title && <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, gap: 8 }}><h2 style={{ margin: 0, fontSize: 16, color: INK }}>{title}</h2>{right}</div>}{children}</section>;
const Pill = ({ status, expired }) => <span style={{ fontSize: 11.5, fontWeight: 800, color: expired ? AMBER : STATUS_COLOR[status], border: `1px solid ${expired ? AMBER : STATUS_COLOR[status]}`, borderRadius: 20, padding: "1px 8px", whiteSpace: "nowrap" }}>
  {expired ? "Sent · past its good-until date" : STATUS_LABEL[status]}</span>;
const Stat = ({ label, value, sub }) => <div style={{ border: `1px solid ${LINE}`, borderRadius: 10, padding: "10px 12px", background: "#fff" }}>
  <div style={{ fontSize: 11.5, fontWeight: 800, color: SOFT, textTransform: "uppercase", letterSpacing: ".04em" }}>{label}</div>
  <div style={{ fontSize: 24, fontWeight: 800, color: INK }}>{value}</div>{sub && <div style={{ fontSize: 12, color: SOFT }}>{sub}</div>}</div>;

function BidRow({ b, onOpen, showClient = true }) {
  return <button type="button" onClick={() => onOpen(b.id)} aria-label={`${b.number} ${b.title}`} style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 6, width: "100%", textAlign: "left",
    background: "#fff", border: `1px solid ${LINE}`, borderRadius: 10, padding: "10px 12px", cursor: "pointer", marginBottom: 6 }}>
    <div style={{ minWidth: 0 }}><div style={{ fontWeight: 800, color: INK }}>{b.title}</div>
      <div style={{ fontSize: 12.5, color: SOFT }}>{b.number}{showClient && b.clientName ? ` · ${b.clientName}` : ""}{b.project ? ` · ${b.project}` : ""}{b.ownerName ? ` · ${b.ownerName}` : ""}</div>
      {OPEN.has(b.status) && b.dueAt && <div style={{ fontSize: 12.5, color: new Date(b.dueAt) < Date.now() ? BRICK : AMBER, fontWeight: 700 }}>Due {fmtDue(b.dueAt)} ({dueText(b.dueAt)})</div>}
      {b.status === "lost" && (b.lostTo || b.lostReason) && <div style={{ fontSize: 12.5, color: SOFT }}>Lost{b.lostTo ? ` to ${b.lostTo}` : ""}{b.lostReason ? `: ${b.lostReason}` : ""}</div>}</div>
    <div style={{ textAlign: "right" }}><div style={{ fontWeight: 800, color: INK }}>{money(b.total)}</div><Pill status={b.status} expired={b.expired} /></div></button>;
}

function Overview({ d, onOpen, go }) {
  const s = d.stats;
  const open = d.bids.filter(b => OPEN.has(b.status)).sort((a, b) => (a.dueAt || "9") < (b.dueAt || "9") ? -1 : 1);
  const recent = d.bids.filter(b => !OPEN.has(b.status)).slice(0, 6);
  return <>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 10, marginBottom: 14 }}>
      <Stat label="Open bids" value={s.open} sub={money(s.openValue)} />
      <Stat label="Waiting on the client" value={s.sent} sub={money(s.sentValue)} />
      <Stat label={`Won in ${new Date().getFullYear()}`} value={s.wonYear} sub={money(s.wonValue)} />
      <Stat label="Win rate" value={s.winRate == null ? "—" : `${s.winRate}%`} sub={`${s.wonYear} won · ${s.lostYear} lost this year`} />
    </div>
    <Card title="Open bids, soonest due first" right={d.canEdit && <button type="button" style={btn("primary")} onClick={() => go("new")}><Plus size={14} /> New bid</button>}>
      {!open.length && <div style={{ color: SOFT }}>No open bids. Start one with New bid.</div>}
      {open.map(b => <BidRow key={b.id} b={b} onOpen={onOpen} />)}
    </Card>
    {!!recent.length && <Card title="Recently decided">{recent.map(b => <BidRow key={b.id} b={b} onOpen={onOpen} />)}</Card>}
  </>;
}

function BidList({ d, onOpen, status }) {
  const [q, setQ] = useState("");
  const list = d.bids.filter(b => (!status || status === "all" || (status === "open" ? OPEN.has(b.status) : b.status === status))
    && (!q || `${b.number} ${b.title} ${b.clientName} ${b.project}`.toLowerCase().includes(q.toLowerCase())));
  return <Card title={status === "open" ? "Open bids" : status && status !== "all" ? STATUS_LABEL[status] : "All bids"}
    right={<input aria-label="Search bids" placeholder="Search number, job, client…" value={q} onChange={e => setQ(e.target.value)} style={{ ...inp(), width: 240 }} />}>
    <div style={{ fontSize: 12.5, color: SOFT, marginBottom: 8 }}>{list.length} bid{list.length === 1 ? "" : "s"} · {money(list.reduce((s, b) => s + b.total, 0))}</div>
    {list.map(b => <BidRow key={b.id} b={b} onOpen={onOpen} />)}
  </Card>;
}

// ---- Bid editor -------------------------------------------------------------------------------------------------------------
function blankBid(d) {
  const v = new Date(Date.now() + (d.settings.validDays || 30) * 864e5);
  return { id: null, clientId: "", title: "", project: "", dueAt: "", validUntil: `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`,
    lines: [], taxRate: d.settings.taxRate || 0, discount: 0, notes: "", internalNotes: "", terms: d.settings.terms || "", ownerId: d.me, status: "draft" };
}
function ItemPicker({ items, onPick }) {
  const [q, setQ] = useState("");
  const found = q ? items.filter(i => `${i.name} ${i.category} ${i.description}`.toLowerCase().includes(q.toLowerCase())).slice(0, 8) : [];
  return <div style={{ position: "relative", flex: "1 1 260px" }}>
    <input aria-label="Add from the price list" placeholder="Add from the price list…" value={q} onChange={e => setQ(e.target.value)} style={inp()} />
    {!!found.length && <div role="listbox" aria-label="Price list matches" style={{ position: "absolute", zIndex: 5, top: "100%", left: 0, right: 0, background: "#fff", border: `1px solid ${LINE}`, borderRadius: 8, boxShadow: "0 8px 24px rgba(0,0,0,.12)" }}>
      {found.map(i => <button key={i.id} type="button" role="option" aria-selected="false" onClick={() => { onPick(i); setQ(""); }} style={{ display: "flex", justifyContent: "space-between", gap: 8, width: "100%", textAlign: "left", background: "none", border: "none", borderBottom: `1px solid ${LINE}`, padding: "8px 10px", cursor: "pointer" }}>
        <span><b>{i.name}</b>{i.category ? <span style={{ color: SOFT }}> · {i.category}</span> : null}</span><span style={{ color: SOFT }}>{money(i.price)} / {i.unit}</span></button>)}</div>}
  </div>;
}
function LineEditor({ l, i, n, set, move, remove, units, locked }) {
  const c = { ...inp(), padding: "6px 8px", fontSize: 13 };
  if (l.kind !== "item") return <div style={{ display: "flex", gap: 6, alignItems: "center", margin: "6px 0" }}>
    <input aria-label={l.kind === "section" ? `Section heading ${i + 1}` : `Note line ${i + 1}`} disabled={locked} value={l.description} onChange={e => set({ description: e.target.value })}
      placeholder={l.kind === "section" ? "Section heading (e.g. Phase 1, Materials, Labor)" : "A note printed in the list"} style={{ ...c, fontWeight: l.kind === "section" ? 800 : 400, fontStyle: l.kind === "text" ? "italic" : "normal" }} />
    {!locked && <Ctl i={i} n={n} move={move} remove={remove} />}</div>;
  const p = unitPrice(l), ext = (Number(l.qty) || 0) * p;
  return <div style={{ border: `1px solid ${LINE}`, borderRadius: 8, padding: 8, margin: "6px 0", background: l.optional ? "#FFFBEF" : "#fff" }}>
    <div style={{ display: "flex", gap: 6 }}><textarea aria-label={`Line ${i + 1} description`} disabled={locked} rows={1} value={l.description} onChange={e => set({ description: e.target.value })} placeholder="Description" style={{ ...c, resize: "vertical", flex: 1 }} />
      {!locked && <Ctl i={i} n={n} move={move} remove={remove} />}</div>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(92px, 1fr))", gap: 6, marginTop: 6, alignItems: "end" }}>
      <Field label="Qty"><input aria-label={`Line ${i + 1} quantity`} disabled={locked} type="number" step="any" min="0" value={l.qty} onChange={e => set({ qty: e.target.value })} style={c} /></Field>
      <Field label="Unit"><input aria-label={`Line ${i + 1} unit`} disabled={locked} list="bid-units" value={l.unit} onChange={e => set({ unit: e.target.value })} style={c} /></Field>
      <Field label="Our cost each"><input aria-label={`Line ${i + 1} cost`} disabled={locked} type="number" step="0.01" min="0" value={l.cost} onChange={e => set({ cost: e.target.value })} style={c} /></Field>
      <Field label="Markup %"><input aria-label={`Line ${i + 1} markup`} disabled={locked} type="number" step="0.1" value={l.markup} placeholder="—" onChange={e => set({ markup: e.target.value, price: "" })} style={c} /></Field>
      <Field label="Price each"><input aria-label={`Line ${i + 1} price`} disabled={locked} type="number" step="0.01" min="0" value={l.price === "" ? "" : l.price} placeholder={p ? p.toFixed(2) : "0.00"} onChange={e => set({ price: e.target.value })} style={c} /></Field>
      <div style={{ textAlign: "right", fontWeight: 800, color: INK, paddingBottom: 6 }}>{money(ext)}</div>
    </div>
    <div style={{ display: "flex", gap: 14, marginTop: 6, fontSize: 12.5, color: SOFT }}>
      <label><input type="checkbox" disabled={locked} checked={l.taxable !== false} onChange={e => set({ taxable: e.target.checked })} /> Taxable</label>
      <label><input type="checkbox" disabled={locked} checked={!!l.optional} onChange={e => set({ optional: e.target.checked })} /> Option (not in the total)</label></div>
  </div>;
}
const Ctl = ({ i, n, move, remove }) => <span style={{ display: "inline-flex", gap: 2 }}>
  <button type="button" aria-label={`Move line ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)} style={{ ...btn("ghost"), padding: "4px 6px" }}><ArrowUp size={13} /></button>
  <button type="button" aria-label={`Move line ${i + 1} down`} disabled={i === n - 1} onClick={() => move(i, 1)} style={{ ...btn("ghost"), padding: "4px 6px" }}><ArrowDown size={13} /></button>
  <button type="button" aria-label={`Remove line ${i + 1}`} onClick={() => remove(i)} style={{ ...btn("ghost"), padding: "4px 6px", color: BRICK }}><Trash2 size={13} /></button></span>;

function BidEditor({ d, id, items, toast, onSaved, onOpenClient, reload }) {
  const [b, setB] = useState(null), [activity, setActivity] = useState([]), [busy, setBusy] = useState(false), [dirty, setDirty] = useState(false), [ask, setAsk] = useState(null);
  const load = () => id ? api(`/${id}`).then(j => { setB(j.bid); setActivity(j.activity); setDirty(false); }, e => toast(e.message)) : (setB(blankBid(d)), setDirty(false));
  useEffect(() => { load(); }, [id]);
  if (!b) return <Card>Loading…</Card>;
  const locked = !d.canEdit || !OPEN.has(b.status);
  const up = patch => { setB(x => ({ ...x, ...patch })); setDirty(true); };
  const setLine = (i, patch) => up({ lines: b.lines.map((l, k) => k === i ? { ...l, ...patch } : l) });
  const move = (i, dir) => { const L = [...b.lines]; [L[i], L[i + dir]] = [L[i + dir], L[i]]; up({ lines: L }); };
  const add = l => up({ lines: [...b.lines, l] });
  const t = totals(b.lines.map(cleanLine), b.taxRate, b.discount);
  const save = async (then) => {
    setBusy(true);
    try { const j = await api("", { ...b, lines: b.lines }); setB(j.bid); setDirty(false); if (!b.id) onSaved(j.bid.id); else reload(); if (then) await then(j.bid); else toast("Saved."); }
    catch (e) { toast(e.message); }
    setBusy(false);
  };
  const setStatus = async (status, extra = {}) => {
    const go = async bid => { try { const j = await api(`/${bid.id}/status`, { status, ...extra }); setB(j.bid); setAsk(null); reload(); toast(`Marked ${STATUS_LABEL[status].toLowerCase()}.`); } catch (e) { toast(e.message); } };
    if (dirty && OPEN.has(b.status)) await save(go); else await go(b);
  };
  const copy = async () => { try { const j = await api(`/${b.id}/copy`, {}); toast(`Copied to ${j.bid.number}.`); onSaved(j.bid.id); } catch (e) { toast(e.message); } };
  const remove = async () => { if (!window.confirm(`Delete draft ${b.number}?`)) return; try { await api(`/${b.id}/remove`, {}); toast("Deleted."); onSaved(null); } catch (e) { toast(e.message); } };
  const client = d.clients.find(c => c.id === b.clientId);
  return <>
    <Card label="Bid" title={b.id ? `${b.number}${b.revision ? ` · revision ${b.revision}` : ""}` : "New bid"} right={b.id && <Pill status={b.status} expired={b.expired} />}>
      {b.status === "lost" && <div style={{ color: BRICK, marginBottom: 8 }}>Lost{b.lostTo ? ` to ${b.lostTo}` : ""}{b.lostReason ? ` — ${b.lostReason}` : ""}</div>}
      {locked && d.canEdit && <div style={{ fontSize: 13, color: SOFT, marginBottom: 8 }}>This bid is decided and locked. Use Copy to make a new version.</div>}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
        <Field label="Client"><select aria-label="Client" disabled={locked} value={b.clientId || ""} onChange={e => up({ clientId: e.target.value })} style={inp()}>
          <option value="">Pick a client…</option>{d.clients.filter(c => c.active || c.id === b.clientId).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Job / what it's for"><input aria-label="Bid title" disabled={locked} value={b.title} onChange={e => up({ title: e.target.value })} placeholder="e.g. Warehouse lighting retrofit" style={inp()} /></Field>
        <Field label="Project, site or solicitation #"><input aria-label="Project" disabled={locked} value={b.project} onChange={e => up({ project: e.target.value })} style={inp()} /></Field>
        <Field label="Bid due"><input aria-label="Bid due" disabled={locked} type="datetime-local" value={b.dueAt || ""} onChange={e => up({ dueAt: e.target.value })} style={inp()} /></Field>
        <Field label="Good until"><input aria-label="Good until" disabled={locked} type="date" value={b.validUntil || ""} onChange={e => up({ validUntil: e.target.value })} style={inp()} /></Field>
        <Field label="Estimator"><select aria-label="Estimator" disabled={locked} value={b.ownerId || ""} onChange={e => up({ ownerId: e.target.value })} style={inp()}>
          {d.owners.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
      </div>
      {client && <button type="button" style={{ ...btn("ghost"), marginTop: 8, padding: "4px 8px" }} onClick={() => onOpenClient(client.id)}><Building2 size={13} /> {client.name}</button>}
    </Card>
    <Card title="Lines">
      <datalist id="bid-units">{(d.settings.units || []).map(u => <option key={u} value={u} />)}</datalist>
      {!b.lines.length && <div style={{ color: SOFT }}>No lines yet. Add items from your price list or type your own.</div>}
      {b.lines.map((l, i) => <LineEditor key={i} l={l} i={i} n={b.lines.length} locked={locked} units={d.settings.units} set={p => setLine(i, p)} move={move} remove={k => up({ lines: b.lines.filter((_, x) => x !== k) })} />)}
      {!locked && <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10, alignItems: "center" }}>
        <ItemPicker items={items} onPick={i => add({ kind: "item", itemId: i.id, description: i.description ? `${i.name} — ${i.description}` : i.name, qty: 1, unit: i.unit, cost: i.cost, markup: "", price: i.price, taxable: i.taxable, optional: false })} />
        <button type="button" style={btn("outline")} onClick={() => add({ kind: "item", description: "", qty: 1, unit: "each", cost: "", markup: d.settings.markup ?? "", price: "", taxable: true, optional: false })}><Plus size={13} /> Line</button>
        <button type="button" style={btn("ghost")} onClick={() => add({ kind: "section", description: "" })}>+ Section heading</button>
        <button type="button" style={btn("ghost")} onClick={() => add({ kind: "text", description: "" })}>+ Note line</button></div>}
    </Card>
    <Card title="Totals" label="Totals">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10, alignItems: "end" }}>
        <Field label="Sales tax %"><input aria-label="Sales tax rate" disabled={locked} type="number" step="0.001" min="0" value={b.taxRate} onChange={e => up({ taxRate: e.target.value })} style={inp()} /></Field>
        <Field label="Discount ($)"><input aria-label="Discount" disabled={locked} type="number" step="0.01" min="0" value={b.discount} onChange={e => up({ discount: e.target.value })} style={inp()} /></Field>
      </div>
      <table style={{ marginTop: 12, marginLeft: "auto", fontSize: 14, borderCollapse: "collapse" }}><tbody>
        {[["Subtotal", t.subtotal], ...(t.discount ? [["Discount", -t.discount]] : []), ...(t.tax ? [[`Tax (${b.taxRate}%)`, t.tax]] : [])].map(([k, v]) => <tr key={k}><td style={{ padding: "3px 14px", color: SOFT }}>{k}</td><td style={{ textAlign: "right" }}>{money(v)}</td></tr>)}
        <tr><td style={{ padding: "6px 14px", fontWeight: 800, borderTop: `2px solid ${INK}` }}>Total</td><td aria-label="Bid total" style={{ textAlign: "right", fontWeight: 800, fontSize: 18, borderTop: `2px solid ${INK}` }}>{money(t.total)}</td></tr>
        {!!t.optional && <tr><td style={{ padding: "3px 14px", color: SOFT }}>Options (not in total)</td><td style={{ textAlign: "right" }}>{money(t.optional)}</td></tr>}
      </tbody></table>
      <div aria-label="Margin" style={{ marginTop: 10, padding: "8px 12px", background: "#F3F5F8", borderRadius: 8, fontSize: 13, color: INK }}>
        Only you see this: our cost {money(t.cost)} · profit {money(t.profit)} · margin <b style={{ color: t.margin < 10 ? BRICK : t.margin < 20 ? AMBER : SAGE }}>{t.margin}%</b></div>
    </Card>
    <Card title="Notes and terms">
      <Field label="Notes printed on the bid"><textarea aria-label="Notes printed on the bid" disabled={locked} rows={3} value={b.notes} onChange={e => up({ notes: e.target.value })} style={inp()} /></Field>
      <Field label="Terms" style={{ marginTop: 8 }}><textarea aria-label="Terms" disabled={locked} rows={3} value={b.terms} onChange={e => up({ terms: e.target.value })} style={inp()} /></Field>
      <Field label="Internal notes (never printed)" style={{ marginTop: 8 }}><textarea aria-label="Internal notes" disabled={locked} rows={2} value={b.internalNotes} onChange={e => up({ internalNotes: e.target.value })} style={inp()} /></Field>
    </Card>
    {ask && <Card title={ask === "lost" ? "Mark lost" : ask === "no_bid" ? "We're not bidding" : "We declined"} label="Decision">
      <LostForm kind={ask} onCancel={() => setAsk(null)} onSave={x => setStatus(ask, x)} /></Card>}
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 20 }}>
      {!locked && <button type="button" style={btn("primary")} disabled={busy} onClick={() => save()}><Check size={14} /> {b.id ? "Save" : "Save draft"}</button>}
      {b.id && d.canEdit && b.status === "draft" && <button type="button" style={btn("outline")} disabled={busy} onClick={() => setStatus("sent")}><Send size={14} /> Mark sent</button>}
      {b.id && d.canEdit && OPEN.has(b.status) && <>
        <button type="button" style={{ ...btn("outline"), color: SAGE, borderColor: SAGE }} onClick={() => setStatus("won")}><Award size={14} /> Won</button>
        <button type="button" style={{ ...btn("outline"), color: BRICK, borderColor: BRICK }} onClick={() => setAsk("lost")}><X size={14} /> Lost</button>
        <button type="button" style={btn("ghost")} onClick={() => setAsk("no_bid")}>No bid</button></>}
      {b.id && <a href={`/api/bids/${b.id}/print`} target="_blank" rel="noopener" style={{ ...btn("outline"), textDecoration: "none" }}><Printer size={14} /> Print / PDF</a>}
      {b.id && d.canEdit && <button type="button" style={btn("ghost")} onClick={copy}><Copy size={14} /> Copy</button>}
      {b.id && b.status === "draft" && d.canEdit && <button type="button" style={{ ...btn("ghost"), color: BRICK }} onClick={remove}><Trash2 size={14} /> Delete draft</button>}
      {b.id && !OPEN.has(b.status) && d.canManage && <button type="button" style={btn("ghost")} onClick={() => setStatus("draft")}>Reopen as draft</button>}
    </div>
    {b.id && !!activity.length && <Card title="Work log for this bid">{activity.map(a => <div key={a.id} style={{ fontSize: 13, padding: "4px 0", borderBottom: `1px solid ${LINE}` }}><b>{fmtDay(a.day)}</b> · {a.kind} · {a.note}{a.hours ? ` (${a.hours} h)` : ""} <span style={{ color: SOFT }}>— {a.by}</span></div>)}</Card>}
  </>;
}
function LostForm({ kind, onSave, onCancel }) {
  const [to, setTo] = useState(""), [why, setWhy] = useState("");
  return <div style={{ display: "grid", gap: 8 }}>
    {kind === "lost" && <Field label="Who won it (if you know)"><input aria-label="Who won it" value={to} onChange={e => setTo(e.target.value)} style={inp()} /></Field>}
    <Field label={kind === "lost" ? "Why we lost (price, timing, scope…)" : "Why"}><input aria-label="Reason" value={why} onChange={e => setWhy(e.target.value)} style={inp()} /></Field>
    <div style={{ display: "flex", gap: 6 }}><button type="button" style={btn("primary")} onClick={() => onSave({ lostTo: to, lostReason: why })}>Save</button><button type="button" style={btn("ghost")} onClick={onCancel}>Cancel</button></div></div>;
}

// ---- Clients --------------------------------------------------------------------------------------------------------------
function ClientEditor({ c, onDone, onCancel, toast }) {
  const [f, setF] = useState(c || { name: "", kind: "business", contacts: [{ name: "", title: "", email: "", phone: "" }], email: "", phone: "", address: "", city: "", state: "", zip: "", notes: "", active: true });
  const set = p => setF(x => ({ ...x, ...p }));
  const save = async () => { try { const j = await api("/clients", f); onDone(j.client); } catch (e) { toast(e.message); } };
  const I = (k, label, span) => <Field label={label} style={span ? { gridColumn: "1 / -1" } : undefined}><input aria-label={label} value={f[k] || ""} onChange={e => set({ [k]: e.target.value })} style={inp()} /></Field>;
  return <Card title={c ? `Change ${c.name}` : "New client"}>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>
      {I("name", "Client name")}
      <Field label="Type"><select aria-label="Client type" value={f.kind} onChange={e => set({ kind: e.target.value })} style={inp()}><option value="business">Business</option><option value="government">Government / public agency</option><option value="person">Homeowner / person</option><option value="other">Other</option></select></Field>
      {I("phone", "Main phone")}{I("email", "Main email")}{I("address", "Street address", true)}{I("city", "City")}{I("state", "State")}{I("zip", "ZIP")}
    </div>
    <div style={{ marginTop: 10, fontWeight: 800, color: INK, fontSize: 13 }}>Contacts</div>
    {f.contacts.map((p, i) => <div key={i} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr)) auto", gap: 6, marginTop: 6 }}>
      {["name", "title", "email", "phone"].map(k => <input key={k} aria-label={`Contact ${i + 1} ${k}`} placeholder={{ name: "Name", title: "Title", email: "Email", phone: "Phone" }[k]} value={p[k] || ""} onChange={e => set({ contacts: f.contacts.map((x, j) => j === i ? { ...x, [k]: e.target.value } : x) })} style={inp()} />)}
      <button type="button" aria-label={`Remove contact ${i + 1}`} style={{ ...btn("ghost"), color: BRICK }} onClick={() => set({ contacts: f.contacts.filter((_, j) => j !== i) })}><Trash2 size={13} /></button></div>)}
    <button type="button" style={{ ...btn("ghost"), marginTop: 6 }} onClick={() => set({ contacts: [...f.contacts, { name: "", title: "", email: "", phone: "" }] })}><Plus size={13} /> Contact</button>
    <Field label="Notes" style={{ marginTop: 8 }}><textarea aria-label="Client notes" rows={2} value={f.notes} onChange={e => set({ notes: e.target.value })} style={inp()} /></Field>
    {c && <label style={{ display: "block", marginTop: 8, fontSize: 13 }}><input type="checkbox" checked={f.active} onChange={e => set({ active: e.target.checked })} /> Active client</label>}
    <div style={{ display: "flex", gap: 6, marginTop: 10 }}><button type="button" style={btn("primary")} onClick={save}>Save client</button><button type="button" style={btn("ghost")} onClick={onCancel}>Cancel</button></div>
  </Card>;
}
function ClientView({ d, id, onOpen, toast, reload }) {
  const [c, setC] = useState(null), [edit, setEdit] = useState(false), [log, setLog] = useState({ day: today(), kind: "Call", note: "", hours: "", bidId: "" });
  const load = () => api(`/clients/${id}`).then(setC, e => toast(e.message));
  useEffect(() => { load(); }, [id]);
  if (!c) return <Card>Loading…</Card>;
  if (edit) return <ClientEditor c={c.client} toast={toast} onCancel={() => setEdit(false)} onDone={() => { setEdit(false); load(); reload(); toast("Saved."); }} />;
  const k = c.client;
  const addLog = async () => { try { await api("/activity", { ...log, clientId: id }); setLog({ ...log, note: "", hours: "" }); load(); toast("Logged."); } catch (e) { toast(e.message); } };
  return <>
    <Card title={k.name} right={d.canEdit && <button type="button" style={btn("outline")} onClick={() => setEdit(true)}>Change</button>} label="Client">
      <div style={{ fontSize: 13.5, color: INK, display: "grid", gap: 4 }}>
        <div style={{ color: SOFT }}>{{ business: "Business", government: "Government / public agency", person: "Homeowner / person", other: "Other" }[k.kind]}{k.active ? "" : " · inactive"}</div>
        {(k.address || k.city) && <div>{[k.address, [k.city, k.state].filter(Boolean).join(", "), k.zip].filter(Boolean).join(" ")}</div>}
        {k.phone && <div><Phone size={12} /> <a href={`tel:${k.phone}`}>{k.phone}</a></div>}{k.email && <div><Mail size={12} /> <a href={`mailto:${k.email}`}>{k.email}</a></div>}
        {k.contacts.map((p, i) => <div key={i} style={{ borderTop: `1px solid ${LINE}`, paddingTop: 4 }}><b>{p.name}</b>{p.title ? `, ${p.title}` : ""}{p.phone ? ` · ${p.phone}` : ""}{p.email ? ` · ${p.email}` : ""}</div>)}
        {k.notes && <div style={{ whiteSpace: "pre-wrap", color: SOFT }}>{k.notes}</div>}
      </div>
      <div style={{ fontSize: 13, color: SOFT, marginTop: 8 }}>{c.stats.wonYear} won · {c.stats.lostYear} lost this year{c.stats.winRate != null ? ` · ${c.stats.winRate}% win rate` : ""} · {money(c.stats.wonValue)} won</div>
    </Card>
    <Card title="Bids">{!c.bids.length && <div style={{ color: SOFT }}>No bids for this client yet.</div>}{c.bids.map(b => <BidRow key={b.id} b={b} onOpen={onOpen} showClient={false} />)}</Card>
    <Card title="Work log">
      {d.canEdit && <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 6, marginBottom: 10 }}>
        <input aria-label="Log date" type="date" value={log.day} onChange={e => setLog({ ...log, day: e.target.value })} style={inp()} />
        <select aria-label="Log kind" value={log.kind} onChange={e => setLog({ ...log, kind: e.target.value })} style={inp()}>{d.activityKinds.map(x => <option key={x}>{x}</option>)}</select>
        <select aria-label="Log bid" value={log.bidId} onChange={e => setLog({ ...log, bidId: e.target.value })} style={inp()}><option value="">(no bid)</option>{c.bids.map(b => <option key={b.id} value={b.id}>{b.number}</option>)}</select>
        <input aria-label="Log hours" type="number" step="0.25" min="0" placeholder="Hours" value={log.hours} onChange={e => setLog({ ...log, hours: e.target.value })} style={inp()} />
        <input aria-label="What happened" placeholder="What happened" value={log.note} onChange={e => setLog({ ...log, note: e.target.value })} style={{ ...inp(), gridColumn: "1 / -1" }} />
        <button type="button" style={btn("primary")} onClick={addLog}><StickyNote size={13} /> Log it</button></div>}
      {!c.activity.length && <div style={{ color: SOFT }}>Nothing logged yet.</div>}
      {c.activity.map(a => <div key={a.id} style={{ fontSize: 13, padding: "5px 0", borderBottom: `1px solid ${LINE}` }}><b>{fmtDay(a.day)}</b> · {a.kind}{a.bidNumber ? ` · ${a.bidNumber}` : ""} · {a.note}{a.hours ? ` (${a.hours} h)` : ""} <span style={{ color: SOFT }}>— {a.by}</span></div>)}
    </Card>
  </>;
}
function ClientList({ d, onClient, canEdit, toast, reload }) {
  const [q, setQ] = useState(""), [adding, setAdding] = useState(false);
  if (adding) return <ClientEditor toast={toast} onCancel={() => setAdding(false)} onDone={c => { setAdding(false); reload(); onClient(c.id); }} />;
  const by = id => d.bids.filter(b => b.clientId === id);
  const list = d.clients.filter(c => !q || c.name.toLowerCase().includes(q.toLowerCase()));
  return <Card title="Clients" right={<span style={{ display: "flex", gap: 6 }}><input aria-label="Search clients" placeholder="Search clients…" value={q} onChange={e => setQ(e.target.value)} style={{ ...inp(), width: 200 }} />
    {canEdit && <button type="button" style={btn("primary")} onClick={() => setAdding(true)}><Plus size={14} /> New client</button>}</span>}>
    {!list.length && <div style={{ color: SOFT }}>No clients yet.</div>}
    {list.map(c => { const bs = by(c.id), open = bs.filter(b => OPEN.has(b.status)); return <button key={c.id} type="button" onClick={() => onClient(c.id)} aria-label={c.name}
      style={{ display: "flex", justifyContent: "space-between", width: "100%", textAlign: "left", background: "#fff", border: `1px solid ${LINE}`, borderRadius: 10, padding: "10px 12px", marginBottom: 6, cursor: "pointer", opacity: c.active ? 1 : 0.6 }}>
      <span><b style={{ color: INK }}>{c.name}</b><span style={{ color: SOFT, fontSize: 12.5 }}> · {bs.length} bid{bs.length === 1 ? "" : "s"}{open.length ? ` · ${open.length} open` : ""}</span></span>
      <span style={{ color: SOFT, fontSize: 12.5 }}>{money(bs.filter(b => b.status === "won").reduce((s, b) => s + b.total, 0))} won</span></button>; })}
  </Card>;
}

// ---- Price list and settings ----------------------------------------------------------------------------------------------
function PriceList({ items, canManage, toast, reload, settings }) {
  const [edit, setEdit] = useState(null), [q, setQ] = useState("");
  const save = async () => { try { await api("/items", edit); setEdit(null); reload(); toast("Saved."); } catch (e) { toast(e.message); } };
  const list = items.filter(i => !q || `${i.name} ${i.category}`.toLowerCase().includes(q.toLowerCase()));
  const cats = [...new Set(list.map(i => i.category || "Other"))].sort();
  return <>
    {edit && <Card title={edit.id ? `Change ${edit.name}` : "New price list item"}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 }}>
        <Field label="Name"><input aria-label="Item name" value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} style={inp()} /></Field>
        <Field label="Category"><input aria-label="Item category" value={edit.category} onChange={e => setEdit({ ...edit, category: e.target.value })} style={inp()} /></Field>
        <Field label="Unit"><input aria-label="Item unit" list="bid-units-pl" value={edit.unit} onChange={e => setEdit({ ...edit, unit: e.target.value })} style={inp()} /></Field>
        <Field label="Our cost"><input aria-label="Item cost" type="number" step="0.01" min="0" value={edit.cost} onChange={e => setEdit({ ...edit, cost: e.target.value })} style={inp()} /></Field>
        <Field label="Price"><input aria-label="Item price" type="number" step="0.01" min="0" value={edit.price} onChange={e => setEdit({ ...edit, price: e.target.value })} style={inp()} /></Field>
      </div>
      <datalist id="bid-units-pl">{(settings.units || []).map(u => <option key={u} value={u} />)}</datalist>
      <Field label="Description" style={{ marginTop: 8 }}><input aria-label="Item description" value={edit.description} onChange={e => setEdit({ ...edit, description: e.target.value })} style={inp()} /></Field>
      <div style={{ display: "flex", gap: 14, marginTop: 8, fontSize: 13 }}><label><input type="checkbox" checked={edit.taxable} onChange={e => setEdit({ ...edit, taxable: e.target.checked })} /> Taxable</label>
        <label><input type="checkbox" checked={edit.active} onChange={e => setEdit({ ...edit, active: e.target.checked })} /> In use</label></div>
      <div style={{ display: "flex", gap: 6, marginTop: 10 }}><button type="button" style={btn("primary")} onClick={save}>Save item</button><button type="button" style={btn("ghost")} onClick={() => setEdit(null)}>Cancel</button></div>
    </Card>}
    <Card title="Price list" right={<span style={{ display: "flex", gap: 6 }}><input aria-label="Search the price list" placeholder="Search…" value={q} onChange={e => setQ(e.target.value)} style={{ ...inp(), width: 180 }} />
      {canManage && <button type="button" style={btn("primary")} onClick={() => setEdit({ name: "", category: "", unit: "each", cost: "", price: "", description: "", taxable: true, active: true })}><Plus size={14} /> Item</button>}</span>}>
      {!list.length && <div style={{ color: SOFT }}>Nothing on the price list yet.{canManage ? " Add the products and services you bid most often." : ""}</div>}
      {cats.map(cat => <div key={cat}><div style={{ fontSize: 12, fontWeight: 800, color: SOFT, textTransform: "uppercase", margin: "10px 0 4px" }}>{cat}</div>
        {list.filter(i => (i.category || "Other") === cat).map(i => <div key={i.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "7px 0", borderBottom: `1px solid ${LINE}`, opacity: i.active ? 1 : 0.55 }}>
          <span><b>{i.name}</b>{i.description ? <span style={{ color: SOFT }}> · {i.description}</span> : null}</span>
          <span style={{ whiteSpace: "nowrap" }}>{money(i.price)} / {i.unit} <span style={{ color: SOFT, fontSize: 12 }}>(cost {money(i.cost)}{i.price > 0 ? `, ${Math.round((i.price - i.cost) / i.price * 100)}% margin` : ""})</span>
            {canManage && <button type="button" aria-label={`Change ${i.name}`} style={{ ...btn("ghost"), padding: "2px 8px", marginLeft: 6 }} onClick={() => setEdit(i)}>Change</button>}</span></div>)}</div>)}
    </Card></>;
}
function SettingsPage({ d, toast, reload }) {
  const [s, setS] = useState(d.settings), lh = s.letterhead;
  const L = (k, label) => <Field label={label}><input aria-label={label} value={lh[k] || ""} onChange={e => setS({ ...s, letterhead: { ...lh, [k]: e.target.value } })} style={inp()} /></Field>;
  const save = async () => { try { await api("/settings", { ...s, units: typeof s.units === "string" ? s.units.split(",") : s.units }); reload(); toast("Saved."); } catch (e) { toast(e.message); } };
  return <Card title="Bid settings">
    <div style={{ fontWeight: 800, color: INK, fontSize: 13, marginBottom: 6 }}>Letterhead (printed at the top of every bid)</div>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 }}>{L("name", "Business name")}{L("address", "Address")}{L("phone", "Phone")}{L("email", "Email")}{L("website", "Website")}{L("license", "License / certification #")}</div>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10, marginTop: 12 }}>
      <Field label="Default sales tax %"><input aria-label="Default sales tax" type="number" step="0.001" value={s.taxRate} onChange={e => setS({ ...s, taxRate: e.target.value })} style={inp()} /></Field>
      <Field label="Default markup %"><input aria-label="Default markup" type="number" step="0.1" value={s.markup} onChange={e => setS({ ...s, markup: e.target.value })} style={inp()} /></Field>
      <Field label="Bids good for (days)"><input aria-label="Days a bid is good for" type="number" min="1" value={s.validDays} onChange={e => setS({ ...s, validDays: e.target.value })} style={inp()} /></Field>
      <Field label="Number prefix"><input aria-label="Number prefix" value={s.prefix} onChange={e => setS({ ...s, prefix: e.target.value })} style={inp()} /></Field>
    </div>
    <Field label="Units (comma separated)" style={{ marginTop: 10 }}><input aria-label="Units" value={Array.isArray(s.units) ? s.units.join(", ") : s.units} onChange={e => setS({ ...s, units: e.target.value })} style={inp()} /></Field>
    <Field label="Standard terms" style={{ marginTop: 10 }}><textarea aria-label="Standard terms" rows={4} value={s.terms} onChange={e => setS({ ...s, terms: e.target.value })} style={inp()} /></Field>
    <div style={{ fontSize: 12.5, color: SOFT, marginTop: 6 }}>Your logo comes from User Management › System › Branding.</div>
    <button type="button" style={{ ...btn("primary"), marginTop: 10 }} onClick={save}>Save settings</button>
  </Card>;
}

export default function BidsModule({ onBack }) {
  const [d, setD] = useState(null), [items, setItems] = useState([]), [view, setView] = useState("overview"), [bidId, setBidId] = useState(null), [clientId, setClientId] = useState(null), [msg, setMsg] = useState("");
  const toast = m => { setMsg(m); setTimeout(() => setMsg(""), 3500); };
  const load = () => { api("").then(setD, e => toast(e.message)); api("/items").then(j => setItems(j.items), () => {}); };
  useEffect(() => { load(); }, []);
  const openBid = id => { setBidId(id); setView("bid"); window.scrollTo?.(0, 0); };
  const openClient = id => { setClientId(id); setView("client"); window.scrollTo?.(0, 0); };
  const go = k => { setBidId(null); setClientId(null); setView(k === "new" ? "bid" : k); };
  const counts = useMemo(() => { const c = {}; for (const b of d?.bids || []) c[b.status] = (c[b.status] || 0) + 1; return c; }, [d]);
  const nav = [{ key: "overview", label: "Overview", icon: LayoutGrid },
    ...(d?.canEdit ? [{ key: "new", label: "New bid", icon: Plus }] : []),
    { key: "open", label: "Open bids", icon: ClipboardList, badge: (counts.draft || 0) + (counts.sent || 0), group: "Bids" },
    { key: "won", label: "Won", icon: Award, group: "Bids" }, { key: "lost", label: "Lost / no bid", icon: X, group: "Bids" }, { key: "all", label: "All bids", icon: FileText, group: "Bids" },
    { key: "clients", label: "Clients", icon: Users, group: "Records" }, { key: "items", label: "Price list", icon: ListChecks, group: "Records" },
    ...(d?.canManage ? [{ key: "settings", label: "Settings", icon: Settings, group: "Records" }] : [])];
  const active = view === "bid" ? (bidId ? "" : "new") : view === "client" ? "clients" : view;
  return <AppShell section="Clients & Bids" nav={nav} active={active} onNav={go} onHome={onBack}>
    {msg && <div role="status" style={{ position: "fixed", bottom: 20, left: "50%", transform: "translateX(-50%)", background: INK, color: "#fff", padding: "10px 16px", borderRadius: 8, zIndex: 50 }}>{msg}</div>}
    <h1 style={{ margin: "0 0 12px", fontSize: 24, color: INK, display: "flex", alignItems: "center", gap: 8 }}><ClipboardList size={24} /> Clients & Bids</h1>
    {!d && <Card>Loading…</Card>}
    {d && view === "overview" && <Overview d={d} onOpen={openBid} go={go} />}
    {d && ["open", "won", "all"].includes(view) && <BidList d={d} onOpen={openBid} status={view} />}
    {d && view === "lost" && <><BidList d={d} onOpen={openBid} status="lost" /><BidList d={d} onOpen={openBid} status="no_bid" /></>}
    {d && view === "bid" && <BidEditor key={bidId || "new"} d={d} id={bidId} items={items.filter(i => i.active)} toast={toast} reload={load} onOpenClient={openClient}
      onSaved={id => { load(); if (id) openBid(id); else go("overview"); }} />}
    {d && view === "clients" && <ClientList d={d} onClient={openClient} canEdit={d.canEdit} toast={toast} reload={load} />}
    {d && view === "client" && clientId && <ClientView d={d} id={clientId} onOpen={openBid} toast={toast} reload={load} />}
    {d && view === "items" && <PriceList items={items} canManage={d.canManage} toast={toast} reload={load} settings={d.settings} />}
    {d && view === "settings" && d.canManage && <SettingsPage d={d} toast={toast} reload={load} />}
  </AppShell>;
}
