// Bulk people import (12/2026): First/Last/Email/Shift spreadsheet -> accounts with no password; requesting an account with the same
// email claims the imported person (records stay attached). Made-up people.
import { chromium } from "/opt/npm-tools/node_modules/playwright/index.mjs";

const BASE = "http://localhost:3077";
const results = [];
const check = (name, ok, extra = "") => results.push(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`);
const PW = "Correct horse battery";
const browser = await chromium.launch({ executablePath: "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome" });
const page = await browser.newPage();
const api = (path, body) => page.evaluate(async ([path, body]) => {
  const r = await fetch(path, body ? { method: "POST", headers: { "content-type": "application/json", "x-sgfd": "1" }, body: JSON.stringify(body) } : {});
  return { s: r.status, j: await r.json().catch(() => null) };
}, [path, body]);
process.on("unhandledRejection", e => { console.log(results.join("\n")); console.log("ERR", e.message.split("\n")[0]); process.exit(1); });
await page.goto(BASE);
await api("/api/auth/first-run", { name: "Mike Admin", email: "mike@sgfd.org", password: PW });
await api("/api/auth/login", { email: "mike@sgfd.org", password: PW });
const csv = rows => rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
const b64 = rows => Buffer.from(csv(rows)).toString("base64");

const sheet = [["First Name", "Last Name", "Email", "Shift", "Employee #", "Rank"],
  ["Casey", "Lane", "casey.lane@example.org", "B", "1042", "Firefighter"],
  ["Robin", "Hale", "robin.hale@example.org", "Comms C", "", "Telecommunicator"],
  ["Pat", "Ortiz", "pat.ortiz@example.org", "Admin", "", "Office Manager"],
  ["Sam", "Reed", "SAM.REED@example.org", "a shift", "", ""],
  ["No", "Email", "", "A", "", ""],
  ["Odd", "Shift", "odd@example.org", "Night", "", ""],
  ["Twice", "Over", "casey.lane@example.org", "A", "", ""],
  ["Mike", "Admin", "mike@sgfd.org", "Admin", "", ""]];
let r = await api("/api/auth/import-users", { fileName: "people.csv", data: b64(sheet), preview: true });
const p = r.j?.preview;
check("preview: 4 new, 1 update (existing admin), 3 rows skipped with reasons", r.s === 200 && p.new === 4 && p.update === 1 && p.badCount === 3
  && p.bad.some(b => /email/.test(b.why)) && p.bad.some(b => /shift "Night"/.test(b.why)) && p.bad.some(b => /earlier row/.test(b.why)), JSON.stringify(p).slice(0, 600));
const by = Object.fromEntries((p?.people || []).map(x => [x.name, x]));
check("shifts map to patterns and divisions", by["Casey Lane"]?.pattern === "fire:B" && by["Casey Lane"]?.division === "Suppression"
  && by["Robin Hale"]?.pattern === "comms:C" && by["Robin Hale"]?.division === "Communications" && by["Pat Ortiz"]?.pattern === "weekdays"
  && by["Pat Ortiz"]?.division === "Administration" && by["Sam Reed"]?.pattern === "fire:A", JSON.stringify(by).slice(0, 500));
r = await api("/api/auth/import-users", { fileName: "people.csv", data: b64(sheet) });
check("import adds 4", r.s === 200 && r.j.imported.added === 4, JSON.stringify(r.j).slice(0, 300));
const acc = (await api("/api/auth/accounts")).j.accounts;
const casey = acc.find(a => a.email === "casey.lane@example.org");
check("imported people are on the roster with no sign-in yet", casey && casey.status === "approved" && !casey.hasPassword && casey.jobTitle === "Firefighter", JSON.stringify(casey));
check("email stored lowercase", acc.some(a => a.email === "sam.reed@example.org"));
r = await api("/api/auth/import-users", { fileName: "people.csv", data: b64(sheet), preview: true });
check("importing the same file again changes nothing", r.j.preview.new === 0 && r.j.preview.update === 0, JSON.stringify(r.j.preview).slice(0, 200));
r = await api("/api/auth/import-users", { fileName: "people.csv", data: b64([["Name", "Email", "Shift"], ["Lane, Casey", "casey.lane@example.org", "C"]]), preview: true });
check("a later file updates the shift (Last, First names too)", r.j.preview.update === 1 && r.j.preview.people[0].changes.includes("shift"), JSON.stringify(r.j.preview).slice(0, 300));
r = await api("/api/auth/import-users", { fileName: "people.csv", data: b64([["Who", "What"], ["x", "y"]]), preview: true });
check("a file without the columns says which ones it needs", r.s === 400 && /First name/.test(r.j.error), JSON.stringify(r.j));

// Casey requests an account with the same email: the imported person is claimed, not duplicated
await api("/api/auth/logout", {});
r = await api("/api/auth/signup", { firstName: "Casey", lastName: "Lane", email: "casey.lane@example.org", password: "Ladder truck 42!", division: "Suppression" });
check("sign-up with an imported email is accepted", r.s === 200, JSON.stringify(r.j));
await api("/api/auth/login", { email: "mike@sgfd.org", password: PW });
const acc2 = (await api("/api/auth/accounts")).j.accounts.filter(a => a.email === "casey.lane@example.org");
check("the request lands on the imported account (one person, marked as claimed)", acc2.length === 1 && acc2[0].status === "pending" && acc2[0].claimedExisting && acc2[0].id === casey.id, JSON.stringify(acc2));

// The UI card
await page.goto(BASE);
const ok = await page.evaluate(async () => (await fetch("/api/auth/me")).ok);
check("signed in for the UI check", ok);
console.log(results.join("\n")); console.log(`${results.filter(x => x.startsWith("PASS")).length}/${results.length} passed`);
await browser.close(); process.exit(0);
