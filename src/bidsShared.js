// Clients & Bids math (module "bids"), shared by the server (server/bids.js recomputes every saved bid) and the screens (src/Bids.jsx).
// A line: {kind: "item" | "section" | "text", itemId?, description, qty, unit, cost, markup (%), price (each), taxable, optional}.
// Price wins when given; otherwise cost × (1 + markup%). Optional lines (alternates / add-ons) are listed but not in the base total.
// The discount comes off before tax, shared across taxable and non-taxable work by their share of the subtotal.
export const STATUSES = [
  { key: "draft", label: "Draft" }, { key: "sent", label: "Sent / waiting" }, { key: "won", label: "Won" },
  { key: "lost", label: "Lost" }, { key: "no_bid", label: "No bid" }, { key: "declined", label: "Declined by us" },
];
export const STATUS_LABEL = Object.fromEntries(STATUSES.map(s => [s.key, s.label]));
export const OPEN = new Set(["draft", "sent"]);
export const ACTIVITY_KINDS = ["Call", "Email", "Meeting", "Site visit", "Pre-bid meeting", "Follow-up", "Note"];
const n = (v, lo = -1e9, hi = 1e9) => { const x = Number(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : 0; };
export const round2 = v => Math.round((Number(v) || 0) * 100) / 100;
export function unitPrice(l) {
  if (l.price !== "" && l.price != null && Number.isFinite(Number(l.price))) return n(l.price, 0);
  return n(l.cost, 0) * (1 + n(l.markup, -100, 10000) / 100);
}
export function cleanLine(l) {
  const kind = ["item", "section", "text"].includes(l?.kind) ? l.kind : "item";
  const s = (v, m) => String(v ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, " ").slice(0, m);
  if (kind !== "item") return { kind, description: s(l.description, 2000) };
  return {
    kind, itemId: typeof l.itemId === "string" && /^[0-9a-f-]{36}$/i.test(l.itemId) ? l.itemId : null,
    description: s(l.description, 2000), qty: n(l.qty ?? 1, 0, 1e7), unit: s(l.unit || "each", 30),
    cost: round4(n(l.cost, 0, 1e9)), markup: l.markup === "" || l.markup == null ? "" : n(l.markup, -100, 10000),
    price: l.price === "" || l.price == null ? "" : round4(n(l.price, 0, 1e9)),
    taxable: l.taxable !== false, optional: l.optional === true,
  };
}
const round4 = v => Math.round(v * 10000) / 10000;
export function totals(lines, taxRate = 0, discount = 0) {
  let sub = 0, taxableSub = 0, cost = 0, opt = 0, optCost = 0, items = 0;
  for (const l of lines || []) {
    if (l.kind !== "item") continue;
    const ext = n(l.qty, 0) * unitPrice(l), c = n(l.qty, 0) * n(l.cost, 0);
    if (l.optional) { opt += ext; optCost += c; continue; }
    items++; sub += ext; cost += c; if (l.taxable !== false) taxableSub += ext;
  }
  sub = round2(sub); const disc = round2(Math.min(Math.max(0, n(discount)), sub));
  const taxBase = sub > 0 ? taxableSub - disc * (taxableSub / sub) : 0;
  const tax = round2(Math.max(0, taxBase) * n(taxRate, 0, 100) / 100);
  const net = sub - disc, total = round2(net + tax);
  return { items, subtotal: sub, discount: disc, tax, total, cost: round2(cost), profit: round2(net - cost),
    margin: net > 0 ? Math.round((net - cost) / net * 1000) / 10 : 0, optional: round2(opt), optionalCost: round2(optCost) };
}
export const money = v => (Number(v) || 0).toLocaleString("en-US", { style: "currency", currency: "USD" });
