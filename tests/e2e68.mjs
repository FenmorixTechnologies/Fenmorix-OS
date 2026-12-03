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

// FireWorks report names: a known report dropped on the wrong import is refused with where it goes
const xlsxName = n => `Rep_${n}.xlsx`;
r = await api("/api/pial/import/roster", { fileName: xlsxName("PIAL_Certification_Hours_With_Overflows"), text: csv([["Name", "Rank"], ["Pike Jordan", "Captain"]]), preview: true });
check("the certification-hours summary can't be dropped on the roster import", r.s === 400 && /Certification Hours Detailed/.test(r.j.error), JSON.stringify(r.j));
r = await api("/api/pial/import/training", { fileName: xlsxName("PIAL_Departmental_Roster_By_Grading_Year"), text: csv(roster), preview: true });
check("the roster report dropped on training hours says it goes in Membership roster", r.s === 400 && /Membership roster/.test(r.j.error), JSON.stringify(r.j));
r = await api("/api/pial/import/roster", { fileName: xlsxName("PIAL_Departmental_Roster_By_Grading_Year"), text: csv(roster), preview: true });
check("the right report on the right import goes through", r.s === 200 && r.j.rows === 2, JSON.stringify(r.j));

// Test history with its Test1-3 columns empty (as FireWorks exports them today): a clear message
const hist = [["Item", "Description", "Serial #", "Test1", "Test2", "Test3"], ["PUMP H3724", "040P", "97024", "", "", ""], ["PUMP H3721", "048P", "048P", "", "", ""]];
r = await api("/api/pial/import/tests", { fileName: xlsxName("PIAL_Pump_Test_History"), text: csv(hist), preview: true });
check("pump test history with no dates: says the test dates are missing", r.s === 400 && /no test dates/.test(r.j.error), JSON.stringify(r.j));
const hist2 = [["Item", "Description", "Serial #", "Test1", "Test2", "Test3"], ["LADDER H3721", "048LA-77", "x", `${year - 2}-05-01`, `${year - 1}-05-01`, `${year}-05-01`], ["SCBA Cylinder", "CY001", "y", `${year}-01-01`, "", ""]];
r = await api("/api/pial/import/tests", { fileName: xlsxName("PIAL_Ladder_Test_History"), text: csv(hist2), preview: true });
check("ladder test history with dates: 3 aerial tests, SCBA cylinders left out", r.s === 200 && r.j.rows === 3 && r.j.sample.every(x => x.kind === "aerial"), JSON.stringify(r.j).slice(0, 300));

// Pre-plan history -> 580-H per building; refused by Fire Prevention
const pp = [["Property #", "Address", "Property Description", "Fire District", "Date1", "Inspector1", "Date2", "Inspector2", "Date3", "Inspector3"],
  ["1", "1 Main St", "Store", "St. George Fire", `${year}-03-01`, "A", `${year - 1}-03-01`, "A", `${year - 2}-03-01`, "A"],     // yearly: 1
  ["2", "2 Main St", "Office", "St. George Fire", `${year}-04-01`, "A", `${year - 2}-04-01`, "A", `${year - 4}-04-01`, "A"],     // every 2 years: .83
  ["3", "3 Main St", "Bank", "St. George Fire", "", "", "", "", "", ""],                                                         // never: 0
  ["4", "9 Far Rd", "Shop", "Other Town FD", `${year}-01-01`, "A", "", "", "", ""]];                                            // other district: left out
r = await api("/api/pial/import/preplans", { fileName: xlsxName("PIAL_Pre_Plan_History"), text: csv(pp) });
check("pre-plan history imports", r.s === 200 && r.j.rows === 4, JSON.stringify(r.j));
const h = await item("t580h");
check("580-H = average factor per building in the counted districts: (1 + .83 + 0) / 3", Math.abs(h.pct - (1 + 0.83) / 3) < 0.005 && h.method === "pre-plan report" && /other districts left out/.test(h.detail.join(" ")), `${h.pct} ${h.detail.join(" | ")}`);
r = await api("/api/fireprev/import", { fileName: xlsxName("PIAL_Pre_Plan_History"), data: Buffer.from(csv(pp)).toString("base64"), preview: true });
check("Fire Prevention refuses the pre-plan report", r.s === 400 && /Pre-incident plans/.test(r.j.error), JSON.stringify(r.j));
// FireWorks' export today: thousands of buildings, one date -> not used, previous estimate kept, warning
const sparse = [pp[0], ...Array.from({ length: 30 }, (_, i) => [String(100 + i), "x", "y", "St. George Fire", i === 0 ? `${year}-02-02` : "", "", "", "", "", ""])];
await api("/api/pial/import/preplans", { fileName: xlsxName("PIAL_Pre_Plan_History"), text: csv(sparse) });
const h2 = await item("t580h");
check("a pre-plan report with dates for almost no buildings isn't used (says so)", h2.method !== "pre-plan report" && h2.warn.some(w => /only 1 with a pre-plan date/.test(w)), `${h2.method} ${h2.warn.join(" | ")}`);

// Training › Import from FireWorks: PIAL Certification Hours Detailed works there too (last-first names find the account),
// and the certification progress report says where it goes
const TH = [["Name", "Certification", "Subject", "Date", "Title", "ActualTimeSpent", "CertificationHours", "Counts Towards Certification"],
  ["Admin Mike", "01 PIAL - Firefighter/Operator", "Company", `${year}-02-03 08:00:00`, "Hose Lays", 2.5, 3, "Yes"],
  ["Admin Mike", "01 PIAL - Firefighter/Operator", "Officer", `${year}-03-03 08:00:00`, "Fire Officer II (In-Person) Class", 186, 186, "Yes"],
  ["Admin Mike", "01 PIAL - Firefighter/Operator", "Company", `${year}-02-04 08:00:00`, "Not counted", 2, 2, "No"]];
r = await api("/api/training/import", { fileName: "Rep_PIAL_Certification_Hours_Detailed.csv", data: Buffer.from(csv(TH)).toString("base64"), preview: true });
check("Training import reads PIAL Certification Hours Detailed (credited hours, multi-day class, 'No' lines left out)",
  r.s === 200 && r.j.preview.rows === 2 && r.j.preview.hours === 189 && r.j.preview.unmatchedCount === 0, JSON.stringify(r.j).slice(0, 400));
r = await api("/api/training/import", { fileName: xlsxName("PIAL_Training_Certification_Progress"), data: Buffer.from(csv([["StaffName", "CertificateName"], ["Admin Mike", "FF II"]])).toString("base64"), preview: true });
check("Training import sends the certification progress report to PIAL › Imports › Certifications", r.s === 400 && /PIAL › Imports › Certifications/.test(r.j.error), JSON.stringify(r.j));
// People without an account yet: listed in Training with their hours (roster names + FireWorks names), opened by name
const TL = [["Name", "Certification", "Subject", "Date", "Title", "CertificationHours", "Counts Towards Certification"],
  ["Lane Casey", "01 PIAL - Firefighter/Operator", "Company", `${year}-08-03 08:00:00`, "Ladders", 4, "Yes"]];
r = await api("/api/training/import", { fileName: "Rep_PIAL_Certification_Hours_Detailed.csv", data: Buffer.from(csv(TL)).toString("base64") });
check("training for someone with no account imports", r.s === 200, JSON.stringify(r.j).slice(0, 200));
const tw = (await api("/api/training")).j;
const casey = tw.people.find(x => /casey/i.test(x.name)), jordan = tw.people.find(x => /jordan/i.test(x.name));
check("Training lists people with no account: hours by name, roster members with none (once each)",
  casey && casey.noAccount && casey.totalHours === 4 && jordan && jordan.noAccount && jordan.title === "Firefighter" && tw.people.filter(x => /casey/i.test(x.name)).length === 1,
  JSON.stringify(tw.people.map(x => [x.name, x.noAccount, x.totalHours, x.title])));
const pv = (await api(`/api/training/person?name=${encodeURIComponent("Casey Lane")}&year=${year}`)).j;
check("opening a person with no account by the roster's name order shows the FireWorks hours", pv.person.noAccount && pv.records.length === 1 && pv.totalHours === 4, JSON.stringify(pv).slice(0, 300));
// The state courses (ethics, harassment, cybersecurity) are in Personnel Incident and Training Records, mixed with incident runs and
// apparatus lines; FireWorks shows the harassment assignment as 3,113 hours. The Ladders class is also in Cert Hours Detailed (above).
const PR = [["Name", "Rank", "Date", "RecordType", "Record", "Internal Incident #", "AdditionalInfo", "Subject", "SubSubject", "Hours", "TotalHours"],
  ["Engine 653", "", `${year}-08-20 09:00:00`, "Training/Activities", "Wildland and Ground Cover Fires", "", "Assignment", "Fire", "Company", 3, 3],
  ["Casey Lane", "21 Firefighter", `${year}-01-01 00:00:00`, "Incident", "Incident #: 1 / CAD#: 2", "241041", "123 Main St", "Technical", "571 Standby", 0.35, 3000],
  ["Casey Lane", "21 Firefighter", `${year}-01-22 06:00:00`, "Training/Activities", "Preventing Sexual Harassment For All Employees", "", "Assignment", "Administration", "Compliance", 3113, 3000],
  ["Casey Lane", "21 Firefighter", `${year}-02-28 08:29:00`, "Training/Activities", "Louisiana Ethics Training", "", "Assignment", "Administration", "Compliance", 1, 3000],
  ["Casey Lane", "21 Firefighter", `${year}-05-19 08:00:00`, "Training/Activities", "Cybersecurity Training", "", "Assignment", "Administration", "Compliance", 1, 3000],
  ["Casey Lane", "21 Firefighter", `${year}-08-03 08:00:00`, "Training/Activities", "Ladders", "", "Assignment", "Fire", "Company", 4, 3000]];
const prName = "Rep_Personnel_Incident_and_Training_Records.csv", prData = Buffer.from(csv(PR)).toString("base64");
r = await api("/api/training/import", { fileName: prName, data: prData, preview: true });
check("Personnel Incident and Training Records: incident runs and apparatus left out, 3,113-hour line kept as a completion, class already in from Cert Hours Detailed not doubled",
  r.s === 200 && r.j.preview.notTraining === 2 && r.j.preview.impossible === 1 && r.j.preview.newRows === 3 && r.j.preview.hours === 2 && r.j.preview.duplicates === 1, JSON.stringify(r.j).slice(0, 500));
r = await api("/api/training/import", { fileName: prName, data: prData });
const pc = (await api(`/api/training/person?name=${encodeURIComponent("Lane Casey")}&year=${year}`)).j;
const st = Object.fromEntries((pc.requirements || []).filter(q => q.group === "State").map(q => [q.id, q]));
check("the state ethics, harassment and cybersecurity courses show as done (harassment despite FireWorks' 3,113 hours)",
  ["la-ethics", "la-harassment", "la-cyber"].every(k => st[k] && st[k].missing === 0) && pc.totalHours === 6, JSON.stringify({ st, total: pc.totalHours }).slice(0, 500));
check("the class titles come in from the Record column", pc.records.some(x => /Louisiana Ethics/.test(x.topic)), JSON.stringify(pc.records).slice(0, 300));
// The other order: Personnel records first, then Cert Hours Detailed for the same class replaces the plain row (keeps its subject)
const P2 = [PR[0], ["Casey Lane", "21 Firefighter", `${year}-09-09 08:00:00`, "Training/Activities", "Search and Rescue", "", "Assignment", "Fire", "Company", 2, 3000]];
await api("/api/training/import", { fileName: prName, data: Buffer.from(csv(P2)).toString("base64") });
const C2 = [TL[0], ["Lane Casey", "01 PIAL - Firefighter/Operator", "Company", `${year}-09-09 08:00:00`, "Search and Rescue", 2, "Yes"]];
r = await api("/api/training/import", { fileName: "Rep_PIAL_Certification_Hours_Detailed.csv", data: Buffer.from(csv(C2)).toString("base64") });
const pc2 = (await api(`/api/training/person?name=${encodeURIComponent("Lane Casey")}&year=${year}`)).j;
const sr = pc2.records.filter(x => /Search and Rescue/.test(x.topic));
check("Cert Hours Detailed after Personnel records: the class is replaced, not doubled, and keeps the PIAL certification",
  r.j.imported?.replaces === 1 && sr.length === 1 && /PIAL/.test(sr[0].certification) && pc2.totalHours === 8, JSON.stringify({ imp: r.j.imported?.replaces, sr, t: pc2.totalHours }).slice(0, 400));
// PIAL tracker reading the Training section: records matched to the PIAL roster by name (no accounts needed)
await api("/api/pial/settings", { trainingSource: "nexus" });
const pn = (await api("/api/pial")).j;
const src = pn.sources.find(x => x.key === "training");
check("PIAL training from the Training section counts people with no account (matched to the FireWorks roster by name)",
  src.on && /training records/.test(src.status) && pn.training > 0, `${src.status} ${pn.training}`);
await api("/api/pial/settings", { trainingSource: "pial" });
console.log(results.join("\n")); console.log(`${results.filter(x => x.startsWith("PASS")).length}/${results.length} passed`);
await browser.close(); process.exit(0);
