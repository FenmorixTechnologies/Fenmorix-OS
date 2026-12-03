// PIAL by the 2021 Louisiana Addendum + 2012 FSRS (12/2026): 571 personnel from the staffing / scheduled-event reports, training
// targets prorated for part-year members, the 580A training library bonus. Made-up people and numbers.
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
const year = (await api("/api/pial")).j.settings.year;
await api("/api/pial/settings", { scoreMode: "actual" });
const csv = rows => rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
const imp = (kind, rows, preview) => api(`/api/pial/import/${kind}`, { fileName: `${kind}.csv`, text: csv(rows), preview });
const item = async k => (await api("/api/pial")).j.items.find(i => i.key === k);

// FireWorks' staffing grid: no year in the file; days down, months across; a Month Avg line at the bottom
const M = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const grid = [["ON DUTY STRENGTH", "Day", ...M, "Yearly Average"],
  ["", 1, 40, 44, "", "", "", "", "", "", "", "", "", ""], ["", 2, 44, 44, "", "", "", "", "", "", "", "", "", ""],
  ["", 30, 48, 99, "", "", "", "", "", "", "", "", "", ""],               // Feb 30 doesn't exist: left out
  ["Month Avg", "", 44, 44, "", "", "", "", "", "", "", "", "", "Total Avg for Date Range: 44"]];
let r = await imp("staffing", grid, true);
check("staffing grid preview: graded year used, Feb 30 and the average line left out", r.s === 200 && r.j.rows === 5 && new RegExp(`taken as ${year}`).test(r.j.info) && /average on duty 44/.test(r.j.info), JSON.stringify(r.j).slice(0, 400));
r = await imp("staffing", grid);
check("staffing imports", r.s === 200 && r.j.rows === 5, JSON.stringify(r.j));

const events = [["Title", "Date", "Length", "# of Firefighters off-duty/Volunteer", "TotalHours"],
  ["Pump Operations", `${year}-02-06 08:00:00`, 12, 36.5, 438], ["Fire Behavior", `${year}-03-10 09:00:00`, 12, 36.5, 438],
  ["Officer II (Pre-Course)", `${year}-04-27 08:00:00`, 596, 1, 596], ["Total Hours", "", "", "", 1472]];
r = await imp("events", events, true);
check("events preview: a 596-hour line is held back, the total line skipped", r.s === 200 && r.j.rows === 3 && /876 hours counted/.test(r.j.info) && /longer than 24 hours/.test(r.j.info), JSON.stringify(r.j).slice(0, 400));
await imp("events", events);

// 571 before any apparatus: asks for companies
let p = await item("f571");
check("571 asks for companies when there are none", /companies/.test(p.detail.join(" ")), p.detail.join(" | "));
await api("/api/pial/items/f571", { inputs: { exclude: 1, offDuty: 2, ee: 8, el: 3, es: 2 } });
p = await item("f571");
// (44 − 1) + 876 / 8,760 + 2 / 2 = 44.1;  2.5 × 44.1 ÷ (8 + 3 + 1) = 9.1875
check("571 = 2.5 × (on duty − IC + events ÷ 8,760 + off-duty ÷ 2) ÷ (EE + EL + ½ ES)", Math.abs(p.credit - 9.188) < 0.01 && p.method === "staffing report", `${p.credit} ${p.method} ${p.detail.join(" | ")}`);
check("571 explains the hours ÷ 8,760 and what one more firefighter is worth", /876 hrs ÷ 8,760 = \+0\.1/.test(p.detail.join(" ")) && /worth 0\.21 points/.test(p.detail.join(" ")), p.detail.join(" | "));
await api("/api/pial/items/f571", { inputs: { onDuty: 80, ee: 2, el: 0, es: 1 } });
p = await item("f571");
check("571 caps at 12 per engine/ladder company and 6 per service company, and can go past 15", Math.abs(p.credit - 2.5 * 30 / 2.5) < 0.01 && p.warn.some(w => /12 per engine/.test(w)), `${p.credit} ${p.warn.join(" | ")}`);
await api("/api/pial/items/f571", { inputs: { exclude: 1, offDuty: 2, ee: 8, el: 3, es: 2 } });

// Training: a full-year member and one hired July 1, both meeting 16 hrs every month they were members
const roster = [["Last Name", "First Name", "Recruit Date", "Separation Date", "Shift", "Rank", "Employment Status", "BC (Officer)", "ISO Driver Operator"],
  ["Pike", "Jordan", "2015-03-01", "", "A", "Firefighter", "Active Suppression (Full-time)", "No", "No"],
  ["Lane", "Casey", `${year}-07-01`, "", "B", "Firefighter", "Active Suppression (Full-time)", "No", "No"]];
await imp("roster", roster);
const T = [["Name", "Certification", "Subject", "Date", "Title", "CertificationHours"]];
for (let m = 1; m <= 12; m++) {
  const d = `${year}-${String(m).padStart(2, "0")}-01 08:00:00`;
  T.push(["Pike Jordan", "01 PIAL - Firefighter/Operator", "Company", d, "Hose Lays", 20]);   // 4 over each month: never carried
  if (m >= 7) T.push(["Lane Casey", "01 PIAL - Firefighter/Operator", "Company", d, "Hose Lays", 16]);
}
T.push(["Pike Jordan", "01 PIAL - Firefighter/Operator", "Hazmat", `${year}-03-01 08:00:00`, "Hazmat Refresher", 6]);
T.push(["Lane Casey", "01 PIAL - Firefighter/Operator", "Hazmat", `${year}-08-01 08:00:00`, "Hazmat Refresher", 3]);
r = await imp("training", T);
check("training imports", r.s === 200, JSON.stringify(r.j));
const tr = (await api("/api/pial/training")).j;
const lane = tr.rows.find(x => x.name === "Casey Lane"), pike = tr.rows.find(x => x.name === "Jordan Pike");
check("a member hired July 1 is on the roster for about half the year", lane && lane.partYear && Math.abs(lane.share - 0.504) < 0.01 && !pike.partYear, JSON.stringify({ lane, pike }).slice(0, 300));
check("company hours over 16 in a month are not credited (Pike 240 entered, 192 credited)", pike.companyCredited === 192, String(pike.companyCredited));
const b = await item("t580b");
check("company training: the part-year member is held to his months, not 192 hrs (≈100%, was 75%)", b.pct > 0.99 && /part of the graded year/.test(b.detail.join(" ")) && /never cover another/.test(b.detail.join(" ")), `${b.pct} ${b.detail.join(" | ")}`);
const hz = await item("t580f");
check("hazmat: 3 hrs for half a year counts like 6 for a whole year", hz.pct > 0.99, String(hz.pct));

// 580A: library / aids / cutaways add up to 4 of the 35
await api("/api/pial/items/t580a", { inputs: { facilities: { tower: true, acres2: true, library: "full", video: true } } });
const fa = await item("t580a");
check("580A: drill tower 10 + area 8 + full library 2 + DVD/TV 0.5 = 20.5 of 35", /= 20\.5 of 35/.test(fa.detail.join(" ")), fa.detail.join(" | "));
await api("/api/pial/items/t580a", { inputs: { facilities: { fireBuilding: true, tower: true, acres2: true, library: "full", video: true, projector: true, pumpCut: true, hydrantCut: true } } });
const fb = await item("t580a");
check("580A never goes over 35", /= 35 of 35/.test(fb.detail.join(" ")), fb.detail.join(" | "));

console.log(results.join("\n")); console.log(`${results.filter(x => x.startsWith("PASS")).length}/${results.length} passed`);
await browser.close(); process.exit(0);
