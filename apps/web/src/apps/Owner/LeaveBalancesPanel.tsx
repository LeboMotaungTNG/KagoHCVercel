/**
 * Employee leave balances — live from the server (the same calculation as each
 * employee's Leave page), with manual adjustments and a spreadsheet (CSV) import.
 * Owner ▸ Organisation settings ▸ Leave ▸ Balances.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { orgApi } from "../../shared/utils/organizationSettings";
import type {
  LeaveAdjustmentRecord,
  LeaveBalanceRow,
  LeaveBalancesData,
  LeaveImportResult,
  LeaveImportRow,
} from "../../shared/utils/organizationSettings/api";

const ink = "#1d2939", muted = "#667085", line = "#e4e7ec", blue = "#0369A1", red = "#b42318", green = "#027a48";
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ""));
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${fmt(Math.abs(n))}`;

const btn = (primary = false): React.CSSProperties => ({
  padding: "7px 14px", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer",
  border: primary ? "none" : `1px solid ${line}`, background: primary ? blue : "#fff", color: primary ? "#fff" : ink,
});
const input: React.CSSProperties = { width: "100%", padding: "8px 10px", borderRadius: 8, border: `1px solid #d0d5dd`, fontSize: 14 };

/* ── CSV helpers ─────────────────────────────────────────────────── */

/** Parses CSV (comma or semicolon, quoted fields, Excel's BOM). */
function parseCsv(text: string): string[][] {
  const clean = text.replace(/^﻿/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] || "";
  const delim = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ""));
}

const normKey = (v: string) => v.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
const EMPLOYEE_HEADERS = ["employee", "email", "employeeemail", "employeecode", "employeeid", "code"];

export interface ParsedImport {
  rows: LeaveImportRow[];
  /** For each row: the spreadsheet row it came from (row 1 = headers). */
  lines: number[];
  /** Extra information for the person importing (ignored columns, unchanged values). */
  notes: string[];
  error?: string;
}

/**
 * Reads either layout:
 *  • One employee per row, a column per leave type (e.g. "Annual Leave", "Sick Leave").
 *    A number SETS that balance; "+2" adds, "-1" subtracts; blank = leave it alone.
 *    Optional "mode" column (set / add / subtract) changes what plain numbers do.
 *  • One change per row: employee, leaveType, mode, days, reason.
 */
function rowsFromCsv(table: string[][], data: LeaveBalancesData | null): ParsedImport {
  const empty = (error: string): ParsedImport => ({ rows: [], lines: [], notes: [], error });
  if (table.length < 2) return empty("The file needs a header row and at least one data row.");
  const rawHeader = table[0].map(h => h.trim());
  const header = rawHeader.map(normKey);
  const col = (...names: string[]) => header.findIndex(h => names.includes(h));
  const iType = col("leavetype", "type");
  let iEmp = col(...EMPLOYEE_HEADERS);
  if (iEmp < 0) iEmp = col("name", "fullname", "employeename");
  const iMode = col("mode", "action");
  const iReason = col("reason", "note", "notes", "comment");
  if (iEmp < 0) return empty("Add an \"employee\" column with each person's email (or employee code).");

  // ── One change per row (the original layout) ──
  if (iType >= 0) {
    const iDays = col("days", "amount", "balance");
    if (iDays < 0) return empty("The file has a leaveType column, so it also needs a days column.");
    const rows = table.slice(1).map(r => ({
      employee: (r[iEmp] || "").trim(),
      leaveType: (r[iType] || "").trim(),
      mode: iMode >= 0 ? (r[iMode] || "add").trim() || "add" : "add",
      days: (r[iDays] || "").trim(),
      reason: iReason >= 0 ? (r[iReason] || "").trim() : "",
    }));
    return { rows, lines: rows.map((_, k) => k + 2), notes: [] };
  }

  // ── One employee per row, a column per leave type ──
  const types = data?.types || [];
  const typeFor = (h: string) => {
    const k = normKey(h);
    if (!k) return undefined;
    return types.find(t => normKey(t.type) === k || normKey(t.name) === k)
      || types.find(t => normKey(t.name).startsWith(k) || k.startsWith(normKey(t.name)));
  };
  const leaveCols: { index: number; type: { type: string; name: string } }[] = [];
  const ignored: string[] = [];
  rawHeader.forEach((h, index) => {
    if ([iEmp, iMode, iReason].includes(index) || !h) return;
    const t = typeFor(h);
    if (t && !leaveCols.some(c => c.type.type === t.type)) leaveCols.push({ index, type: t });
    else if (!["name", "fullname", "employeename", "department", "position", "jobtitle"].includes(normKey(h))) ignored.push(h);
  });
  if (!leaveCols.length) {
    return empty(`No leave type columns found. Name the columns after your leave types: ${types.map(t => t.name).join(", ") || "e.g. Annual Leave, Sick Leave"}.`);
  }

  // Current balances, to skip values that wouldn't change anything.
  const current = new Map<string, LeaveBalanceRow>();
  (data?.rows || []).forEach(r => {
    [r.email, r.employeeCode, r.name].filter(Boolean).forEach(k => current.set(String(k).trim().toLowerCase(), r));
  });

  const rows: LeaveImportRow[] = [];
  const lines: number[] = [];
  let unchanged = 0;
  table.slice(1).forEach((r, k) => {
    const employee = (r[iEmp] || "").trim();
    const rowMode = iMode >= 0 ? ((r[iMode] || "").trim().toLowerCase() || "set") : "set";
    const reason = iReason >= 0 ? (r[iReason] || "").trim() : "";
    const who = current.get(employee.toLowerCase());
    leaveCols.forEach(({ index, type }) => {
      let cell = (r[index] || "").trim().replace(/\s+/g, "");
      if (!cell) return;
      let mode = rowMode;
      if (/^[+−-]/.test(cell)) { mode = cell[0] === "+" ? "add" : "subtract"; cell = cell.slice(1); }
      if (mode === "set" && who) {
        const now = who.balances[type.type]?.remaining;
        if (typeof now === "number" && Math.abs(now - Number(cell.replace(",", "."))) < 1e-9) { unchanged++; return; }
      }
      if ((mode === "add" || mode === "subtract") && Number(cell.replace(",", ".")) === 0) { unchanged++; return; }
      rows.push({ employee, leaveType: type.name, mode, days: cell, reason });
      lines.push(k + 2);
    });
  });

  const notes: string[] = [];
  if (unchanged) notes.push(`${unchanged} value${unchanged === 1 ? " is" : "s are"} the same as the current balance and will be skipped.`);
  if (ignored.length) notes.push(`Ignored column${ignored.length === 1 ? "" : "s"} (not a leave type): ${ignored.join(", ")}.`);
  if (!rows.length) return { rows, lines, notes, error: "Nothing to import: every value matches the current balance, or the cells are blank." };
  return { rows, lines, notes };
}

const csvCell = (v: unknown) => {
  const t = String(v ?? "");
  return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

/** Every active employee with their current balances: edit the numbers and upload it back. */
function downloadTemplate(data: LeaveBalancesData | null) {
  const types = data?.types?.length ? data.types : [{ type: "annual", name: "Annual Leave" }, { type: "sick", name: "Sick Leave" }];
  const header = ["employee", "name", "department", ...types.map(t => t.name), "reason"];
  const rows = (data?.rows?.length ? data.rows : [{ email: "jane@company.co.za", name: "Jane Doe", department: "", balances: {} } as any])
    .map((r: LeaveBalanceRow) => [r.email || r.employeeCode, r.name, r.department, ...types.map(t => r.balances[t.type]?.remaining ?? ""), ""]);
  const text = [header, ...rows].map(r => r.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = "leave-balances.csv";
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ── Modal shell ─────────────────────────────────────────────────── */

const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode; width?: number }> = ({ title, onClose, children, width = 480 }) => (
  <div style={{ position: "fixed", inset: 0, zIndex: 1050, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
    <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(16,24,40,0.5)" }} />
    <div role="dialog" aria-modal="true" aria-label={title}
      style={{ position: "relative", width: "100%", maxWidth: width, maxHeight: "90vh", overflowY: "auto", background: "#fff", borderRadius: 16, padding: 22, boxShadow: "0 24px 48px rgba(0,0,0,0.18)" }}>
      <h3 style={{ margin: "0 0 14px", fontSize: 17, fontWeight: 700, color: ink }}>{title}</h3>
      {children}
    </div>
  </div>
);

/* ── Adjust one balance ──────────────────────────────────────────── */

const AdjustModal: React.FC<{
  row: LeaveBalanceRow; types: { type: string; name: string }[]; initialType?: string;
  onClose: () => void; onDone: (message: string) => void;
}> = ({ row, types, initialType, onClose, onDone }) => {
  const [leaveType, setLeaveType] = useState(initialType || types[0]?.type || "");
  const [mode, setMode] = useState<"add" | "subtract" | "set">("add");
  const [days, setDays] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const current = row.balances[leaveType]?.remaining ?? 0;
  const n = Number(days);
  const valid = days !== "" && Number.isFinite(n) && n >= 0 && n <= 365 && Math.abs(n * 2 - Math.round(n * 2)) < 1e-9;
  const after = !valid ? null : mode === "add" ? current + n : mode === "subtract" ? current - n : n;
  const overdraw = valid && mode === "subtract" && n > current;
  const typeName = types.find(t => t.type === leaveType)?.name || leaveType;

  const submit = async () => {
    if (!valid) { setError("Enter days from 0 to 365 in half-day steps, e.g. 1, 2.5."); return; }
    if (!reason.trim()) { setError("Add a reason for the adjustment."); return; }
    if (overdraw) { setError(`Can't subtract ${fmt(n)} — the balance is ${fmt(current)}.`); return; }
    setSaving(true); setError("");
    try {
      const res = await orgApi.adjustLeaveBalance({ employeeId: row.employeeId, leaveType, mode, days: n, reason: reason.trim() });
      if (!res.success) throw new Error(res.message || "The adjustment could not be saved.");
      onDone(`${row.name}: ${res.message || "balance updated"}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The adjustment could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={`Adjust ${row.name}'s leave`} onClose={saving ? () => {} : onClose}>
      <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: ink, marginBottom: 10 }}>
        Leave type
        <select value={leaveType} onChange={e => setLeaveType(e.target.value)} style={{ ...input, marginTop: 6 }}>
          {types.map(t => <option key={t.type} value={t.type}>{t.name} (balance {fmt(row.balances[t.type]?.remaining ?? 0)})</option>)}
        </select>
      </label>
      <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
        {(["add", "subtract", "set"] as const).map(m => (
          <button key={m} type="button" onClick={() => setMode(m)}
            style={{ ...btn(mode === m), flex: 1, background: mode === m ? blue : "#fff" }}>
            {m === "add" ? "Add" : m === "subtract" ? "Subtract" : "Set to"}
          </button>
        ))}
      </div>
      <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: ink, marginBottom: 10 }}>
        Days
        <input type="number" min={0} max={365} step={0.5} value={days} onChange={e => setDays(e.target.value)} style={{ ...input, marginTop: 6 }} placeholder="e.g. 2.5" />
      </label>
      <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: ink }}>
        Reason
        <textarea value={reason} onChange={e => setReason(e.target.value)} rows={2} maxLength={500}
          placeholder="e.g. Opening balance from the previous system" style={{ ...input, marginTop: 6, resize: "vertical" }} />
      </label>
      <p style={{ margin: "12px 0 0", fontSize: 14, color: overdraw ? red : ink }}>
        {typeName}: <strong>{fmt(current)}</strong> → <strong>{after === null ? "…" : fmt(Math.round(after * 100) / 100)}</strong> days
      </p>
      {error && <p role="alert" style={{ margin: "8px 0 0", fontSize: 13, color: red, fontWeight: 600 }}>{error}</p>}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
        <button type="button" onClick={onClose} disabled={saving} style={btn()}>Cancel</button>
        <button type="button" onClick={() => void submit()} disabled={saving} style={btn(true)}>{saving ? "Saving…" : "Save adjustment"}</button>
      </div>
    </Modal>
  );
};

/* ── Spreadsheet import ──────────────────────────────────────────── */

const ImportModal: React.FC<{ data: LeaveBalancesData | null; onClose: () => void; onDone: (message: string) => void }> = ({ data, onClose, onDone }) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<LeaveImportRow[]>([]);
  const [lines, setLines] = useState<number[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [fileName, setFileName] = useState("");
  const [results, setResults] = useState<LeaveImportResult[] | null>(null);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const onFile = async (file?: File) => {
    setResults(null); setChecked(false); setError(""); setRows([]); setLines([]); setNotes([]);
    if (!file) return;
    if (!/\.(csv|txt)$/i.test(file.name)) {
      setError("Please choose a CSV file. In Excel: File ▸ Save As ▸ CSV (comma delimited).");
      return;
    }
    setFileName(file.name);
    // Lines starting with # are notes.
    const parsed = rowsFromCsv(parseCsv(await file.text()).filter(r => !String(r[0] || "").trim().startsWith("#")), data);
    setNotes(parsed.notes);
    if (parsed.error) { setError(parsed.error); return; }
    if (parsed.rows.length > 2000) { setError(`That's ${parsed.rows.length} changes; import at most 2000 at a time (split the file).`); return; }
    setRows(parsed.rows);
    setLines(parsed.lines);
  };

  const run = async (dryRun: boolean) => {
    setBusy(true); setError("");
    try {
      const res = await orgApi.importLeaveBalances(rows, dryRun);
      if (!res.success || !res.data) throw new Error(res.message || "The file could not be processed.");
      // Point each result at its row in the spreadsheet.
      setResults(res.data.results.map((r, k) => ({ ...r, line: lines[k] ?? r.line })));
      if (dryRun) setChecked(true);
      else onDone(res.message || "Import finished.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "The file could not be processed.");
    } finally {
      setBusy(false);
    }
  };

  const okCount = results?.filter(r => r.ok).length ?? 0;
  return (
    <Modal title="Import leave balances" onClose={busy ? () => {} : onClose} width={620}>
      <p style={{ margin: "0 0 10px", fontSize: 13, color: muted }}>
        <strong>One row per employee</strong>, with an <strong>employee</strong> column (email or employee code) and a column for each
        leave type. A number <strong>sets</strong> that balance; <strong>+2</strong> adds and <strong>-1</strong> subtracts; leave a cell blank to keep it.
        An optional <strong>reason</strong> column is saved with the changes. The template holds everyone's current balances: edit the numbers and upload it.
        The older layout (one change per row with a leaveType column) still works.
      </p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        <button type="button" onClick={() => downloadTemplate(data)} style={btn()}>Download template (current balances)</button>
        <button type="button" onClick={() => fileRef.current?.click()} style={btn()}>{fileName ? "Choose another file" : "Choose CSV file"}</button>
        <input ref={fileRef} type="file" accept=".csv,text/csv,.txt" style={{ display: "none" }}
          onChange={e => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
        {fileName && <span style={{ alignSelf: "center", fontSize: 13, color: muted }}>{fileName} · {rows.length} change{rows.length === 1 ? "" : "s"}</span>}
      </div>
      {notes.map(n => <p key={n} style={{ margin: "0 0 8px", fontSize: 13, color: muted }}>{n}</p>)}
      {error && <p role="alert" style={{ margin: "0 0 10px", fontSize: 13, color: red, fontWeight: 600 }}>{error}</p>}
      {results && (
        <div style={{ border: `1px solid ${line}`, borderRadius: 10, maxHeight: 260, overflowY: "auto", marginBottom: 12 }}>
          {results.map((r, k) => (
            <div key={k} style={{ display: "flex", gap: 8, padding: "7px 10px", borderBottom: `1px solid #f2f4f7`, fontSize: 13 }}>
              <span style={{ color: r.ok ? green : red, fontWeight: 700, width: 16 }}>{r.ok ? "✓" : "✗"}</span>
              <span style={{ color: muted, width: 52 }}>Row {r.line}</span>
              <span style={{ color: ink }}>{r.message}</span>
            </div>
          ))}
        </div>
      )}
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <button type="button" onClick={onClose} disabled={busy} style={btn()}>Close</button>
        <button type="button" onClick={() => void run(true)} disabled={busy || !rows.length} style={btn()}>{busy && !checked ? "Checking…" : "Check file"}</button>
        <button type="button" onClick={() => void run(false)} disabled={busy || !checked || okCount === 0} style={btn(true)}
          title={!checked ? "Check the file first" : undefined}>
          {busy && checked ? "Importing…" : okCount ? `Import ${okCount} valid change${okCount === 1 ? "" : "s"}` : "Import"}
        </button>
      </div>
    </Modal>
  );
};

/* ── Expanded row: breakdown + history ───────────────────────────── */

const RowDetail: React.FC<{ row: LeaveBalanceRow; types: { type: string; name: string }[]; refreshKey: number }> = ({ row, types, refreshKey }) => {
  const [history, setHistory] = useState<LeaveAdjustmentRecord[] | null>(null);
  useEffect(() => {
    let live = true;
    orgApi.loadLeaveAdjustments(row.employeeId)
      .then(res => { if (live) setHistory(Array.isArray(res.data) ? res.data : []); })
      .catch(() => { if (live) setHistory([]); });
    return () => { live = false; };
  }, [row.employeeId, refreshKey]);
  const nameOf = (t: string) => types.find(x => x.type === t)?.name || t;

  return (
    <div style={{ padding: "12px 16px 16px", background: "#f9fafb" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 10, marginBottom: 14 }}>
        {types.map(t => {
          const b = row.balances[t.type];
          if (!b) return null;
          return (
            <div key={t.type} style={{ background: "#fff", border: `1px solid ${line}`, borderRadius: 10, padding: 10, fontSize: 12.5, color: muted }}>
              <div style={{ fontWeight: 700, color: ink, marginBottom: 6 }}>{t.name}</div>
              <div>Opening (carried over) <strong style={{ float: "right", color: ink }}>{fmt(b.carriedOver)}</strong></div>
              <div>Accrued <strong style={{ float: "right", color: ink }}>{fmt(b.earned)}</strong></div>
              <div>Taken <strong style={{ float: "right", color: ink }}>−{fmt(b.used)}</strong></div>
              <div>Adjusted <strong style={{ float: "right", color: b.adjusted ? blue : ink }}>{signed(b.adjusted)}</strong></div>
              <div style={{ borderTop: `1px solid ${line}`, marginTop: 6, paddingTop: 6, color: ink, fontWeight: 700 }}>
                Balance <span style={{ float: "right" }}>{fmt(b.remaining)}</span>
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ fontSize: 13, fontWeight: 700, color: ink, marginBottom: 6 }}>Adjustment history</div>
      {history === null ? <div style={{ fontSize: 13, color: muted }}>Loading…</div>
        : history.length === 0 ? <div style={{ fontSize: 13, color: muted }}>No adjustments yet.</div>
        : history.map(h => (
          <div key={h._id} style={{ fontSize: 13, color: ink, padding: "4px 0", borderBottom: `1px solid #f2f4f7` }}>
            <span style={{ color: muted }}>{new Date(h.createdAt).toLocaleDateString("en-ZA", { day: "2-digit", month: "short", year: "numeric" })}</span>
            {" · "}{nameOf(h.leaveType)} <strong style={{ color: h.days >= 0 ? green : red }}>{signed(h.days)} day{Math.abs(h.days) === 1 ? "" : "s"}</strong>
            {" · "}{h.reason}
            <span style={{ color: muted }}> · {h.createdByName || "—"}{h.source === "import" ? " (import)" : ""}</span>
          </div>
        ))}
    </div>
  );
};

/* ── Panel ───────────────────────────────────────────────────────── */

const LeaveBalancesPanel: React.FC = () => {
  const [data, setData] = useState<LeaveBalancesData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [adjusting, setAdjusting] = useState<LeaveBalanceRow | null>(null);
  const [importing, setImporting] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const res = await orgApi.loadLeaveBalances();
      if (!res.success || !res.data) throw new Error(res.message || "Leave balances could not be loaded.");
      setData(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Leave balances could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const done = (message: string) => {
    setAdjusting(null); setImporting(false); setNotice(message);
    setRefreshKey(k => k + 1);
    void load();
  };

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.rows || []).filter(r => !q || [r.name, r.email, r.department, r.employeeCode].some(v => String(v).toLowerCase().includes(q)));
  }, [data, search]);
  const types = data?.types || [];

  return (
    <div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search employee, email or department"
          style={{ ...input, width: 280, maxWidth: "100%" }} />
        <span style={{ flex: 1 }} />
        <button type="button" onClick={() => void load()} style={btn()} disabled={loading}>{loading ? "Loading…" : "Refresh"}</button>
        <button type="button" onClick={() => setImporting(true)} style={btn()} disabled={!data}>Import spreadsheet</button>
      </div>
      {notice && (
        <div style={{ padding: "8px 12px", borderRadius: 8, background: "#ecfdf3", color: green, fontSize: 13, marginBottom: 10, display: "flex", justifyContent: "space-between" }}>
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")} style={{ border: "none", background: "none", color: green, cursor: "pointer" }} aria-label="Dismiss">✕</button>
        </div>
      )}
      {error && <div role="alert" style={{ padding: "8px 12px", borderRadius: 8, background: "#fef3f2", color: red, fontSize: 13, marginBottom: 10 }}>{error}</div>}

      <div style={{ overflowX: "auto", border: `1px solid ${line}`, borderRadius: 12 }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
          <thead>
            <tr style={{ background: "#f9fafb" }}>
              <th style={{ textAlign: "left", padding: "10px 12px", color: muted, fontSize: 12 }}>Employee</th>
              {types.map(t => <th key={t.type} style={{ textAlign: "right", padding: "10px 12px", color: muted, fontSize: 12, whiteSpace: "nowrap" }}>{t.name}</th>)}
              <th style={{ padding: "10px 12px" }} />
            </tr>
          </thead>
          <tbody>
            {loading && !data ? (
              <tr><td colSpan={types.length + 2} style={{ padding: 24, textAlign: "center", color: muted }}>Loading live balances…</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={types.length + 2} style={{ padding: 24, textAlign: "center", color: muted }}>{search ? "No employees match your search." : "No active employees."}</td></tr>
            ) : rows.map(r => (
              <React.Fragment key={r.employeeId}>
                <tr onClick={() => setExpanded(x => (x === r.employeeId ? null : r.employeeId))}
                  style={{ borderTop: `1px solid ${line}`, cursor: "pointer", background: expanded === r.employeeId ? "#f0f9ff" : "#fff" }}>
                  <td style={{ padding: "10px 12px" }}>
                    <div style={{ fontWeight: 600, color: ink }}>{expanded === r.employeeId ? "▾" : "▸"} {r.name}</div>
                    <div style={{ fontSize: 12, color: muted }}>{[r.department, r.position].filter(Boolean).join(" · ")}</div>
                  </td>
                  {types.map(t => {
                    const b = r.balances[t.type];
                    return (
                      <td key={t.type} style={{ padding: "10px 12px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                        <strong style={{ color: b && b.remaining < 0 ? red : ink }}>{b ? fmt(b.remaining) : "—"}</strong>
                        {b && b.adjusted !== 0 && <div style={{ fontSize: 11, color: blue }}>adj. {signed(b.adjusted)}</div>}
                      </td>
                    );
                  })}
                  <td style={{ padding: "10px 12px", textAlign: "right" }}>
                    <button type="button" onClick={e => { e.stopPropagation(); setAdjusting(r); }} style={btn()}>Adjust</button>
                  </td>
                </tr>
                {expanded === r.employeeId && (
                  <tr><td colSpan={types.length + 2} style={{ padding: 0 }}><RowDetail row={r} types={types} refreshKey={refreshKey} /></td></tr>
                )}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {adjusting && <AdjustModal row={adjusting} types={types} onClose={() => setAdjusting(null)} onDone={done} />}
      {importing && <ImportModal data={data} onClose={() => setImporting(false)} onDone={done} />}
    </div>
  );
};

export default LeaveBalancesPanel;
