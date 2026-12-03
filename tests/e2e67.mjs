// PIAL: FireWorks report layouts import as they are (made-up people and calls; same columns as SGFD's exports, 12/2026).
// Roster = "PIAL Departmental Roster (By Grading Year)", training = "PIAL Certification Hours Detailed",
// fires = "PIAL 1710 Report Detailed" + "PIAL - Alarm Response - Non Working Fires".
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
const csv = rows => rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
const imp = async (kind, rows, preview) => api(`/api/pial/import/${kind}`, { fileName: `${kind}.csv`, text: csv(rows), preview });

// Roster: Last / First / Middle, Recruit Date, Separation Date, Employment Status, ISO Driver Operator, BC (Officer), New Driver
const roster = [["PIAL Departmental Roster (By Grading Year)"],
  ["Last Name", "First Name", "Middle Name", "Recruit Date", "Separation Date", "Shift", "Rank", "Employment Status", "Assignment Date", "Firefighter", "ISO Driver Operator", "BC (Officer)", "Fire Inspector", "New Recruit", "New Driver"],
  ["Pike", "Jordan", "A", "2015-03-01", "", "A", "10 Captain", "Active Suppression (Full-time)", "2020-01-01", "Yes", "No", "Yes", "No", "No", "No"],
  ["Lane", "Casey", "", "2019-06-01", "", "B", "13 Firefighter/Operator", "Active Suppression (Full-time)", "2021-01-01", "Yes", "Yes", "No", "No", "No", "Yes"],
  ["Stone", "Riley", "", "2010-01-01", "", "O", "05 Chief of Administration", "Active Administration (Full-Time)", "2020-01-01", "No", "No", "No", "No", "No", "No"]];
let r = await imp("roster", roster);
check("roster: FireWorks layout imports", r.s === 200 && r.j.rows === 3, JSON.stringify(r.j));

// Training: "Last First" names, only PIAL certifications, Subject = category, Title = class, CertificationHours = credited hours
const T = ["Name", "Certification", "CertificationStart", "CertificationEnd", "Subject", "HoursNeededforSubject", "Date", "Title", "CalculationType", "MaxHours", "MinHours", "ActualTimeSpent", "CertificationHours", "TimesCompletedForCertification", "TimesAllowedPerCeritification", "Counts Towards Certification"];
const row = (name, cert, subj, date, title, hrs) => [name, cert, `${year}-01-01`, `${year}-12-31`, subj, 0, `${date} 08:00:00`, title, "By Actual Time Spent", 0, 0, hrs, hrs, 1, 99999999, "Yes"];
const training = [T,
  row("Pike Jordan", "01 PIAL - Firefighter/Operator", "Company ", `${year}-02-03`, "Hose Lays", 3),
  row("Pike Jordan", "02 PIAL - Officer", "Company ", `${year}-02-03`, "Hose Lays", 3),                 // same class under the officer certification: once
  row("Pike Jordan", "01 PIAL - Firefighter/Operator", "Facility (Drills)", `${year}-02-03`, "Hose Lays", 3),
  row("Pike Jordan", "02 PIAL - Officer", "Officer", `${year}-03-10`, "Fire Officer III (In-Person) Class", 40),
  row("Pike Jordan", "11 PIAL - CRR (Investigator - Cause) ", "Investigator", `${year}-04-01`, "Cause and Origin", 8),   // CRR: not 580 training
  row("Lane Casey", "Communications Officer", "Communications", `${year}-04-02`, "Radio Procedures", 2),              // not PIAL
  row("Lane Casey", "01 PIAL - Firefighter/Operator", "Driver", `${year}-05-05`, "Emergency Vehicle Operations", 4),
  row("Lane Casey", "01 PIAL - Firefighter/Operator", "Hazmat ", `${year}-05-06`, "Hazmat Refresher", 2)];
r = await imp("training", training, true);
check("training preview: PIAL lines only, a class credited twice counted once", r.s === 200 && r.j.rows === 5 && /2 line\(s\) for certifications/.test(r.j.info) && /1 class\(es\) credited to two/.test(r.j.info), JSON.stringify(r.j).slice(0, 400));
check("training: Subject is the category, Title the class", r.j.sample.some(x => x.source_category === "Facility (Drills)" && x.course === "Hose Lays" && x.at_facility), JSON.stringify(r.j.sample[1]));
r = await imp("training", training);
check("training: a 40-hour class is accepted", r.s === 200 && r.j.rows === 5, JSON.stringify(r.j));
const tr = (await api("/api/pial/training")).j;
const pike = tr.rows.find(x => x.name === "Jordan Pike"), lane = tr.rows.find(x => x.name === "Casey Lane");
check("names match whatever the order (Last First in training, First Last in the roster)", !!pike && !!lane && pike.total > 0 && lane.total > 0, JSON.stringify(tr.unknownMembers || []));
check("Facility (Drills) adds facility hours, not more company hours", pike.facility === 3 && pike.company === 3, JSON.stringify(pike));
check("officer, driver and hazmat hours land in their categories", pike.officerHrs === 40 && lane.driverHrs === 4 && lane.hazmat === 2, JSON.stringify({ pike, lane }));
check("roster flags: officer from BC (Officer), driver + new driver, administration not suppression",
  pike.officer && lane.driver && lane.newDriver && !tr.rows.some(x => x.name === "Riley Stone"), JSON.stringify(tr.rows.map(x => [x.name, x.officer, x.driver, x.newDriver])));

// Fires: the 1710 report (times, incident and CAD event types), then the Alarm Response list (Comm/Res) fills in without erasing
const F = ["FDID", "IncidentNumber", "Cadnumber", "InternalIncident#", "IncidentDate", "Shift", "IncidentType", "IncidentTypeName", "CadEventType", "First Supp Response Time", "FirstSuppGoalMet", "Full Assign Response Time", "FullAssignGoalMet", "District", "Zone", "Box", "Neighborhood", "City", "Address", "AlarmTime", "First Engine Arrival", "Full Alarm Assign"];
const fire = (n, type, ev, first, full) => ["99999", n, `C${n}`, "1", `${year}-06-0${n % 9 + 1}`, "A", type, "x", ev, first, "", full, "", "", "", "", "", "", "", `${year}-06-0${n % 9 + 1} 10:1${n % 10}:00`, "", ""];
const fires = [F, fire(1, "111", "Working Structure Fire", 200, 400), fire(2, "111", "Structure Fire", 300, 500), fire(3, "111", "Structure Fire", 350, 600),
  fire(4, "111", "Structure Fire", 250, 450), fire(5, "111", "Working Structure Fire", 310, 540), fire(6, "730", "Commercial Alarm", 900, 1000),
  fire(7, "740", "Residential Alarms", 100, 200)];
r = await imp("fires", fires);
check("1710 report imports", r.s === 200 && r.j.rows === 7, JSON.stringify(r.j));
const NW = [["FDID", "Date", "Alarm Time", "Incident Number", "CAD Number", "Internal Incident #", "Type (Comm or Res)", "On-Call/Volunteer", "Units"],
  ...[1, 2, 3, 4, 5, 6, 7].map(n => ["99999", `${year}-06-0${n % 9 + 1}`, `10:1${n % 10}:00`, n, `C${n}`, "1", n % 2 ? "Comm" : "Res", "", "EG1"])];
r = await imp("fires", NW);
check("Alarm Response list imports", r.s === 200 && r.j.rows === 7, JSON.stringify(r.j));
const fi = (await api("/api/pial/fires")).j;
const one = fi.fires.find(x => String(x.incident) === "1");
check("second file kept the first file's times, types and working flag, and added Comm/Res", one && one.first_engine_s === 200 && one.working && one.type === "C" && one.incident_type === "111" && one.nature === "Working Structure Fire", JSON.stringify(one));
check("working = CAD event type Working Structure Fire", fi.sheetStats.working === 2 && fi.sheetStats.nonWorking === 5, JSON.stringify(fi.sheetStats));
check("561 counts incident type 111 only: 4 of 5 first engine ≤ 320 s, 4 of 5 full ≤ 560 s", fi.stats.firstEngine === 5 && fi.stats.p320 === 80 && fi.stats.p560 === 80, JSON.stringify(fi.stats));
check("responders stay 'not recorded' when the files have none", fi.stats.avgResponders === null, String(fi.stats.avgResponders));
await api("/api/pial/settings", { deployTypes: "111, 73*" });
const f2 = (await api("/api/pial/fires")).j;
check("the incident types for 561 are a setting", f2.stats.firstEngine === 6, JSON.stringify(f2.stats));

console.log(results.join("\n")); console.log(`${results.filter(x => x.startsWith("PASS")).length}/${results.length} passed`);
await browser.close(); process.exit(0);
