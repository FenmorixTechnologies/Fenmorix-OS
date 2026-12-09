// Clients & Bids (opt-in module "bids"): a business's clients, its own price list, and bids / quotes with won / lost tracking.
// Math in src/bidsShared.js (every save is recomputed here, so stored totals always match the lines).
//
//   GET  /api/bids                       {bids, clients, owners, stats, settings, canEdit, canManage}   (bids view)
//   GET  /api/bids/widget                Your Day: open bids due in the next 14 days (and overdue), counts
//   GET  /api/bids/items                 the price list (active; manage also inactive)
//   POST /api/bids/items                 {id?, name, description, category, unit, cost, price, taxable, active}     (manage)
//   GET  /api/bids/clients/:id           {client, bids, activity}
//   POST /api/bids/clients               {id?, name, kind, contacts, email, phone, address, city, state, zip, notes, active}   (edit)
//   POST /api/bids/activity              {clientId, bidId?, day, kind, note, hours}   (edit)
//   POST /api/bids/settings              {letterhead, terms, taxRate, validDays, prefix, markup, units}   (manage)
//   GET  /api/bids/:id                   full bid + its activity
//   GET  /api/bids/:id/print             the bid on the business's letterhead (HTML page; print or save as PDF from the browser)
//   POST /api/bids                       {id?, clientId, title, project, dueAt, validUntil, lines, taxRate, discount, notes, internalNotes,
//                                         terms, ownerId}   (edit; won / lost / no-bid / declined bids are locked: copy to revise)
//   POST /api/bids/:id/status            {status: draft|sent|won|lost|no_bid|declined, lostTo?, lostReason?}   (edit)
//   POST /api/bids/:id/copy              new draft from this one (revision or a similar job)
//   POST /api/bids/:id/remove            drafts only (manage, or whoever made it)
// Access: section "bids" view / edit / manage; master admins always. Audit module "Clients & Bids".
import { pool, tx } from "./db.js";
import { hasAccess } from "./access.js";
import { isUuid, ROLE_LABEL } from "./collections.js";
import { brand } from "./brand.js";
import { cleanLine, totals, money, STATUS_LABEL, OPEN, ACTIVITY_KINDS, unitPrice, round2 } from "../src/bidsShared.js";

const err = (status, message) => Object.assign(new Error(message), { status });
const clean = (v, n) => String(v ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").trim().slice(0, n);
const line = (v, n) => clean(v, n).replace(/\s+/g, " ");
const num = (v, lo, hi) => { const x = Number(v); if (!Number.isFinite(x)) return lo; return Math.min(hi, Math.max(lo, x)); };
const isDay = v => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const isWhen = v => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = n => String(n).padStart(2, "0");
const wall = d => d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}` : null;
const dayOf = d => d ? (typeof d === "string" ? d.slice(0, 10) : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`) : null;

async function audit(user, action, detail) {
  await pool.query(`INSERT INTO audit_log (actor_id, actor_name, actor_role, module, action, detail) VALUES ($1, $2, $3, 'Clients & Bids', $4, $5)`,
    [user.id, user.name, ROLE_LABEL[user.role] || user.role, action, clean(detail, 500)]);
}

export const DEFAULT_SETTINGS = {
  letterhead: { name: "", address: "", phone: "", email: "", website: "", license: "" },
  terms: "Prices are good until the date shown. Work not listed is not included. Payment is due 30 days after the invoice date.",
  taxRate: 0, validDays: 30, prefix: "Q", markup: 20, units: ["each", "hour", "day", "ft", "sq ft", "yd", "lot", "job", "month"],
};
async function settings() {
  const v = (await pool.query("SELECT value FROM settings WHERE key = 'bids'")).rows[0]?.value || {};
  const s = { ...DEFAULT_SETTINGS, ...v, letterhead: { ...DEFAULT_SETTINGS.letterhead, ...(v.letterhead || {}) } };
  if (!s.letterhead.name) s.letterhead.name = brand().org || "";
  return s;
}

const clientJson = r => ({ id: r.id, name: r.name, kind: r.kind, contacts: r.contacts || [], email: r.email, phone: r.phone, address: r.address,
  city: r.city, state: r.state, zip: r.zip, notes: r.notes, active: r.active, updatedAt: r.updated_at });
const itemJson = r => ({ id: r.id, name: r.name, description: r.description, category: r.category, unit: r.unit, cost: Number(r.cost), price: Number(r.price),
  taxable: r.taxable, active: r.active });
const bidJson = (r, full) => ({
  id: r.id, number: r.number, clientId: r.client_id, clientName: r.client_name || "", title: r.title, project: r.project, status: r.status,
  statusLabel: STATUS_LABEL[r.status], dueAt: wall(r.due_at), validUntil: dayOf(r.valid_until), total: Number(r.totals?.total || 0),
  margin: r.totals?.margin ?? 0, ownerId: r.owner_id, ownerName: r.owner_name || "", revision: r.revision, sentAt: r.sent_at, decidedAt: r.decided_at,
  lostTo: r.lost_to, lostReason: r.lost_reason, updatedAt: r.updated_at,
  expired: r.status === "sent" && r.valid_until && dayOf(r.valid_until) < dayOf(new Date()),
  ...(full ? { lines: r.lines || [], taxRate: Number(r.tax_rate), discount: Number(r.discount), totals: r.totals || {}, notes: r.notes,
    internalNotes: r.internal_notes, terms: r.terms, copiedFrom: r.copied_from, createdAt: r.created_at } : {}),
});
const BID_SQL = `SELECT b.*, c.name AS client_name, u.full_name AS owner_name FROM bids b LEFT JOIN bid_clients c ON c.id = b.client_id
  LEFT JOIN users u ON u.id = b.owner_id`;

async function nextNumber(c, prefix) {
  const y = new Date().getFullYear(), p = (line(prefix, 8).replace(/[^A-Za-z0-9]/g, "") || "Q").toUpperCase();
  await c.query("SELECT pg_advisory_xact_lock(hashtext('bid-number'))");
  const rows = (await c.query("SELECT number FROM bids WHERE number LIKE $1", [`${p}-${y}-%`])).rows;
  const max = rows.reduce((m, r) => Math.max(m, Number(r.number.split("-").pop()) || 0), 0);
  return `${p}-${y}-${String(max + 1).padStart(4, "0")}`;
}

function cleanContacts(v) {
  return (Array.isArray(v) ? v : []).slice(0, 20).map(x => ({ name: line(x?.name, 120), title: line(x?.title, 120), email: line(x?.email, 200),
    phone: line(x?.phone, 40) })).filter(x => x.name || x.email || x.phone);
}

function stats(rows) {
  const year = String(new Date().getFullYear());
  const decided = rows.filter(r => ["won", "lost"].includes(r.status) && String(r.decided_at?.getFullYear?.() ?? "") === year);
  const won = decided.filter(r => r.status === "won");
  const open = rows.filter(r => OPEN.has(r.status));
  const sum = list => round2(list.reduce((s, r) => s + Number(r.totals?.total || 0), 0));
  return { open: open.length, openValue: sum(open), sent: rows.filter(r => r.status === "sent").length, sentValue: sum(rows.filter(r => r.status === "sent")),
    wonYear: won.length, wonValue: sum(won), lostYear: decided.length - won.length,
    winRate: decided.length ? Math.round(won.length / decided.length * 100) : null,
    dueSoon: open.filter(r => r.due_at && r.due_at - Date.now() < 7 * 864e5).length };
}

export async function handleBids(req, res, parts, user, send, jsonBody) {
  const master = user.role === "master";
  const can = async lvl => master || (await hasAccess(pool, user, "bids", lvl));
  const [canView, canEdit, canManage] = [await can("view"), await can("edit"), await can("manage")];
  if (!canView) throw err(403, "Clients & Bids is only for the people the business chooses (User Management › Permissions).");
  const a = parts[2];
  const needEdit = () => { if (!canEdit) throw err(403, "You can see bids but not change them."); };
  const needManage = () => { if (!canManage) throw err(403, "Only managers of Clients & Bids can change this."); };

  if (req.method === "GET" && !a) {
    const rows = (await pool.query(`${BID_SQL} ORDER BY b.updated_at DESC`)).rows;
    const clients = (await pool.query("SELECT id, name, kind, active FROM bid_clients ORDER BY lower(name)")).rows;
    const owners = (await pool.query("SELECT id, full_name AS name FROM users WHERE active AND account_status = 'approved' ORDER BY full_name")).rows;
    return send(res, 200, { bids: rows.map(r => bidJson(r)), clients, owners, stats: stats(rows), settings: await settings(), canEdit, canManage,
      activityKinds: ACTIVITY_KINDS, me: user.id });
  }
  if (req.method === "GET" && a === "widget") {
    const rows = (await pool.query(`${BID_SQL} WHERE b.status IN ('draft','sent') ORDER BY b.due_at NULLS LAST, b.updated_at DESC`)).rows;
    const soon = rows.filter(r => r.due_at && r.due_at - Date.now() < 14 * 864e5).slice(0, 8);
    return send(res, 200, { due: soon.map(r => bidJson(r)), open: rows.length, waiting: rows.filter(r => r.status === "sent").length });
  }
  if (a === "items") {
    if (req.method === "GET") {
      const rows = (await pool.query(`SELECT * FROM bid_items ${canManage ? "" : "WHERE active"} ORDER BY lower(category), lower(name)`)).rows;
      return send(res, 200, { items: rows.map(itemJson), canManage });
    }
    needManage();
    if (parts[3]) throw err(404, "Not found");
    const b = await jsonBody(req);
    const name = line(b.name, 200); if (!name) throw err(400, "Give the item a name.");
    const vals = [name, clean(b.description, 2000), line(b.category, 80), line(b.unit || "each", 30), num(b.cost, 0, 1e9), num(b.price, 0, 1e9), b.taxable !== false, b.active !== false];
    let row;
    if (isUuid(b.id)) row = (await pool.query(`UPDATE bid_items SET name=$2, description=$3, category=$4, unit=$5, cost=$6, price=$7, taxable=$8, active=$9, updated_at=now()
      WHERE id=$1 RETURNING *`, [b.id, ...vals])).rows[0];
    else row = (await pool.query(`INSERT INTO bid_items (name, description, category, unit, cost, price, taxable, active) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, vals)).rows[0];
    if (!row) throw err(404, "That item wasn't found.");
    await audit(user, isUuid(b.id) ? "Changed a price list item" : "Added a price list item", `${name} — ${money(row.price)} / ${row.unit}`);
    return send(res, 200, { item: itemJson(row) });
  }
  if (a === "clients") {
    if (req.method === "GET" && isUuid(parts[3])) {
      const c = (await pool.query("SELECT * FROM bid_clients WHERE id = $1", [parts[3]])).rows[0];
      if (!c) throw err(404, "That client wasn't found.");
      const bids = (await pool.query(`${BID_SQL} WHERE b.client_id = $1 ORDER BY b.created_at DESC`, [c.id])).rows;
      const activity = (await pool.query("SELECT a.*, b.number FROM bid_activity a LEFT JOIN bids b ON b.id = a.bid_id WHERE a.client_id = $1 ORDER BY a.day DESC, a.created_at DESC LIMIT 200", [c.id])).rows;
      return send(res, 200, { client: clientJson(c), bids: bids.map(r => bidJson(r)), stats: stats(bids),
        activity: activity.map(r => ({ id: r.id, day: dayOf(r.day), kind: r.kind, note: r.note, hours: Number(r.hours), by: r.created_by_name, bidNumber: r.number || "" })) });
    }
    if (req.method !== "POST" || parts[3]) throw err(404, "Not found");
    needEdit();
    const b = await jsonBody(req);
    const name = line(b.name, 200); if (!name) throw err(400, "Give the client a name.");
    const kind = ["business", "government", "person", "other"].includes(b.kind) ? b.kind : "business";
    const vals = [name, kind, JSON.stringify(cleanContacts(b.contacts)), line(b.email, 200), line(b.phone, 40), line(b.address, 300), line(b.city, 100),
      line(b.state, 40), line(b.zip, 20), clean(b.notes, 4000), b.active !== false];
    let row;
    if (isUuid(b.id)) row = (await pool.query(`UPDATE bid_clients SET name=$2, kind=$3, contacts=$4, email=$5, phone=$6, address=$7, city=$8, state=$9, zip=$10,
      notes=$11, active=$12, updated_at=now() WHERE id=$1 RETURNING *`, [b.id, ...vals])).rows[0];
    else row = (await pool.query(`INSERT INTO bid_clients (name, kind, contacts, email, phone, address, city, state, zip, notes, active, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`, [...vals, user.id])).rows[0];
    if (!row) throw err(404, "That client wasn't found.");
    await audit(user, isUuid(b.id) ? "Changed a client" : "Added a client", name);
    return send(res, 200, { client: clientJson(row) });
  }
  if (a === "activity" && req.method === "POST") {
    needEdit();
    const b = await jsonBody(req);
    if (!isUuid(b.clientId)) throw err(400, "Pick the client.");
    const note = clean(b.note, 4000); if (!note) throw err(400, "Write what happened.");
    const bidId = isUuid(b.bidId) ? b.bidId : null;
    if (bidId && !(await pool.query("SELECT 1 FROM bids WHERE id = $1 AND client_id = $2", [bidId, b.clientId])).rowCount) throw err(400, "That bid isn't for this client.");
    const r = (await pool.query(`INSERT INTO bid_activity (client_id, bid_id, day, kind, note, hours, created_by, created_by_name) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [b.clientId, bidId, isDay(b.day) ? b.day : dayOf(new Date()), ACTIVITY_KINDS.includes(b.kind) ? b.kind : "Note", note, num(b.hours, 0, 24), user.id, user.name])).rows[0];
    return send(res, 200, { id: r.id });
  }
  if (a === "settings" && req.method === "POST") {
    needManage();
    const b = await jsonBody(req), cur = await settings();
    const lh = b.letterhead || {};
    const value = {
      letterhead: Object.fromEntries(Object.keys(DEFAULT_SETTINGS.letterhead).map(k => [k, line(lh[k] ?? cur.letterhead[k], k === "address" ? 300 : 160)])),
      terms: clean(b.terms ?? cur.terms, 6000), taxRate: num(b.taxRate ?? cur.taxRate, 0, 100), validDays: Math.round(num(b.validDays ?? cur.validDays, 1, 365)),
      prefix: (line(b.prefix ?? cur.prefix, 8).replace(/[^A-Za-z0-9]/g, "") || "Q").toUpperCase(), markup: num(b.markup ?? cur.markup, -100, 10000),
      units: (Array.isArray(b.units) ? b.units : cur.units).map(u => line(u, 30)).filter(Boolean).slice(0, 40),
    };
    await pool.query("INSERT INTO settings (key, value) VALUES ('bids', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()", [JSON.stringify(value)]);
    await audit(user, "Changed bid settings", "");
    return send(res, 200, { settings: await settings() });
  }

  if (req.method === "GET" && isUuid(a) && !parts[3]) {
    const r = (await pool.query(`${BID_SQL} WHERE b.id = $1`, [a])).rows[0];
    if (!r) throw err(404, "That bid wasn't found.");
    const activity = (await pool.query("SELECT * FROM bid_activity WHERE bid_id = $1 ORDER BY day DESC, created_at DESC", [a])).rows;
    return send(res, 200, { bid: bidJson(r, true), activity: activity.map(x => ({ id: x.id, day: dayOf(x.day), kind: x.kind, note: x.note, hours: Number(x.hours), by: x.created_by_name })) });
  }
  if (req.method === "GET" && isUuid(a) && parts[3] === "print") {
    const r = (await pool.query(`${BID_SQL} WHERE b.id = $1`, [a])).rows[0];
    if (!r) throw err(404, "That bid wasn't found.");
    const c = r.client_id ? (await pool.query("SELECT * FROM bid_clients WHERE id = $1", [r.client_id])).rows[0] : null;
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'" });
    return res.end(printHtml(r, c, await settings()));
  }
  if (req.method !== "POST") throw err(404, "Not found");

  if (!a) {
    needEdit();
    const b = await jsonBody(req), s = await settings();
    const title = line(b.title, 200); if (!title) throw err(400, "Give the bid a title (what the job is).");
    const clientId = isUuid(b.clientId) ? b.clientId : null;
    if (clientId && !(await pool.query("SELECT 1 FROM bid_clients WHERE id = $1", [clientId])).rowCount) throw err(400, "That client wasn't found.");
    const lines = (Array.isArray(b.lines) ? b.lines : []).slice(0, 500).map(cleanLine);
    const taxRate = num(b.taxRate ?? s.taxRate, 0, 100), discount = num(b.discount, 0, 1e9);
    const t = totals(lines, taxRate, discount);
    const ownerId = isUuid(b.ownerId) ? b.ownerId : user.id;
    const vals = [clientId, title, line(b.project, 200), isWhen(b.dueAt) ? b.dueAt : null, isDay(b.validUntil) ? b.validUntil : null, JSON.stringify(lines), taxRate,
      t.discount, JSON.stringify(t), clean(b.notes, 6000), clean(b.internalNotes, 6000), clean(b.terms ?? s.terms, 6000), ownerId];
    const row = await tx(async c => {
      if (isUuid(b.id)) {
        const cur = (await c.query("SELECT status FROM bids WHERE id = $1 FOR UPDATE", [b.id])).rows[0];
        if (!cur) throw err(404, "That bid wasn't found.");
        if (!OPEN.has(cur.status)) throw err(409, `This bid is ${STATUS_LABEL[cur.status].toLowerCase()} and locked. Copy it to make a new version.`);
        return (await c.query(`UPDATE bids SET client_id=$2, title=$3, project=$4, due_at=$5, valid_until=$6, lines=$7, tax_rate=$8, discount=$9, totals=$10,
          notes=$11, internal_notes=$12, terms=$13, owner_id=$14, revision = revision + CASE WHEN status = 'sent' THEN 1 ELSE 0 END, updated_at=now()
          WHERE id=$1 RETURNING *`, [b.id, ...vals])).rows[0];
      }
      const number = await nextNumber(c, s.prefix);
      const valid = vals[4] || dayOf(new Date(Date.now() + s.validDays * 864e5));
      return (await c.query(`INSERT INTO bids (number, client_id, title, project, due_at, valid_until, lines, tax_rate, discount, totals, notes, internal_notes, terms,
        owner_id, created_by) VALUES ($14,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$15) RETURNING *`, [...vals.slice(0, 4), valid, ...vals.slice(5), number, user.id])).rows[0];
    });
    await audit(user, isUuid(b.id) ? "Changed a bid" : "Started a bid", `${row.number} ${title} — ${money(t.total)}`);
    const full = (await pool.query(`${BID_SQL} WHERE b.id = $1`, [row.id])).rows[0];
    return send(res, 200, { bid: bidJson(full, true) });
  }
  if (isUuid(a) && parts[3] === "status") {
    needEdit();
    const b = await jsonBody(req);
    if (!STATUS_LABEL[b.status]) throw err(400, "Pick a status.");
    const cur = (await pool.query("SELECT * FROM bids WHERE id = $1", [a])).rows[0];
    if (!cur) throw err(404, "That bid wasn't found.");
    if (!OPEN.has(cur.status) && b.status !== "draft" && !canManage) throw err(409, "This bid is already decided. A manager can reopen it.");
    if (b.status === "sent" && !(cur.lines || []).some(l => l.kind === "item")) throw err(400, "Add at least one line before sending.");
    const decided = ["won", "lost", "no_bid", "declined"].includes(b.status);
    const r = (await pool.query(`UPDATE bids SET status=$2, sent_at = CASE WHEN $2 = 'sent' THEN COALESCE(sent_at, now()) ELSE sent_at END,
      decided_at = CASE WHEN $3 THEN now() ELSE NULL END, lost_to=$4, lost_reason=$5, updated_at=now() WHERE id=$1 RETURNING *`,
      [a, b.status, decided, b.status === "lost" ? line(b.lostTo, 200) : "", ["lost", "no_bid", "declined"].includes(b.status) ? clean(b.lostReason, 1000) : ""])).rows[0];
    await audit(user, `Marked a bid ${STATUS_LABEL[b.status].toLowerCase()}`, `${r.number} ${r.title}`);
    const full = (await pool.query(`${BID_SQL} WHERE b.id = $1`, [a])).rows[0];
    return send(res, 200, { bid: bidJson(full, true) });
  }
  if (isUuid(a) && parts[3] === "copy") {
    needEdit();
    const s = await settings();
    const row = await tx(async c => {
      const src = (await c.query("SELECT * FROM bids WHERE id = $1", [a])).rows[0];
      if (!src) throw err(404, "That bid wasn't found.");
      const number = await nextNumber(c, s.prefix);
      return (await c.query(`INSERT INTO bids (number, client_id, title, project, valid_until, lines, tax_rate, discount, totals, notes, internal_notes, terms, owner_id,
        copied_from, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
        [number, src.client_id, src.title, src.project, dayOf(new Date(Date.now() + s.validDays * 864e5)), JSON.stringify(src.lines), src.tax_rate, src.discount,
          JSON.stringify(src.totals), src.notes, src.internal_notes, src.terms, user.id, src.id, user.id])).rows[0];
    });
    await audit(user, "Copied a bid", `${row.number} from ${a}`);
    const full = (await pool.query(`${BID_SQL} WHERE b.id = $1`, [row.id])).rows[0];
    return send(res, 200, { bid: bidJson(full, true) });
  }
  if (isUuid(a) && parts[3] === "remove") {
    const cur = (await pool.query("SELECT * FROM bids WHERE id = $1", [a])).rows[0];
    if (!cur) throw err(404, "That bid wasn't found.");
    if (cur.status !== "draft") throw err(409, "Only drafts can be deleted. Mark it no bid or declined instead.");
    if (!canManage && cur.created_by !== user.id) throw err(403, "Only whoever started this draft, or a manager, can delete it.");
    await pool.query("UPDATE bids SET copied_from = NULL WHERE copied_from = $1", [a]);
    await pool.query("DELETE FROM bids WHERE id = $1", [a]);
    await audit(user, "Deleted a draft bid", `${cur.number} ${cur.title}`);
    return send(res, 200, { ok: true });
  }
  throw err(404, "Not found");
}

// The printed bid: the business's letterhead, the client, the lines (sections and notes as written), totals, alternates, terms,
// and an acceptance block. Costs, markups and internal notes never print.
function printHtml(r, c, s) {
  const lh = s.letterhead, t = r.totals || totals(r.lines, r.tax_rate, r.discount);
  const fmtDay = d => d ? new Date(`${dayOf(d)}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "";
  const rowsFor = opt => (r.lines || []).filter(l => l.kind !== "item" ? !opt : !!l.optional === opt).map(l => {
    if (l.kind === "section") return `<tr class="sec"><td colspan="4">${esc(l.description)}</td></tr>`;
    if (l.kind === "text") return `<tr class="txt"><td colspan="4">${esc(l.description).replace(/\n/g, "<br>")}</td></tr>`;
    const p = unitPrice(l), ext = (Number(l.qty) || 0) * p;
    return `<tr><td>${esc(l.description).replace(/\n/g, "<br>")}${l.taxable === false ? "" : ""}</td><td class="n">${esc(Number(l.qty).toLocaleString("en-US"))} ${esc(l.unit)}</td><td class="n">${money(p)}</td><td class="n">${money(ext)}</td></tr>`;
  }).join("");
  const opt = (r.lines || []).some(l => l.kind === "item" && l.optional);
  const addr = [c?.address, [c?.city, c?.state].filter(Boolean).join(", ") + (c?.zip ? ` ${c.zip}` : "")].filter(x => x && x.trim()).map(esc).join("<br>");
  const contact = (c?.contacts || [])[0];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(r.number)} ${esc(r.title)}</title><style>
@page{size:letter;margin:14mm} body{font:13px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#1b2430;margin:0}
.wrap{max-width:800px;margin:24px auto;padding:0 18px} header{display:flex;justify-content:space-between;gap:24px;border-bottom:3px solid #1b2430;padding-bottom:14px}
header img{max-height:64px;max-width:220px} .co{font-size:12px;color:#4a5566} .co b{font-size:17px;color:#1b2430;display:block}
h1{font-size:24px;margin:18px 0 2px} .meta{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:16px 0} .box{border:1px solid #d6dce4;border-radius:6px;padding:10px 12px}
.lbl{font-size:10.5px;text-transform:uppercase;letter-spacing:.06em;color:#5b6676;font-weight:700} table{width:100%;border-collapse:collapse;margin-top:10px}
th{font-size:10.5px;text-transform:uppercase;letter-spacing:.05em;text-align:left;border-bottom:2px solid #1b2430;padding:6px 6px} td{border-bottom:1px solid #e3e7ed;padding:7px 6px;vertical-align:top}
.n{text-align:right;white-space:nowrap} tr.sec td{font-weight:700;background:#f1f4f7;border-bottom:1px solid #cfd6df} tr.txt td{color:#4a5566;font-style:italic}
.tot{margin-left:auto;width:300px;margin-top:10px} .tot td{border:none;padding:4px 6px} .tot tr.grand td{border-top:2px solid #1b2430;font-size:16px;font-weight:800}
.terms{white-space:pre-wrap;font-size:12px;color:#36404d} .sign{display:grid;grid-template-columns:2fr 1fr;gap:30px;margin-top:30px} .sign div{border-top:1px solid #1b2430;padding-top:4px;font-size:11px;color:#5b6676}
.hint{background:#fff8e1;border:1px solid #f0d58a;padding:8px 12px;border-radius:6px;font-size:12px;margin:12px 0} @media print{.hint{display:none}.wrap{margin:0;max-width:none}}
</style></head><body><div class="wrap">
<div class="hint">To print or save as PDF, use your browser's Print (Ctrl+P, or ⌘P on a Mac).</div>
<header><div class="co"><b>${esc(lh.name)}</b>${[lh.address, lh.phone, lh.email, lh.website].filter(Boolean).map(esc).join("<br>")}${lh.license ? `<br>${esc(lh.license)}` : ""}</div>
${brand().orgLogo ? '<img src="/org-logo.png" alt="">' : ""}</header>
<h1>${r.status === "won" ? "Accepted bid" : "Bid / Quote"} ${esc(r.number)}</h1><div style="font-size:15px;font-weight:600">${esc(r.title)}</div>
<div class="meta"><div class="box"><div class="lbl">Prepared for</div><b>${esc(c?.name || "")}</b>${contact?.name ? `<br>Attn: ${esc(contact.name)}${contact.title ? `, ${esc(contact.title)}` : ""}` : ""}${addr ? `<br>${addr}` : ""}</div>
<div class="box"><div class="lbl">Details</div>Date: ${fmtDay(r.sent_at || r.created_at)}${r.project ? `<br>Project: ${esc(r.project)}` : ""}${r.valid_until ? `<br>Good until: ${fmtDay(r.valid_until)}` : ""}${r.revision ? `<br>Revision ${r.revision}` : ""}</div></div>
<table><thead><tr><th>Description</th><th class="n">Qty</th><th class="n">Unit price</th><th class="n">Amount</th></tr></thead><tbody>${rowsFor(false)}</tbody></table>
<table class="tot"><tr><td>Subtotal</td><td class="n">${money(t.subtotal)}</td></tr>${t.discount ? `<tr><td>Discount</td><td class="n">−${money(t.discount)}</td></tr>` : ""}
${Number(r.tax_rate) ? `<tr><td>Sales tax (${Number(r.tax_rate)}%)</td><td class="n">${money(t.tax)}</td></tr>` : ""}<tr class="grand"><td>Total</td><td class="n">${money(t.total)}</td></tr></table>
${opt ? `<h3 style="margin:22px 0 0">Options (not included in the total)</h3><table><thead><tr><th>Description</th><th class="n">Qty</th><th class="n">Unit price</th><th class="n">Amount</th></tr></thead><tbody>${rowsFor(true)}</tbody></table>` : ""}
${r.notes ? `<h3 style="margin:22px 0 4px">Notes</h3><div class="terms">${esc(r.notes)}</div>` : ""}
${r.terms ? `<h3 style="margin:22px 0 4px">Terms</h3><div class="terms">${esc(r.terms)}</div>` : ""}
<div class="sign"><div>Accepted by (name, signature)</div><div>Date</div></div>
</div></body></html>`;
}
