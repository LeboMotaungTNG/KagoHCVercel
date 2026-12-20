import React, { useRef, useState } from "react";

/**
 * Supporting documents on a leave request — sick notes, certificates, proof.
 * Used on the employee's request form and request details, and on the reviewers'
 * leave page. Files are PDF, JPG or PNG, up to 10 MB, at most 5 per request.
 */

const API_URL = import.meta.env.VITE_API_URL || "https://employee-evaluation-kago-e63baae4d822.herokuapp.com/api/v1";
export const LEAVE_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const LEAVE_FILES_PER_REQUEST = 5;

export interface LeaveAttachment {
  id: string;
  fileName: string;
  mimeType?: string;
  fileSize?: number;
  uploadedAt?: string;
}

/** What a leave type says about documents (from GET /leave/types). */
export interface LeaveDocumentRule {
  requiresDocument?: boolean;
  /** Only needed when longer than this many days (0 = always). */
  documentAfterDays?: number;
  documentDescription?: string;
}

/** e.g. "A medical certificate (sick note) is needed for more than 2 days off." — or null. */
export function documentRequirement(rule: LeaveDocumentRule | undefined, days?: number): string | null {
  if (!rule?.requiresDocument) return null;
  const what = rule.documentDescription?.trim() || "A supporting document";
  const after = Number(rule.documentAfterDays) || 0;
  if (after > 0) {
    if (typeof days === "number" && days <= after) return null;
    return `${what} is needed for more than ${after} day${after === 1 ? "" : "s"} off.`;
  }
  return `${what} is needed for this leave type.`;
}

/** A problem with a chosen file, or null if it's fine to upload. */
export function leaveFileProblem(file: File): string | null {
  if (!/\.(pdf|jpe?g|png)$/i.test(file.name)) return `${file.name}: upload a PDF, JPG or PNG file.`;
  if (file.size > LEAVE_FILE_MAX_BYTES) return `${file.name} is larger than 10 MB.`;
  if (file.size === 0) return `${file.name} is empty.`;
  return null;
}

const authHeader = () => ({ Authorization: `Bearer ${localStorage.getItem("token") || ""}` });

export async function uploadLeaveFile(leaveId: string, file: File): Promise<LeaveAttachment> {
  const body = new FormData();
  body.append("file", file);
  const res = await fetch(`${API_URL}/leave/${leaveId}/attachments`, { method: "POST", headers: authHeader(), body });
  const data = await res.json().catch(() => ({} as any));
  if (!res.ok || data?.success === false) throw new Error(data?.message || `${file.name} couldn't be uploaded (HTTP ${res.status}).`);
  return data.data as LeaveAttachment;
}

/** Opens a stored document in a new tab. */
export async function openLeaveFile(leaveId: string, docId: string): Promise<void> {
  const tab = window.open("", "_blank");
  try {
    const res = await fetch(`${API_URL}/leave/${leaveId}/attachments/${docId}`, { headers: authHeader() });
    const data = await res.json().catch(() => ({} as any));
    const dataUrl: string | undefined = data?.data?.dataUrl;
    if (!res.ok || !dataUrl) throw new Error(data?.message || "Couldn't open the document.");
    const blob = await (await fetch(dataUrl)).blob();
    const url = URL.createObjectURL(blob);
    if (tab) tab.location.href = url; else window.open(url, "_blank");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) {
    tab?.close();
    throw e;
  }
}

const sizeText = (n?: number) => (!n ? "" : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

const btn: React.CSSProperties = {
  padding: "6px 12px", borderRadius: 8, border: "1px solid #d0d5dd", background: "#fff",
  fontSize: 13, fontWeight: 600, color: "#344054", cursor: "pointer",
};

/** On the request form: choose files to attach once the request is submitted. */
export const LeaveFilePicker: React.FC<{
  files: File[];
  onChange: (files: File[]) => void;
  requirement?: string | null;
}> = ({ files, onChange, requirement }) => {
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState("");
  const add = (list: FileList | null) => {
    setProblem("");
    const next = [...files];
    for (const f of Array.from(list || [])) {
      const p = leaveFileProblem(f);
      if (p) { setProblem(p); continue; }
      if (next.length >= LEAVE_FILES_PER_REQUEST) { setProblem(`Up to ${LEAVE_FILES_PER_REQUEST} documents per request.`); break; }
      next.push(f);
    }
    onChange(next);
  };
  return (
    <div>
      {requirement && (
        <div style={{ marginBottom: 8, padding: "8px 12px", borderRadius: 8, background: "#fffaeb", border: "1px solid #fedf89", color: "#93370d", fontSize: 13 }}>
          {requirement} You can attach it now or add it later from the request.
        </div>
      )}
      {files.map((f, i) => (
        <div key={`${f.name}-${i}`} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 0", fontSize: 13, color: "#344054" }}>
          <span aria-hidden="true">📎</span>
          <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={f.name}>{f.name}</span>
          <span style={{ color: "#98a2b3" }}>{sizeText(f.size)}</span>
          <button type="button" style={btn} aria-label={`Remove ${f.name}`} onClick={() => onChange(files.filter((_, j) => j !== i))}>Remove</button>
        </div>
      ))}
      <button type="button" style={btn} onClick={() => input.current?.click()}>+ Attach document</button>
      <span style={{ marginLeft: 8, fontSize: 12, color: "#98a2b3" }}>PDF, JPG or PNG · up to 10 MB</span>
      <input ref={input} type="file" multiple accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" style={{ display: "none" }}
        onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      {problem && <div style={{ marginTop: 6, fontSize: 13, color: "#b42318" }}>{problem}</div>}
    </div>
  );
};

/**
 * On a submitted request: the documents (open them), a warning if a required one
 * is missing, and "Add document" for people allowed to add one.
 */
export const LeaveAttachmentsPanel: React.FC<{
  leaveId: string;
  attachments?: LeaveAttachment[];
  canAdd: boolean;
  requirement?: string | null;
  /** Older requests may hold a plain link instead. */
  legacyLink?: string;
  onChanged?: (attachments: LeaveAttachment[]) => void;
}> = ({ leaveId, attachments, canAdd, requirement, legacyLink, onChanged }) => {
  const [list, setList] = useState<LeaveAttachment[]>(attachments || []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const missing = !!requirement && list.length === 0 && !legacyLink;

  const upload = async (file?: File) => {
    if (!file) return;
    setError("");
    const p = leaveFileProblem(file);
    if (p) { setError(p); return; }
    setBusy(true);
    try {
      const added = await uploadLeaveFile(leaveId, file);
      const next = [...list, added];
      setList(next);
      onChanged?.(next);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      {missing && (
        <div style={{ marginBottom: 8, padding: "8px 12px", borderRadius: 8, background: "#fffaeb", border: "1px solid #fedf89", color: "#93370d", fontSize: 13 }}>
          ⚠ Document missing. {requirement}
        </div>
      )}
      {list.length === 0 && !legacyLink && !missing && <div style={{ fontSize: 13, color: "#98a2b3" }}>No documents attached.</div>}
      {legacyLink && (
        <a href={legacyLink} target="_blank" rel="noopener noreferrer" style={{ display: "inline-block", fontSize: 13, fontWeight: 500, color: "#1570ef", marginBottom: 6 }}>📎 View attachment</a>
      )}
      {list.map((a) => (
        <div key={a.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 0", fontSize: 13, color: "#344054" }}>
          <span aria-hidden="true">📎</span>
          <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={a.fileName}>{a.fileName}</span>
          <span style={{ color: "#98a2b3" }}>{sizeText(a.fileSize)}</span>
          <button type="button" style={btn} onClick={() => openLeaveFile(leaveId, a.id).catch((e) => setError(e.message))}>Open</button>
        </div>
      ))}
      {canAdd && list.length < LEAVE_FILES_PER_REQUEST && (
        <div style={{ marginTop: 6 }}>
          <button type="button" style={{ ...btn, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={() => input.current?.click()}>
            {busy ? "Uploading…" : "+ Add document"}
          </button>
          <input ref={input} type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" style={{ display: "none" }}
            onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
        </div>
      )}
      {error && <div style={{ marginTop: 6, fontSize: 13, color: "#b42318" }}>{error}</div>}
    </div>
  );
};
