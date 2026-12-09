// Clients & Bids (module "bids") and Expenses & Deductions (module "books") as their own sellable modules. Run with run-bids.sh
// (license keys/bids.lic = messaging, timeclock, books, bids). Fictional business and people only.
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";
import { execSync } from "node:child_process";
import { withNeeds, MODULES } from "/home/claude/sgfd-app/src/modules.js";
import { totals, cleanLine } from "/home/claude/sgfd-app/src/bidsShared.js";

const BASE = "http://localhost:3077", PW = "Correct horse battery";
const results = [];
const check = (name, ok, extra = "") => results.push(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + String(extra).slice(0, 300) : ""}`);
const done = () => { console.log(results.join("\n")); console.log(`\n${results.filter(r => r.startsWith("PASS")).length}/${results.length} passed`); };
for (const ev of ["unhandledRejection", "uncaughtException"]) process.on(ev, e => { done(); console.log("ERR", e.stack); process.exit(1); });
const psql = sql => execSync(`psql -h /home/pgtest -p 5498 -U sgfd_app -d sgfd -Atc "${sql}"`).toString().trim();
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome" });
const apiOn = p => (path, body) => p.evaluate(async ([path, body]) => {
  const r = await fetch(path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json", "X-SGFD": "1" }, body: JSON.stringify(body) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* html */ }
  return { status: r.status, body: j, text: t, csp: r.headers.get("content-security-policy") };
}, [path, body]);
const page = await (await browser.newContext({ viewport: { width: 1300, height: 950 } })).newPage();
const errors = []; page.on("pageerror", e => errors.push(e.message));
const api = apiOn(page);
await page.goto(BASE); await page.waitForTimeout(800);
await api("/api/auth/first-run", { name: "Owen Owner", email: "owen@gsc.example", password: PW });
await page.goto(BASE); await page.waitForTimeout(2200);

// ---- Modules -----------------------------------------------------------------------------------------------------------------
check("Expenses & Deductions and Clients & Bids are their own opt-in modules", ["books", "bids"].every(k => MODULES.find(m => m.key === k && m.optIn && !m.vendor)));
check("the vendor's office (license 'sales') still gets both", withNeeds(["sales"]).includes("books") && withNeeds(["sales"]).includes("bids"));
const meta = await page.evaluate(() => JSON.parse(document.querySelector('meta[name="nexus-brand"]').content));
check("this license turns both on", meta.modules.includes("bids") && meta.modules.includes("books") && !meta.modules.includes("sales"), meta.modules.join(","));
check("the vendor's tools stay off", (await api("/api/sales")).status === 404 && (await api("/api/clientportal")).status === 404);
check("Expenses & Deductions opens on its own license", (await api("/api/books")).status === 200);
const navText = await page.getByRole("navigation").first().innerText();
check("both tiles on the main menu", /Clients & Bids/.test(navText) && /Expenses & Deductions/.test(navText));

// ---- Math ----------------------------------------------------------------------------------------------------------------------
const t0 = totals([{ kind: "item", qty: 2, cost: 150, markup: 30, price: "" }, { kind: "item", qty: 3, cost: 30, price: 65, taxable: false }, { kind: "item", qty: 1, cost: 80, markup: 25, optional: true }].map(cleanLine), 9.45, 20);
check("totals: markup, price, discount before tax, options apart", t0.subtotal === 585 && t0.tax === 35.6 && t0.total === 600.6 && t0.margin === 31 && t0.optional === 100, JSON.stringify(t0));

// ---- People ----------------------------------------------------------------------------------------------------------------------
const p2 = await (await browser.newContext()).newPage(); await p2.goto(BASE); await p2.waitForTimeout(800);
for (const [f, l] of [["Erin", "Estimator"], ["Val", "Viewer"]]) await apiOn(p2)("/api/auth/signup", { firstName: f, lastName: l, email: `${f.toLowerCase()}@gsc.example`, division: "Administration", password: PW });
const erin = psql("SELECT id FROM users WHERE email = 'erin@gsc.example'"), val = psql("SELECT id FROM users WHERE email = 'val@gsc.example'");
for (const id of [erin, val]) await api("/api/auth/approve", { id, role: "user", division: "Administration" });
check("give Erin bid edit", (await api("/api/access/grants", { section: "bids", level: "edit", userId: erin, scope: "all" })).status === 200);
async function as(email) { const p = await (await browser.newContext({ viewport: { width: 1300, height: 950 } })).newPage(); await p.goto(BASE); await p.waitForTimeout(500);
  await apiOn(p)("/api/auth/login", { email, password: PW }); return p; }
const E = await as("erin@gsc.example"), V = await as("val@gsc.example");
const ea = apiOn(E), va = apiOn(V);
check("people without access can't open bids", (await va("/api/bids")).status === 403 && (await va("/api/bids/widget")).status === 403);
check("an estimator can't change the price list or settings", (await ea("/api/bids/items", { name: "X", price: 1 })).status === 403 && (await ea("/api/bids/settings", { taxRate: 1 })).status === 403);

// ---- Settings, price list, clients ----------------------------------------------------------------------------------------
let r = await api("/api/bids/settings", { letterhead: { name: "Gulf South Contractors, LLC", address: "100 Main St, Springfield", phone: "555-0100", license: "License #12345" }, taxRate: 9.45, prefix: "gsc", markup: 25, validDays: 45 });
check("settings saved (prefix cleaned)", r.status === 200 && r.body.settings.prefix === "GSC" && r.body.settings.taxRate === 9.45, JSON.stringify(r.body).slice(0, 200));
const item = async (name, category, unit, cost, price, taxable = true) => (await api("/api/bids/items", { name, category, unit, cost, price, taxable })).body.item;
const i1 = await item("LED high-bay fixture 150W", "Lighting", "each", 118, 189), i2 = await item("Electrician labor", "Labor", "hour", 42, 85, false), i3 = await item("Lift rental", "Equipment", "day", 210, 295);
check("price list items", i1?.id && i2?.id && i3?.id && (await ea("/api/bids/items")).body.items.length === 3);
r = await ea("/api/bids/clients", { name: "Parish School Board", kind: "government", contacts: [{ name: "Dana Purchasing", title: "Buyer", email: "buyer@psb.example" }, { name: "" }], city: "Springfield", state: "LA" });
const cl = r.body.client;
check("estimator adds a client (blank contacts dropped)", r.status === 200 && cl.contacts.length === 1 && cl.kind === "government");
const cl2 = (await ea("/api/bids/clients", { name: "Riverside Storage" })).body.client;

// ---- Bids ----------------------------------------------------------------------------------------------------------------------
const due = (() => { const d = new Date(Date.now() + 3 * 864e5); const p = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T14:00`; })();
const lines = [{ kind: "section", description: "Gym lighting" }, { kind: "item", itemId: i1.id, description: "LED high-bay fixture 150W", qty: 24, unit: "each", cost: 118, price: 189 },
  { kind: "item", itemId: i2.id, description: "Electrician labor", qty: 32, unit: "hour", cost: 42, price: 85, taxable: false },
  { kind: "item", description: "Lift rental", qty: 2, unit: "day", cost: 210, markup: 40, price: "" }, { kind: "text", description: "Old fixtures hauled off and recycled." },
  { kind: "item", description: "Occupancy sensors (option)", qty: 6, unit: "each", cost: 55, price: 120, optional: true }];
r = await ea("/api/bids", { clientId: cl.id, title: "Gym lighting retrofit", project: "Bid #PSB-2026-14", dueAt: due, lines, discount: 100, internalNotes: "Tight on labor", notes: "Work after school hours." });
const b1 = r.body.bid, y = new Date().getFullYear();
const exp = totals(lines.map(cleanLine), 9.45, 100);
check("a bid is numbered and totaled on the server", r.status === 200 && b1.number === `GSC-${y}-0001` && b1.totals.total === exp.total && b1.taxRate === 9.45 && b1.status === "draft", JSON.stringify(b1).slice(0, 250));
check("good-until defaults from settings (45 days)", Math.round((Date.parse(b1.validUntil) - Date.now()) / 864e5) >= 44);
const tamper = (await ea("/api/bids", { id: b1.id, clientId: cl.id, title: "Gym lighting retrofit", lines, discount: 100, totals: { total: 1 } })).body.bid;
check("totals can't be set by the browser", tamper.totals.total === exp.total);
const empty = (await ea("/api/bids", { clientId: cl2.id, title: "Storage roof patch" })).body.bid;
check("sending needs at least one line", (await ea(`/api/bids/${empty.id}/status`, { status: "sent" })).status === 400);
check("a viewer-less person can't delete it; the creator can delete a draft", (await va(`/api/bids/${empty.id}/remove`, {})).status === 403 && (await ea(`/api/bids/${empty.id}/remove`, {})).status === 200);
r = await ea(`/api/bids/${b1.id}/status`, { status: "sent" });
check("mark sent", r.body.bid.status === "sent" && r.body.bid.sentAt);
r = await ea("/api/bids", { id: b1.id, clientId: cl.id, title: "Gym lighting retrofit", dueAt: due, lines: [...lines, { kind: "item", description: "Permit", qty: 1, price: 150 }], discount: 100 });
check("changing a sent bid makes a revision", r.body.bid.revision === 1 && r.body.bid.totals.total > exp.total);
const w = (await ea("/api/bids/widget")).body;
check("Your Day: due within two weeks", w.due.some(x => x.id === b1.id) && w.waiting === 1);
const pr = await ea(`/api/bids/${b1.id}/print`);
check("printed bid: letterhead, client, lines, total, options; no cost or internal notes", pr.status === 200 && /Gulf South Contractors, LLC/.test(pr.text) && /License #12345/.test(pr.text)
  && /Parish School Board/.test(pr.text) && /Gym lighting/.test(pr.text) && /Options \(not included/.test(pr.text) && !/Tight on labor/.test(pr.text) && !/118\.00/.test(pr.text) && /default-src 'none'/.test(pr.csp || ""), pr.text.slice(0, 200));
r = await ea(`/api/bids/${b1.id}/status`, { status: "lost", lostTo: "Bayou Electric", lostReason: "Price" });
check("mark lost with who won and why", r.body.bid.status === "lost" && r.body.bid.lostTo === "Bayou Electric" && r.body.bid.decidedAt);
check("a decided bid is locked", (await ea("/api/bids", { id: b1.id, clientId: cl.id, title: "x", lines })).status === 409 && (await ea(`/api/bids/${b1.id}/status`, { status: "sent" })).status === 409);
r = await ea(`/api/bids/${b1.id}/copy`, {});
const b2 = r.body.bid;
check("copy to a new draft", b2.number === `GSC-${y}-0002` && b2.status === "draft" && b2.lines.length === 7 && b2.copiedFrom === b1.id, JSON.stringify(b2).slice(0, 160));
await ea(`/api/bids/${b2.id}/status`, { status: "sent" }); await ea(`/api/bids/${b2.id}/status`, { status: "won" });
let d = (await ea("/api/bids")).body;
check("win rate and won value", d.stats.wonYear === 1 && d.stats.lostYear === 1 && d.stats.winRate === 50 && d.stats.wonValue === b2.totals.total, JSON.stringify(d.stats));
r = await ea("/api/bids/activity", { clientId: cl.id, bidId: b2.id, kind: "Site visit", note: "Walked the gym with the facilities manager", hours: 1.5 });
const cv = (await ea(`/api/bids/clients/${cl.id}`)).body;
check("client page: bids, stats and work log", r.status === 200 && cv.bids.length === 2 && cv.activity[0].bidNumber === b2.number && cv.stats.winRate === 50);
check("a log entry can't point at another client's bid", (await ea("/api/bids/activity", { clientId: cl2.id, bidId: b2.id, note: "x" })).status === 400);
check("audited", Number(psql("SELECT count(*) FROM audit_log WHERE module = 'Clients & Bids'")) >= 10);

// ---- Screens ----------------------------------------------------------------------------------------------------------------
await E.goto(BASE); await E.waitForTimeout(2500);
check("Your Day shows Bids due", await E.locator('[data-widget="bids"]').count() === 1);
await E.locator("nav button", { hasText: "Clients & Bids" }).first().click(); await E.waitForTimeout(1500);
check("overview: open bids and win rate", await E.getByText("Win rate").count() >= 1 && await E.getByText("50%").count() >= 1);
await E.locator("nav button", { hasText: "New bid" }).first().click(); await E.waitForTimeout(800);
await E.getByLabel("Client", { exact: true }).selectOption({ label: "Riverside Storage" });
await E.getByLabel("Bid title").fill("Parking lot lighting");
await E.getByLabel("Add from the price list").fill("high-bay"); await E.waitForTimeout(300);
await E.getByRole("listbox", { name: "Price list matches" }).getByRole("option").first().click(); await E.waitForTimeout(300);
await E.getByLabel("Line 1 quantity").fill("10");
await E.getByRole("button", { name: /Line$/ }).click();
await E.getByLabel("Line 2 description").fill("Trenching");
await E.getByLabel("Line 2 quantity").fill("40"); await E.getByLabel("Line 2 cost").fill("12");
const tot = await E.getByLabel("Bid total").innerText();
const want = totals([{ kind: "item", qty: 10, cost: 118, price: 189 }, { kind: "item", qty: 40, cost: 12, markup: 25, price: "" }].map(cleanLine), 9.45, 0).total;
check("the editor totals live (markup from settings)", tot.replace(/[$,]/g, "") === want.toFixed(2), `${tot} vs ${want}`);
await E.getByRole("button", { name: "Save draft" }).click(); await E.waitForTimeout(1500);
const saved = (await ea("/api/bids")).body.bids.find(x => x.title === "Parking lot lighting");
check("saved from the screen", saved && saved.total === want && saved.number === `GSC-${y}-0003`, JSON.stringify(saved).slice(0, 160));
await E.screenshot({ path: "shot-bids-editor.png", fullPage: true });
await E.locator("nav button", { hasText: "Clients" }).first().click(); await E.waitForTimeout(800);
await E.getByRole("button", { name: "Parish School Board" }).click(); await E.waitForTimeout(1200);
check("client page on screen", await E.getByText("Walked the gym with the facilities manager").count() === 1);
check("a manager can reopen a decided bid", (await api(`/api/bids/${b1.id}/status`, { status: "draft" })).body.bid.status === "draft");
check("no page errors", !errors.length, errors.join(" | "));
done();
await browser.close();
