// Rooms & drill fields by organization (12/2026): sections per department, shared booking, the facility form's room choices follow the list.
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

let r = await api("/api/bookings/rooms");
check("old flat list shows as one section named after this install", r.s === 200 && r.j.groups.length === 1 && r.j.groups[0].name === "SGFD" && r.j.rooms.includes("Drill Field"), JSON.stringify(r.j.groups).slice(0, 200));
const sg = r.j.groups[0].rooms;
r = await api("/api/bookings/rooms", { groups: [{ name: "SGFD", rooms: sg }, { name: "CFD", rooms: ["Drill Field"] }] });
check("a room name already used in another section is refused with a suggestion", r.s === 400 && /CFD Drill Field/.test(r.j.error), JSON.stringify(r.j));
r = await api("/api/bookings/rooms", { groups: [{ name: "SGFD", rooms: sg }, { name: "CFD", rooms: ["CFD Classroom 1", "CFD Drill Field"] }] });
check("SGFD and CFD sections saved", r.s === 200 && r.j.groups.length === 2 && r.j.rooms.includes("CFD Drill Field"), JSON.stringify(r.j).slice(0, 200));
r = await api("/api/bookings", { rooms: ["CFD Drill Field"], from: "2027-03-02", to: "2027-03-02", start: "08:00", end: "12:00", title: "Joint box alarm drill" });
check("a CFD drill field can be booked", r.s === 200, JSON.stringify(r.j));
r = await api("/api/bookings?from=2027-03-01&to=2027-03-07");
const bk = r.j.bookings.find(b => b.title === "Joint box alarm drill");
check("the booking says whose room it is", bk && bk.place === "CFD", JSON.stringify(bk));
const forms = (await api("/api/forms/definitions")).j;
const fac = (forms.definitions || forms.forms || []).find(f => f.key === "facility_request");
const roomsField = fac && fac.fields.find(f => f.key === fac.settings.booking.rooms);
check("the Facility & Resource Request offers both organizations' rooms", roomsField && roomsField.options.includes("CFD Classroom 1") && roomsField.options.includes("Drill Field"), JSON.stringify(roomsField?.options || Object.keys(forms)).slice(0, 300));
// The page
await page.goto(BASE); await page.waitForTimeout(1200);
await page.locator("nav button", { hasText: "Training" }).first().click(); await page.waitForTimeout(800);
await page.getByRole("button", { name: "Rooms & drill fields" }).click(); await page.waitForTimeout(600);
check("Rooms & drill fields page shows both sections", await page.getByLabel("Section 2 name").inputValue() === "CFD");
await page.getByRole("button", { name: "Classroom bookings" }).click(); await page.waitForTimeout(600);
await page.getByLabel("Whose rooms").selectOption("SGFD"); await page.waitForTimeout(300);
const hidden = await page.getByText("Joint box alarm drill").count();
await page.getByLabel("Whose rooms").selectOption("CFD"); await page.waitForTimeout(300);
await page.getByLabel("From").fill("2027-03-01"); await page.waitForTimeout(800);
check("the organization filter hides the other's bookings", hidden === 0 && await page.getByText("Joint box alarm drill").count() === 1);
await page.getByLabel("Whose rooms").selectOption(""); 
console.log(results.join("\n")); console.log(`${results.filter(x => x.startsWith("PASS")).length}/${results.length} passed`);
await browser.close(); process.exit(0);
