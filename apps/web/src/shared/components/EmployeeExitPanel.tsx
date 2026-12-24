import React, { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { API_URL } from "../utils/employee";
import { canOnboardEmployees } from "../utils/onboardingAccess";
import { canTerminateEmployees } from "../utils/terminationAccess";
import { TERMINATION_REASONS, isTerminationReason } from "../utils/terminationReasons";

/** Why someone left — must match the server's list. */
export const EXIT_TYPE_LABELS: Record<string, string> = {
  resigned: "Resigned",
  dismissed: "Dismissed",
  contract_ended: "Contract ended",
  retired: "Retired",
  other: "Other",
};

/** Kinds of proof HR can keep with an exit record — must match the server's list. */
export const EXIT_DOCUMENT_KINDS: Record<string, string> = {
  resignation_letter: "Resignation letter",
  verbal_warning: "Verbal warning (record)",
  written_warning: "Written warning",
  final_written_warning: "Final written warning",
  disciplinary_hearing: "Disciplinary hearing outcome",
  dismissal_letter: "Dismissal letter",
  contract_end_notice: "Contract end notice",
  retirement_notice: "Retirement notice",
  other: "Other",
};

/** Sensible first choice of document for each reason. */
const SUGGESTED_KIND: Record<string, string> = {
  resigned: "resignation_letter", dismissed: "written_warning", contract_ended: "contract_end_notice", retired: "retirement_notice", other: "other",
};

interface PendingFile { kind: string; file: File }
interface ExitDoc { id: string; kindLabel: string; fileName: string; uploadedAt: string; description?: string; uploadedBy?: string }

const MAX_BYTES = 10 * 1024 * 1024;
const authHeader = () => ({ Authorization: `Bearer ${localStorage.getItem("token") || ""}` });

async function uploadExitDocument(employeeId: string, kind: string, file: File): Promise<void> {
  const body = new FormData();
  body.append("kind", kind);
  body.append("file", file);
  const res = await fetch(`${API_URL}/employees/${employeeId}/exit-documents`, { method: "POST", headers: authHeader(), body });
  const data = await res.json().catch(() => ({} as any));
  if (!res.ok || data?.success === false) throw new Error(`${file.name}: ${data?.message || `upload failed (HTTP ${res.status})`}`);
}

/** Opens a stored document in a new tab. */
async function openExitDocument(employeeId: string, docId: string): Promise<void> {
  const tab = window.open("", "_blank");
  const res = await fetch(`${API_URL}/employees/${employeeId}/exit-documents/${docId}`, { headers: authHeader() });
  const data = await res.json().catch(() => ({} as any));
  const dataUrl: string | undefined = data?.data?.dataUrl;
  if (!res.ok || !dataUrl) { tab?.close(); throw new Error(data?.message || "Couldn't open the document."); }
  const blob = await (await fetch(dataUrl)).blob();
  const url = URL.createObjectURL(blob);
  if (tab) tab.location.href = url; else window.open(url, "_blank");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export interface ExitInfo {
  employmentStatus?: string;
  exitType?: string;
  terminationDate?: string;
  terminationReason?: string;
  terminationNotes?: string;
  retentionStatus?: string;
  legalHold?: boolean;
  retainUntil?: string;
}

const longDate = (iso?: string) =>
  iso ? new Date(iso).toLocaleDateString("en-ZA", { timeZone: "Africa/Johannesburg", day: "numeric", month: "long", year: "numeric" }) : "";

/** "Resigned" for a leaver, otherwise null. */
export const exitLabel = (info: ExitInfo): string | null =>
  info.employmentStatus === "terminated"
    ? (isTerminationReason(info.terminationReason || "")
        ? info.terminationReason || "Left"
        : EXIT_TYPE_LABELS[info.exitType || ""] || "Left")
    : null;

const todayKey = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });

interface Props {
  employeeId: string;
  employeeName: string;
  info: ExitInfo;
  /** Called with the server's updated employee after "Mark as left" or "Reinstate". */
  onChanged: (employee: any, message: string) => void;
  onError: (message: string) => void;
}

/**
 * On an employee's profile: "Mark as left" for HR (keeps every record for 5 years and
 * blocks their login), or — for someone who has left — when and why, how long their
 * records are kept, their supporting documents, and "Reinstate".
 */
const EmployeeExitPanel: React.FC<Props> = ({ employeeId, employeeName, info, onChanged, onError }) => {
  const [open, setOpen] = useState(false);
  const [selectedReason, setSelectedReason] = useState("");
  const [lastDay, setLastDay] = useState(todayKey());
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [docKind, setDocKind] = useState("");
  const [docs, setDocs] = useState<ExitDoc[]>([]);
  const [docsError, setDocsError] = useState("");
  const [addingDoc, setAddingDoc] = useState(false);
  const canManage = canOnboardEmployees();
  const canTerminate = canTerminateEmployees();
  const left = info.employmentStatus === "terminated";

  const loadDocs = useCallback(async () => {
    if (!canManage || !employeeId) return;
    try {
      const res = await fetch(`${API_URL}/employees/${employeeId}/exit-documents`, { headers: authHeader() });
      const data = await res.json().catch(() => ({} as any));
      if (res.ok && Array.isArray(data?.data)) setDocs(data.data);
    } catch { /* the list just stays empty */ }
  }, [canManage, employeeId]);
  useEffect(() => { if (left) loadDocs(); }, [left, loadDocs]);

  /** Adds chosen files to the list (checks type and size first). */
  const pickFiles = (files: FileList | null, kind: string, into: (f: PendingFile[]) => void) => {
    const ok: PendingFile[] = [];
    for (const file of Array.from(files || [])) {
      if (!/\.(pdf|jpe?g|png)$/i.test(file.name)) { setFormError(`${file.name}: upload a PDF, JPG or PNG file.`); continue; }
      if (file.size > MAX_BYTES) { setFormError(`${file.name} is larger than 10 MB.`); continue; }
      ok.push({ kind, file });
    }
    if (ok.length) into(ok);
  };

  const post = async (path: string, body?: any) => {
    const res = await fetch(`${API_URL}/employees/${employeeId}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeader() },
      body: JSON.stringify(body || {}),
    });
    const data = await res.json().catch(() => ({} as any));
    if (!res.ok || data?.success === false) throw new Error(data?.message || `The server refused the request (HTTP ${res.status}).`);
    return data;
  };

  const submit = async () => {
    setFormError("");
    if (!canTerminate || saving) return;
    if (!isTerminationReason(selectedReason)) {
      return setFormError("Select a valid termination reason.");
    }
    if (!lastDay) return setFormError("Choose their last working day.");

    if (
      ["Maternity/Adoption", "Transfer to another Branch"].includes(selectedReason) &&
      !window.confirm("Confirm that employment has actually ended, rather than recording temporary leave or an internal transfer.")
    ) {
      return;
    }
    setSaving(true);
    try {
      const data = await post("terminate", {
        terminationDate: lastDay,
        terminationReason: selectedReason,
        terminationNotes: reason.trim(),
      });
      // Then the proof documents; one failing doesn't undo the rest.
      const failed: string[] = [];
      for (const p of pending) {
        try { await uploadExitDocument(employeeId, p.kind, p.file); } catch (err: any) { failed.push(err.message); }
      }
      setOpen(false);
      setPending([]);
      onChanged(data.data, pending.length && !failed.length ? `${data.message} ${pending.length} document${pending.length === 1 ? "" : "s"} attached.` : data.message);
      if (failed.length) onError(`Marked as left, but ${failed.length} document${failed.length === 1 ? "" : "s"} couldn't be attached — add ${failed.length === 1 ? "it" : "them"} from the profile. ${failed.join(" ")}`);
    } catch (e: any) {
      setFormError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const reinstate = async () => {
    if (!window.confirm(`Make ${employeeName} a current employee again? Login access will be restored only when eligible.`)) return;
    try {
      const data = await post("reinstate");
      onChanged(data.data, data.message);
    } catch (e: any) {
      onError(e.message);
    }
  };

  const btn = (bg: string, color: string, border: string): React.CSSProperties => ({
    padding: "8px 14px", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: "pointer",
    background: bg, color, border: `1px solid ${border}`,
  });
  const field: React.CSSProperties = { width: "100%", padding: "9px 12px", borderRadius: 8, border: "1px solid #d0d5dd", fontSize: 14, boxSizing: "border-box" };
  const label: React.CSSProperties = { display: "block", fontSize: 13, fontWeight: 600, color: "#344054", marginBottom: 6 };

  if (left) {
    return (
      <div style={{ width: "100%", textAlign: "left", padding: "12px 14px", borderRadius: 10, background: "#fef3f2", border: "1px solid #fecdca", color: "#912018", fontSize: 13, lineHeight: 1.5 }}>
        <div style={{ fontWeight: 700, marginBottom: 2 }}>
          {exitLabel(info)}{info.terminationDate ? ` — last day ${longDate(info.terminationDate)}` : ""}
        </div>
        {info.terminationReason && info.terminationReason !== exitLabel(info) && <div>Reason: {info.terminationReason}</div>}
        {canManage && info.terminationNotes && <div>Notes: {info.terminationNotes}</div>}
        <div style={{ color: "#b42318" }}>
          Records kept{info.retainUntil ? ` until ${longDate(info.retainUntil)}` : " for 5 years"}. Their login is switched off.
        </div>
        {canManage && (
          <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid #fecdca", color: "#344054" }}>
            <div style={{ fontWeight: 700, marginBottom: 6, color: "#912018" }}>Supporting documents (HR only)</div>
            {docs.length === 0 && <div style={{ color: "#667085" }}>None attached.</div>}
            {docs.map((d) => (
              <div key={d.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", padding: "4px 0" }}>
                <span>
                  <strong>{d.kindLabel}</strong> · {d.fileName}
                  <span style={{ color: "#98a2b3" }}> · {new Date(d.uploadedAt).toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric" })}</span>
                </span>
                <button type="button" style={btn("#fff", "#344054", "#d0d5dd")}
                  onClick={() => openExitDocument(employeeId, d.id).catch((e) => setDocsError(e.message))}>Open</button>
              </div>
            ))}
            <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap", alignItems: "center" }}>
              <select value={docKind} onChange={(e) => setDocKind(e.target.value)} style={{ ...field, width: "auto", flex: 1, minWidth: 180 }} aria-label="Document type">
                <option value="">Add a document…</option>
                {Object.entries(EXIT_DOCUMENT_KINDS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
              <label style={{ ...btn("#fff", "#344054", "#d0d5dd"), opacity: docKind && !addingDoc ? 1 : 0.5, pointerEvents: docKind && !addingDoc ? "auto" : "none" }}>
                {addingDoc ? "Uploading…" : "Choose file"}
                <input type="file" accept=".pdf,.jpg,.jpeg,.png" style={{ display: "none" }} onChange={async (e) => {
                  const file = e.target.files?.[0]; e.target.value = "";
                  if (!file || !docKind) return;
                  setDocsError("");
                  if (!/\.(pdf|jpe?g|png)$/i.test(file.name)) return setDocsError("Upload a PDF, JPG or PNG file.");
                  if (file.size > MAX_BYTES) return setDocsError("That file is larger than 10 MB.");
                  setAddingDoc(true);
                  try { await uploadExitDocument(employeeId, docKind, file); setDocKind(""); await loadDocs(); }
                  catch (err: any) { setDocsError(err.message); }
                  finally { setAddingDoc(false); }
                }} />
              </label>
            </div>
            {docsError && <div style={{ color: "#b42318", marginTop: 6 }}>{docsError}</div>}
          </div>
        )}
        {canTerminate && !info.legalHold && info.retentionStatus !== "pending_deletion" && (
          <button type="button" onClick={reinstate} style={{ ...btn("#fff", "#344054", "#d0d5dd"), marginTop: 10 }}>
            Reinstate
          </button>
        )}
      </div>
    );
  }

  if (!canTerminate) return null;
  return (
    <>
      <button type="button" onClick={() => { setOpen(true); setFormError(""); setPending([]); }} style={btn("#fff", "#b42318", "#fda29b")}>
        Mark as left
      </button>

      {open && createPortal(
        <div onClick={() => !saving && setOpen(false)} style={{ position: "fixed", inset: 0, background: "rgba(16,24,40,0.45)", zIndex: 3000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Mark as left" style={{ width: "100%", maxWidth: 520, maxHeight: "90vh", overflowY: "auto", background: "#fff", borderRadius: 14, padding: 24, boxShadow: "0 24px 48px rgba(16,24,40,0.18)" }}>
            <h3 style={{ margin: "0 0 4px", fontSize: 18, fontWeight: 700, color: "#1d2939" }}>Mark {employeeName} as left</h3>
            <p style={{ margin: "0 0 18px", fontSize: 13, color: "#667085" }}>
              Nothing is deleted. Their profile, payslips, leave, attendance, reviews and documents are kept for 5 years.
              Their login is switched off, and they're paid in the payroll run that covers their last day.
            </p>

            <div style={{ marginBottom: 14 }}>
              <label style={label} htmlFor="exit-type">Why did they leave?</label>
              <select id="exit-type" value={selectedReason} onChange={(e) => setSelectedReason(e.target.value)} style={field}>
                <option value="">Select a termination reason</option>
                {TERMINATION_REASONS.map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </select>
            </div>

            <div style={{ marginBottom: 14 }}>
              <label style={label} htmlFor="exit-day">Last working day</label>
              <input id="exit-day" type="date" value={lastDay} onChange={(e) => setLastDay(e.target.value)} style={field} />
            </div>

            <div style={{ marginBottom: 14 }}>
              <label style={label} htmlFor="exit-reason">Notes (optional)</label>
              <textarea id="exit-reason" rows={3} value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)}
                placeholder="Add supporting termination details" style={{ ...field, resize: "vertical" }} />
            </div>

            {canManage && (
            <div style={{ marginBottom: 14 }}>
              <span style={label}>Supporting documents (optional)</span>
              <div style={{ fontSize: 12, color: "#667085", marginBottom: 8 }}>
                Proof such as a resignation letter, written warnings or the hearing outcome. PDF, JPG or PNG, up to 10 MB each. Only HR can see these.
              </div>
              {pending.map((p, i) => (
                <div key={i} style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }}>
                  <select value={p.kind} aria-label={`Type of ${p.file.name}`} style={{ ...field, width: "auto", flex: "0 0 46%" }}
                    onChange={(e) => setPending((list) => list.map((x, j) => (j === i ? { ...x, kind: e.target.value } : x)))}>
                    {Object.entries(EXIT_DOCUMENT_KINDS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                  </select>
                  <span style={{ flex: 1, fontSize: 13, color: "#344054", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={p.file.name}>{p.file.name}</span>
                  <button type="button" aria-label={`Remove ${p.file.name}`} onClick={() => setPending((list) => list.filter((_, j) => j !== i))}
                    style={btn("#fff", "#667085", "#d0d5dd")}>Remove</button>
                </div>
              ))}
              <label style={{ ...btn("#fff", "#344054", "#d0d5dd"), display: "inline-block" }}>
                + Attach document
                <input type="file" multiple accept=".pdf,.jpg,.jpeg,.png" style={{ display: "none" }} onChange={(e) => {
                  setFormError("");
                  pickFiles(e.target.files, SUGGESTED_KIND[
                    selectedReason === "Resigned" ? "resigned" :
                    selectedReason === "Dismissed" ? "dismissed" :
                    selectedReason === "Contract Expired" ? "contract_ended" :
                    selectedReason === "Retired" ? "retired" : "other"
                  ] || "other", (add) => setPending((list) => [...list, ...add]));
                  e.target.value = "";
                }} />
              </label>
            </div>
            )}

            {formError && <div style={{ marginBottom: 14, padding: "10px 12px", borderRadius: 8, background: "#fef3f2", border: "1px solid #fecdca", color: "#b42318", fontSize: 13 }}>{formError}</div>}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button type="button" disabled={saving} onClick={() => setOpen(false)} style={btn("#fff", "#344054", "#d0d5dd")}>Cancel</button>
              <button type="button" disabled={saving} onClick={submit} style={btn("#d92d20", "#fff", "#d92d20")}>
                {saving ? "Saving…" : "Mark as left"}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
};

export default EmployeeExitPanel;
