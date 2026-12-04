// Admin → Accounts: approve or decline account requests, and give people
// temporary passwords (for a forgotten password, or someone added by hand).
import React, { useEffect, useState } from "react";
import { useListView, ListControls, Pager } from "./ListControls.jsx";

const INK = "#13233F", INK_SOFT = "#4B5565", PAPER = "#F3F5F8", PAPER_RAISED = "#FFFFFF";
const LINE = "#DDE2EA", BRICK = "#C8102E", SAGE = "#2E7D4F", AMBER = "#B26A00";

const card = { background: PAPER_RAISED, border: `1px solid ${LINE}`, borderRadius: 8, padding: "20px 22px", marginBottom: 18 };
const small = { padding: "6px 9px", borderRadius: 6, border: `1px solid ${LINE}`, background: "#fff", fontSize: 13, color: INK, fontFamily: "inherit" };
const btn = kind => ({
  padding: "6px 12px", borderRadius: 6, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
  border: `1px solid ${kind === "primary" ? INK : LINE}`,
  background: kind === "primary" ? INK : "transparent", color: kind === "primary" ? "#FFFFFF" : INK,
});

export async function call(path, body) {
  const res = await fetch(`/api/auth/${path}`, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", "X-SGFD": "1" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Something went wrong (${res.status})`);
  return data;
}

// Pick the extra divisions an approver signs for (beyond their own)
export function SignDivisionsPicker({ divisions, home, value, onChange, label }) {
  const opts = divisions.filter(d => d !== home);
  if (!opts.length) return null;
  const toggle = d => onChange(value.includes(d) ? value.filter(x => x !== d) : [...value, d]);
  return (
    <fieldset style={{ border: "none", padding: 0, margin: "8px 0 0" }}>
      <legend style={{ fontSize: 12, fontWeight: 700, color: INK_SOFT, marginBottom: 4 }}>
        {label || "Also signs for"} <span style={{ fontWeight: 400 }}>(besides {home}; optional)</span>
      </legend>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {opts.map(d => {
          const on = value.includes(d);
          return (
            <label key={d} style={{
              display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12.5, cursor: "pointer",
              padding: "4px 9px", borderRadius: 14, border: `1px solid ${on ? INK : LINE}`,
              background: on ? "#E6ECF5" : "#fff", color: INK, fontWeight: on ? 600 : 400,
            }}>
              <input type="checkbox" checked={on} onChange={() => toggle(d)} style={{ margin: 0 }} />
              {d}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

const when = d => (d ? new Date(d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "—");

// Roles an approver may hand out: masters any; accounts admins only ones without extra access
export const givableRoles = (roles, isMaster) => (roles || []).filter(r => isMaster || !r.profile || r.profile === "basic");

function PendingRow({ a, divisions, roleLabels, jobRoles = [], onDone, canMakeMaster = true }) {
  const [division, setDivision] = useState(a.division);
  const [role, setRole] = useState("user");
  const [jobRole, setJobRole] = useState("");
  const [also, setAlso] = useState([]);
  const signs = role === "approver1" || role === "approver2";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function act(kind) {
    setBusy(true); setError("");
    try {
      if (kind === "approve") await call("approve", { id: a.id, role, division, jobRole, signDivisions: signs ? also.filter(d => d !== division) : [] });
      else await call("reject", { id: a.id });
      onDone(kind === "approve" ? `${a.name} approved as ${jobRole || roleLabels[role]}.` : `${a.name}'s request was declined.`);
    } catch (err) { setError(err.message); setBusy(false); }
  }
  return (
    <div style={{ padding: "10px 0", borderBottom: `1px solid ${LINE}` }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 200px", minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 13.5 }}>{a.name}</div>
          <div style={{ fontSize: 12, color: INK_SOFT }}>
            {a.email} · requested {when(a.signedUpAt)}
            {a.claimedExisting && <span style={{ color: AMBER, fontWeight: 600 }}> · matches someone already on the roster</span>}
            {a.organization && <div style={{ color: INK, fontWeight: 600 }}>From: {a.organization}</div>}
          </div>
        </div>
        <select aria-label={`Division for ${a.name}`} style={small} value={division} onChange={e => setDivision(e.target.value)}>
          {divisions.map(d => <option key={d} value={d}>{d}</option>)}
        </select>
        {jobRoles.length > 0 && <select aria-label={`Job role for ${a.name}`} style={small} value={jobRole} onChange={e => setJobRole(e.target.value)}>
          <option value="">Job role…</option>
          {givableRoles(jobRoles, canMakeMaster).map(r => <option key={r.name} value={r.name}>{r.name}</option>)}
        </select>}
        {Object.keys(roleLabels).filter(k => canMakeMaster || k !== "master").length > 1 && <select aria-label={`Role for ${a.name}`} style={small} value={role} onChange={e => setRole(e.target.value)}>
          {Object.entries(roleLabels).filter(([k]) => canMakeMaster || k !== "master").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>}
        <button style={btn("primary")} disabled={busy} onClick={() => act("approve")}>Approve</button>
        <button style={btn()} disabled={busy} onClick={() => act("reject")}>Decline</button>
      </div>
      {signs && (
        <SignDivisionsPicker divisions={divisions} home={division} value={also} onChange={setAlso} />
      )}
      {error && <div style={{ color: BRICK, fontSize: 12.5, marginTop: 6 }}>{error}</div>}
    </div>
  );
}

function PersonRow({ a, onIssued }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState(a.email);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function resetMfa(unlockOnly) {
    if (!window.confirm(unlockOnly ? `Release ${a.name}'s locked authenticator?` : `Reset ${a.name}'s two-step sign-in? They'll set up their authenticator app again the next time they sign in.`)) return;
    setBusy(true); setError("");
    try { await call("mfa-reset", { userId: a.id, unlockOnly }); onIssued({ name: a.name, mfaReset: unlockOnly ? "released" : "reset" }); }
    catch (err) { setError(err.message); }
    setBusy(false);
  }
  async function issue() {
    setBusy(true); setError("");
    try {
      const r = await call("reset-password", { id: a.id, email });
      onIssued({ name: a.name, email: r.email, password: r.tempPassword });
      setOpen(false);
    } catch (err) { setError(err.message); }
    setBusy(false);
  }
  return (
    <div style={{ padding: "8px 0", borderBottom: `1px solid ${LINE}`, fontSize: 13 }}>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 220px", minWidth: 0 }}>
          <b>{a.name}</b> <span style={{ color: INK_SOFT }}>— {a.email || "no email"}</span>
          <div style={{ fontSize: 12, color: a.hasPassword ? INK_SOFT : AMBER }}>
            {a.hasPassword ? `Last signed in ${when(a.lastLoginAt)}` : "Hasn't set up sign-in yet"}
            {a.mfa && <span style={{ color: a.mfaLocked ? BRICK : INK_SOFT }}> · {a.mfaLocked ? "authenticator locked" : "two-step sign-in on"}</span>}
          </div>
        </div>
        {!open && <button style={btn()} onClick={() => setOpen(true)}>{a.hasPassword ? "Reset password" : "Set up sign-in"}</button>}
        {!open && a.mfaLocked && <button style={btn()} disabled={busy} onClick={() => resetMfa(true)}>Release authenticator</button>}
        {!open && a.mfa && <button style={btn()} disabled={busy} onClick={() => resetMfa(false)}>Reset two-step sign-in</button>}
      </div>
      {open && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8, flexWrap: "wrap" }}>
          <input aria-label={`Email for ${a.name}`} style={{ ...small, flex: "1 1 220px" }} type="email" placeholder="Their work email"
            value={email} onChange={e => setEmail(e.target.value)} />
          <button style={btn("primary")} disabled={busy} onClick={issue}>Create temporary password</button>
          <button style={btn()} onClick={() => setOpen(false)}>Cancel</button>
        </div>
      )}
      {error && <div style={{ color: BRICK, fontSize: 12.5, marginTop: 6 }}>{error}</div>}
    </div>
  );
}

export default function AccountsPanel({ divisions, roleLabels, canMakeMaster = true }) {
  const [accounts, setAccounts] = useState(null);
  const [jobRoles, setJobRoles] = useState([]);
  const [notice, setNotice] = useState("");
  const [issued, setIssued] = useState(null);
  const [error, setError] = useState("");
  const [showAll, setShowAll] = useState(false);

  async function load() {
    try { const r = await call("accounts"); setAccounts(r.accounts); setJobRoles(r.jobRoles || []); }
    catch (err) { setError(err.message); }
  }
  useEffect(() => { load(); }, []);

  const people = (accounts || []).filter(a => a.status === "approved");
  const peopleView = useListView(people, {
    search: a => [a.name, a.email, a.division, roleLabels[a.role]],
    sorts: [
      { key: "name", label: "Name", get: a => a.name, dir: "asc" },
      { key: "last", label: "Last sign-in", get: a => a.lastLoginAt, dir: "desc" },
      { key: "division", label: "Division", get: a => a.division, dir: "asc" },
    ],
    filters: [
      { key: "signin", label: "Sign-in", allLabel: "With or without sign-in", get: a => (a.hasPassword ? "yes" : "no"),
        options: [{ value: "yes", label: "Has a sign-in" }, { value: "no", label: "No sign-in yet" }] },
      { key: "division", label: "Division", get: a => a.division },
    ],
  });

  if (error) return <div style={{ ...card, color: BRICK }}>{error}</div>;
  if (!accounts) return <div style={card}>Loading accounts…</div>;

  const pending = accounts.filter(a => a.status === "pending");

  return (
    <div style={card}>
      <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>Accounts</div>
      <div style={{ fontSize: 12.5, color: INK_SOFT, marginBottom: 12 }}>
        People request an account from the sign-in screen. Approve them here and choose their role.
      </div>

      {notice && (
        <div style={{ background: "#E3F2E8", border: `1px solid ${SAGE}`, color: SAGE, borderRadius: 6, padding: "8px 12px", fontSize: 13, marginBottom: 12, display: "flex", gap: 10, alignItems: "center" }}>
          <span style={{ flex: 1 }}>{notice} They'll appear in the roster below after a refresh.</span>
          <button style={btn()} onClick={() => location.reload()}>Refresh</button>
        </div>
      )}

      {issued?.mfaReset && (
        <div role="status" style={{ background: "#E8F3EC", border: `1px solid ${LINE}`, borderRadius: 6, padding: "10px 12px", fontSize: 13, marginBottom: 12 }}>
          {issued.mfaReset === "released" ? <>The authenticator lock for <b>{issued.name}</b> is released.</> : <>Two-step sign-in for <b>{issued.name}</b> is reset. They'll scan a new code the next time they sign in.</>}
          {" "}<button style={btn()} onClick={() => setIssued(null)}>Done</button>
        </div>
      )}
      {issued && !issued.mfaReset && (
        <div style={{ background: "#FDF0DA", border: `1px solid ${AMBER}`, borderRadius: 6, padding: "10px 12px", fontSize: 13, marginBottom: 12 }}>
          <div style={{ marginBottom: 6 }}>
            Temporary password for <b>{issued.name}</b> ({issued.email}). Give it to them in person or by phone;
            it won't be shown again. They'll pick their own password when they sign in.
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <code style={{ fontSize: 16, fontWeight: 700, background: "#fff", padding: "4px 10px", borderRadius: 5, border: `1px solid ${LINE}` }}>{issued.password}</code>
            <button style={btn()} onClick={() => navigator.clipboard?.writeText(issued.password)}>Copy</button>
            <button style={btn()} onClick={() => setIssued(null)}>Done</button>
          </div>
        </div>
      )}

      <div style={{ fontSize: 12, fontWeight: 700, color: INK_SOFT, textTransform: "uppercase", letterSpacing: 0.4, margin: "6px 0 4px" }}>
        Waiting for approval ({pending.length})
      </div>
      {pending.length === 0 && <div style={{ fontSize: 13, color: "#6B7385", padding: "6px 0 10px" }}>No requests right now.</div>}
      {pending.map(a => (
        <PendingRow key={a.id} a={a} divisions={divisions} roleLabels={roleLabels} jobRoles={jobRoles} canMakeMaster={canMakeMaster}
          onDone={msg => { setNotice(msg); load(); }} />
      ))}

      <div style={{ marginTop: 14 }}>
        <button style={{ background: "none", border: "none", padding: 0, color: INK_SOFT, fontSize: 13, cursor: "pointer", textDecoration: "underline", fontFamily: "inherit" }}
          onClick={() => setShowAll(v => !v)}>
          {showAll ? "Hide sign-in details" : `Sign-in details and password resets (${people.length} people)`}
        </button>
      </div>
      {showAll && (
        <div style={{ marginTop: 6 }}>
          <ListControls view={peopleView} placeholder="Search name, email, division…" label="people" />
          {peopleView.pageItems.map(a => <PersonRow key={a.id} a={a} onIssued={i => { setIssued(i); load(); }} />)}
          <Pager view={peopleView} />
        </div>
      )}
    </div>
  );
}

// Bulk add the department's people from a spreadsheet: First name, Last name, Email, Shift (A/B/C, Comms A–D or Admin) and optional
// Division, Employee #, Job title, Station, Phone. Accounts are made with no password; people claim theirs by requesting an account
// with the same email, or by the emailed link.
export function ImportPeople({ onDone }) {
  const [file, setFile] = useState(null);
  const [prev, setPrev] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(null);
  const [sendLinks, setSendLinks] = useState(false);
  const [open, setOpen] = useState(false);
  async function pick(f) {
    setErr(""); setPrev(null); setDone(null);
    if (!f) return;
    const data = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = no; r.readAsDataURL(f); });
    setFile({ name: f.name, data });
    setBusy(true);
    try { setPrev((await call("import-users", { fileName: f.name, data, preview: true })).preview); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  }
  async function apply() {
    setBusy(true); setErr("");
    try { const r = await call("import-users", { fileName: file.name, data: file.data, sendLinks }); setDone(r.imported); setPrev(null); setFile(null); onDone && onDone(); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  }
  const STATUS = { new: ["Add", SAGE], update: ["Update", AMBER], same: ["No change", INK_SOFT] };
  return (
    <div style={card} aria-label="Import people">
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <div style={{ fontWeight: 700, fontSize: 14, flex: 1 }}>Import people from a spreadsheet</div>
        <button style={btn("ghost")} onClick={() => setOpen(o => !o)} aria-expanded={open}>{open ? "Close" : "Import people"}</button>
      </div>
      <div style={{ fontSize: 12.5, color: INK_SOFT, marginTop: 4 }}>
        Add everyone in the department at once, so their training, leave and other records are in place before they sign in.
      </div>
      {open && (
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 13, color: INK, lineHeight: 1.5, marginBottom: 10 }}>
            Excel (.xlsx) or CSV, one row per person, with columns <b>First name</b>, <b>Last name</b>, <b>Email</b> and <b>Shift</b>{" "}
            (<code>A</code>, <code>B</code>, <code>C</code>, <code>Comms A</code>–<code>Comms D</code>, or <code>Admin</code> for weekday staff).
            Optional: Division, Employee #, Job title, Station, Phone. Shift A–C go to Suppression, Comms to Communications and Admin to
            Administration unless a Division column says otherwise. Nothing is removed. People already here (same email, or the same
            name with no email) are updated, and a sign-in email that's already in use is never changed.
            <br />Each new person gets an account with no password. When they request an account with the same email, it goes to your
            approval list with their records already attached.
          </div>
          <input type="file" aria-label="People spreadsheet" accept=".xlsx,.xlsm,.csv" onChange={e => pick(e.target.files[0])} disabled={busy} />
          {busy && <div style={{ fontSize: 13, marginTop: 8 }}>Reading…</div>}
          {err && <div role="alert" style={{ color: BRICK, fontSize: 13, marginTop: 8 }}>{err}</div>}
          {done && (
            <div role="status" style={{ background: "#E3F2E8", border: `1px solid ${SAGE}`, color: SAGE, borderRadius: 6, padding: "8px 12px", fontSize: 13, marginTop: 10 }}>
              {done.added} added, {done.update} updated, {done.same} unchanged{done.badCount ? `, ${done.badCount} rows skipped` : ""}.
              {done.invited ? ` ${done.invited} invitation emails sent.` : ""}
              {done.inviteError && <div style={{ color: AMBER, marginTop: 4 }}>{done.inviteError}</div>}
            </div>
          )}
          {prev && (
            <div style={{ marginTop: 12 }}>
              <div style={{ fontSize: 13 }}><b>{prev.new}</b> to add, <b>{prev.update}</b> to update, <b>{prev.same}</b> already the same
                {prev.badCount ? <>, <b style={{ color: BRICK }}>{prev.badCount}</b> rows skipped</> : null}.</div>
              {prev.badCount > 0 && (
                <ul style={{ fontSize: 12.5, color: BRICK, margin: "6px 0", paddingLeft: 18 }}>
                  {prev.bad.slice(0, 12).map(b => <li key={b.row}>Row {b.row}{b.name ? ` (${b.name})` : ""}: {b.why}</li>)}
                </ul>
              )}
              <div style={{ maxHeight: 320, overflow: "auto", border: `1px solid ${LINE}`, borderRadius: 6, marginTop: 8 }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                  <thead><tr style={{ background: PAPER, textAlign: "left" }}>{["", "Name", "Email", "Shift", "Division", "Notes"].map(x => <th key={x} style={{ padding: "6px 8px" }}>{x}</th>)}</tr></thead>
                  <tbody>{prev.people.map(p => (
                    <tr key={p.row} style={{ borderTop: `1px solid ${LINE}` }}>
                      <td style={{ padding: "5px 8px", color: STATUS[p.status][1], fontWeight: 700 }}>{STATUS[p.status][0]}</td>
                      <td style={{ padding: "5px 8px" }}>{p.name}</td>
                      <td style={{ padding: "5px 8px" }}>{p.email}</td>
                      <td style={{ padding: "5px 8px" }}>{p.pattern === "weekdays" ? "Admin (weekdays)" : p.pattern.replace("fire:", "").replace("comms:", "Comms ") || "—"}</td>
                      <td style={{ padding: "5px 8px" }}>{p.division || "—"}</td>
                      <td style={{ padding: "5px 8px", color: INK_SOFT }}>{p.changes.length ? `Changes: ${p.changes.join(", ")}` : ""}{p.hasPassword ? " (already signs in)" : ""}{p.note ? <span style={{ color: AMBER }}> {p.note}</span> : null}</td>
                    </tr>))}</tbody>
                </table>
              </div>
              <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13, marginTop: 10 }}>
                <input type="checkbox" checked={sendLinks} onChange={e => setSendLinks(e.target.checked)} />
                Email each new person a link to set their password (needs email set up on the server)
              </label>
              <div style={{ marginTop: 10, display: "flex", gap: 8 }}>
                <button style={btn("primary")} disabled={busy || !(prev.new + prev.update)} onClick={apply}>Import {prev.new + prev.update} people</button>
                <button style={btn("ghost")} onClick={() => { setPrev(null); setFile(null); }}>Cancel</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
