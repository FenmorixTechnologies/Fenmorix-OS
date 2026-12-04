// Bulk add the department's people from a spreadsheet (User Management › Accounts & sign-in › Import people).
// One row per person: First name, Last name, Email, Shift ("A", "B Shift", "Comms C", "Admin" ...), and optionally Division,
// Employee #, Job title / Rank, Station, Phone. Each new person gets an account with no password (account_status approved), so their
// training, leave, sick and force-back records attach to them now; when they request an account with the same email, auth.js
// "signup" claims this row (it goes to the approval list like any request). sendLinks = email each new person a link to set their
// password instead (needs SMTP; the link lasts INVITE_DAYS). Existing people (same email, or same name with no email) are updated
// with what the row gives; an existing sign-in email is never changed. Nothing is removed.
import crypto from "node:crypto";
import { pool, tx } from "./db.js";
import { readSheets } from "./documents.js";
import { brand } from "./brand.js";

const INVITE_DAYS = Number(process.env.INVITE_DAYS || 7);
const HEAD = {
  first: ["first name", "first", "firstname", "given name"],
  last: ["last name", "last", "lastname", "surname", "family name"],
  name: ["name", "full name", "employee name", "member", "staff name", "person"],
  email: ["email", "email address", "e mail", "work email"],
  shift: ["shift", "shift or admin", "assignment", "schedule", "crew", "platoon", "work pattern"],
  division: ["division", "department", "section", "bureau"],
  emp: ["employee", "employee number", "employee no", "emp", "emp no", "employee id", "emp id", "staff id", "badge"],
  title: ["job title", "title", "rank", "position"],
  station: ["station", "home station", "assigned station"],
  phone: ["phone", "cell", "cell phone", "mobile", "phone number"],
};
const norm = h => String(h ?? "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const clean = (v, n = 120) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const normName = s => String(s || "").toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
const anyOrder = s => normName(s).split(" ").filter(Boolean).sort().join(" ");
const sha256 = s => crypto.createHash("sha256").update(s).digest("hex");

// "A", "A Shift", "A-Shift", "Fire A" -> fire:A; "Comms B", "Communications B", "Dispatch C" -> comms:B; "Admin", "Days", "Weekday" -> weekdays
export function patternOf(v) {
  const s = String(v || "").trim().toLowerCase().replace(/[-_]+/g, " ");
  if (!s) return { pattern: null };
  if (/^(admin|administration|administrative|days?|day shift|weekdays?|m f|mon fri|monday friday|40 ?hr|staff)\b/.test(s)) return { pattern: "weekdays", kind: "admin" };
  let m = s.match(/^(?:comms?|communications?|dispatch|telecom\w*)\s*(?:shift\s*)?([a-d])(?:\s*(?:shift|crew))?$/) || s.match(/^([a-d])\s*(?:shift\s*)?(?:comms?|communications?|dispatch)(?:\s*crew)?$/);
  if (m) return { pattern: `comms:${m[1].toUpperCase()}`, kind: "comms" };
  m = s.match(/^(?:fire\s*|suppression\s*)?([a-c])(?:\s*(?:shift|platoon))?$/) || s.match(/^(?:shift|platoon)\s*([a-c])$/);
  if (m) return { pattern: `fire:${m[1].toUpperCase()}`, kind: "fire" };
  return { pattern: null, bad: true };
}
const DEFAULT_DIVISION = { fire: "Suppression", comms: "Communications", admin: "Administration" };

function findHeader(rows) {
  for (let h = 0; h < Math.min(25, rows.length); h++) {
    const hdr = rows[h].map(norm), idx = {};
    for (const [k, al] of Object.entries(HEAD)) {
      const i = hdr.findIndex((x, j) => al.includes(x) && !Object.values(idx).includes(j));
      if (i >= 0) idx[k] = i;
    }
    // "Employee" can be the name column or the number column: a column of numbers is the number
    if (idx.email !== undefined && (idx.name !== undefined || (idx.first !== undefined && idx.last !== undefined))) return { h, idx };
  }
  return null;
}

export async function importPeople(user, b, audit) {
  const sheets = readSheets(String(b.fileName || "people.xlsx"), Buffer.from(String(b.data || ""), "base64"), 5000);
  let found = null, sheet = null;
  for (const s of sheets) { const f = findHeader(s.rows); if (f) { found = f; sheet = s; break; } }
  if (!found) {
    const e = new Error("Couldn't find the header row. The sheet needs columns First name, Last name (or Name) and Email, plus Shift (A, B, C, Comms A–D, or Admin).");
    e.status = 400; throw e;
  }
  const { h, idx } = found;
  const divs = (await pool.query("SELECT id, name FROM divisions")).rows;
  const divByName = new Map(divs.map(d => [d.name.toLowerCase(), d]));
  const users = (await pool.query(`SELECT id, full_name, lower(email) AS email, (password_hash IS NOT NULL) AS has_pw, role, division_id, work_pattern,
      COALESCE(employee_number, '') AS emp, COALESCE(job_title, '') AS title, COALESCE(station, '') AS station, COALESCE(phone, '') AS phone, active
      FROM users`)).rows;
  const byEmail = new Map(users.filter(u => u.email).map(u => [u.email, u]));
  const byName = new Map();
  for (const u of users.filter(u => u.active)) { const k = anyOrder(u.full_name); byName.set(k, byName.has(k) ? null : u); }

  const rows = [], bad = [], seen = new Set();
  sheet.rows.slice(h + 1).forEach((r, i) => {
    const g = k => (idx[k] === undefined ? "" : clean(r[idx[k]]));
    const line = h + i + 2;
    let first = g("first"), last = g("last");
    let name = first || last ? `${first} ${last}`.trim() : g("name");
    if (!first && !last && /,/.test(name)) { const [l, f] = name.split(",").map(x => x.trim()); name = `${f} ${l}`.trim(); }
    const email = g("email").toLowerCase();
    if (!name && !email) return;                              // blank line
    if (!/\S+\s+\S+/.test(name)) return bad.push({ row: line, why: "needs a first and last name" });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad.push({ row: line, name, why: `email "${email || "(blank)"}"` });
    if (seen.has(email)) return bad.push({ row: line, name, why: "same email as an earlier row" });
    seen.add(email);
    const sh = patternOf(g("shift"));
    if (sh.bad) return bad.push({ row: line, name, why: `shift "${g("shift")}" (use A, B, C, Comms A–D or Admin)` });
    let div = null;
    if (g("division")) { div = divByName.get(g("division").toLowerCase()); if (!div) return bad.push({ row: line, name, why: `division "${g("division")}" isn't one of yours` }); }
    else if (sh.kind) div = divByName.get(DEFAULT_DIVISION[sh.kind].toLowerCase()) || null;
    const want = { name: clean(name, 120), email, pattern: sh.pattern, divisionId: div?.id || null, division: div?.name || "",
      emp: g("emp").slice(0, 40), title: g("title").slice(0, 80), station: g("station").slice(0, 40), phone: g("phone").slice(0, 40) };
    // An "Employee" column that holds names isn't an employee number
    if (want.emp && !/\d/.test(want.emp)) want.emp = "";
    let u = byEmail.get(email);
    let note = "";
    if (!u) { const m = byName.get(anyOrder(want.name)); if (m && !m.email) u = m; else if (m && m.email) note = `${m.full_name} is already here with ${m.email}; this adds a second person`; }
    if (!u) { rows.push({ row: line, status: "new", ...want, note }); return; }
    const changes = [];
    if (!u.active) changes.push("reactivate");
    if (!u.email) changes.push("email");
    if (want.pattern !== null && want.pattern !== u.work_pattern) changes.push("shift");
    if (want.divisionId && want.divisionId !== u.division_id) changes.push("division");
    for (const [k, col] of [["emp", "emp"], ["title", "title"], ["station", "station"], ["phone", "phone"]]) if (want[k] && want[k] !== u[col]) changes.push(k === "emp" ? "employee #" : k === "title" ? "job title" : k);
    rows.push({ row: line, status: changes.length ? "update" : "same", userId: u.id, hasPassword: u.has_pw, changes, ...want });
  });

  const count = s => rows.filter(r => r.status === s).length;
  const summary = { sheet: sheet.name, rows: rows.length, new: count("new"), update: count("update"), same: count("same"),
    bad: bad.slice(0, 50), badCount: bad.length, people: rows.slice(0, 400).map(r => ({ row: r.row, status: r.status, name: r.name, email: r.email,
      pattern: r.pattern || "", division: r.division, changes: r.changes || [], note: r.note || "", hasPassword: !!r.hasPassword })),
    columns: Object.keys(idx) };
  if (b.preview) return { preview: summary };

  const created = [];
  await tx(async c => {
    const fallbackDiv = divByName.get("administration")?.id || divs[0].id;
    for (const r of rows) {
      if (r.status === "new") {
        const id = (await c.query(`INSERT INTO users (full_name, division_id, role, email, account_status, work_pattern, employee_number, job_title, station, phone)
            VALUES ($1, $2, 'user', $3, 'approved', $4, NULLIF($5, ''), NULLIF($6, ''), NULLIF($7, ''), NULLIF($8, '')) RETURNING id`,
          [r.name, r.divisionId || fallbackDiv, r.email, r.pattern || "", r.emp, r.title, r.station, r.phone])).rows[0].id;
        created.push({ id, name: r.name, email: r.email });
      } else if (r.status === "update") {
        await c.query(`UPDATE users SET active = true,
            email = COALESCE(email, $2),
            work_pattern = COALESCE($3, work_pattern),
            division_id = COALESCE($4, division_id),
            employee_number = COALESCE(NULLIF($5, ''), employee_number), job_title = COALESCE(NULLIF($6, ''), job_title),
            station = COALESCE(NULLIF($7, ''), station), phone = COALESCE(NULLIF($8, ''), phone)
          WHERE id = $1`, [r.userId, r.email, r.pattern, r.divisionId, r.emp, r.title, r.station, r.phone]);
      }
    }
  });
  try { (await import("./access.js")).clearAccessCache(); } catch { /* access cache is optional */ }
  await audit(user, "Imported people", `${b.fileName || "spreadsheet"}: ${created.length} added, ${count("update")} updated, ${count("same")} unchanged, ${bad.length} skipped`);
  // Leave picks / other rosters link by employee # or name now that the accounts exist
  import("./leave.js").then(async m => { for (const p of created) await m.accountReady?.(p.id); }).catch(() => {});

  let invited = 0, inviteError = "";
  if (b.sendLinks && created.length) {
    const { mailConfigured, sendMail } = await import("./mail.js");
    if (!mailConfigured()) inviteError = "Email isn't set up on this server, so no links were sent. People can request an account with the same email instead.";
    else {
      const base = String(process.env.PUBLIC_URL || "").replace(/\/+$/, "");
      for (const p of created) {
        const token = crypto.randomBytes(32).toString("base64url");
        await pool.query("INSERT INTO password_resets (token_hash, user_id, expires_at, ip) VALUES ($1, $2, now() + make_interval(days => $3), $4)",
          [sha256(token), p.id, INVITE_DAYS, "import"]);
        try {
          await sendMail({ to: p.email, subject: `Your ${brand().app} account is ready`,
            text: `Hello ${p.name},\n\nAn account has been made for you in ${brand().app}. Open this link within ${INVITE_DAYS} days to choose your password and sign in:\n\n${base}/reset-password?token=${token}\n\nThe link works once. After that, sign in at ${base || "the usual address"} with this email address.\n\n${brand().app}` });
          invited++;
        } catch (e) { inviteError = `Some invitations couldn't be sent: ${e.message}`.slice(0, 300); }
      }
      await audit(user, "Emailed account invitations", `${invited} of ${created.length}`);
    }
  }
  return { imported: { ...summary, added: created.length, invited, inviteError } };
}
