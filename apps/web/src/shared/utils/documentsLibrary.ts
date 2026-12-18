/**
 * Documents Library — shared, frontend-only utilities.
 *
 * The Owner uploads company documents (employment conditions, policies,
 * benefits, etc.) that every employee can see under /employee/documents.
 * Payslips are represented as a first-class document category so the
 * "Latest payslip" feature can share the same storage shape.
 *
 * Persistence is intentionally client-side (localStorage) so the frontend
 * can be built and demoed while the backend team wires the real API.
 * When the backend is ready, only the functions in this file need to be
 * swapped to fetch/mutate over HTTP — the UI code stays untouched.
 */

import { API_URL } from "./employee";
import type React from "react";
import {
  FileText, ShieldCheck, HeartHandshake, GraduationCap,
  Landmark, Receipt, FileArchive,
} from "lucide-react";

/* ─────────────────────────────────────────────────────────────────────────
 * API Integration (NEW)
 * ─────────────────────────────────────────────────────────────────────────
 */

const getToken = (): string | null => {
  if (typeof window === "undefined") return null;
  return localStorage.getItem("token");
};

const apiRequest = async (endpoint: string, options: RequestInit = {}): Promise<any> => {
  const token = getToken();
  const headers: HeadersInit = {
    "Content-Type": "application/json",
    ...options.headers,
  };

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_URL}${endpoint}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: "API request failed" }));
    throw new Error(error.message || "API request failed");
  }

  return response.json();
};

/**
 * HR / owner / manager: the documents a specific employee can see (sent to them,
 * or to everyone), with that employee's signing status.
 * Not the same as loadOrgDocumentsAsync, which returns the logged-in user's own documents.
 */
export const loadDocumentsForEmployee = async (employeeId: string): Promise<OrgDocument[]> => {
  try {
    const result = await apiRequest(`/documents/employee/${encodeURIComponent(employeeId)}/documents`);
    return (result.data || []).map((doc: any): OrgDocument => ({
      id: doc._id || doc.id,
      _id: doc._id,
      title: doc.title,
      description: doc.description,
      category: doc.category || "Other",
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      size: doc.fileSize || doc.size || 0,
      dataUrl: doc.dataUrl || "",
      uploadedAt: doc.uploadedAt || doc.createdAt,
      uploadedBy: doc.uploadedBy?.firstName
        ? `${doc.uploadedBy.firstName} ${doc.uploadedBy.lastName}`
        : "HR",
      audience: "all",
      requiresSignature: !!doc.requiresSignature,
      signatureDueDate: doc.signatureDueDate || null,
      mySignature: doc.mySignature || null,
    }));
  } catch (error) {
    console.error("[documentsLibrary] Error loading documents for employee:", error);
    return [];
  }
};

export const loadOrgDocumentsAsync = async (): Promise<OrgDocument[]> => {
  try {
    const result = await apiRequest("/documents/employee");
    return (result.data || []).map((doc: any) => ({
      id: doc._id || doc.id,
      _id: doc._id,
      title: doc.title,
      description: doc.description,
      category: doc.category || "Other",
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      size: doc.fileSize || doc.size || 0,
      dataUrl: doc.dataUrl || "",
      uploadedAt: doc.uploadedAt || doc.createdAt,
      uploadedBy: doc.uploadedBy?.firstName
        ? `${doc.uploadedBy.firstName} ${doc.uploadedBy.lastName}`
        : "HR",
      audience: "all",
      requiresSignature: !!doc.requiresSignature,
      signatureDueDate: doc.signatureDueDate || null,
      mySignature: doc.mySignature || null,
    }));
  } catch (error) {
    console.error("[documentsLibrary] Error loading employee documents:", error);
    return [];
  }
};

export const getEmployeeDocument = async (id: string): Promise<OrgDocument | null> => {
  const mapDoc = (doc: any): OrgDocument => ({
    id: doc._id || doc.id,
    _id: doc._id,
    title: doc.title,
    description: doc.description,
    category: doc.category || "Other",
    fileName: doc.fileName,
    mimeType: doc.mimeType,
    size: doc.fileSize || doc.size || 0,
    dataUrl: doc.dataUrl || "",
    uploadedAt: doc.uploadedAt || doc.createdAt,
    uploadedBy: doc.uploadedBy?.firstName
      ? `${doc.uploadedBy.firstName} ${doc.uploadedBy.lastName}`
      : "HR",
    audience: "all",
  });

  try {
    const result = await apiRequest(`/documents/employee/${encodeURIComponent(id)}`);
    if (result.data) return mapDoc(result.data);
  } catch (error) {
    console.error("[documentsLibrary] Employee document fetch failed:", error);
  }

  try {
    const result = await apiRequest(`/documents/${encodeURIComponent(id)}`);
    if (result.data) return mapDoc(result.data);
  } catch (error) {
    console.error("[documentsLibrary] Owner document fetch failed:", error);
  }

  return null;
};

export const loadOrgDocumentsOwner = async (): Promise<OrgDocument[]> => {
  try {
    const result = await apiRequest("/documents");
    return (result.data || []).map((doc: any) => ({
      id: doc._id || doc.id,
      _id: doc._id,
      title: doc.title,
      description: doc.description,
      category: doc.category || "Other",
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      size: doc.fileSize || doc.size || 0,
      dataUrl: doc.dataUrl || "",
      uploadedAt: doc.uploadedAt || doc.createdAt,
      uploadedBy: doc.uploadedBy?.firstName
        ? `${doc.uploadedBy.firstName} ${doc.uploadedBy.lastName}`
        : "System",
      audience: "all",
      requiresSignature: !!doc.requiresSignature,
      signatureDueDate: doc.signatureDueDate || null,
      signedCount: doc.signedCount ?? 0,
      recipientEmployeeIds: Array.isArray(doc.recipientEmployeeIds) ? doc.recipientEmployeeIds.map(String) : [],
    }));
  } catch (error) {
    console.error("[documentsLibrary] Error loading documents:", error);
    return [];
  }
};

export const uploadDocument = async (
  file: File,
  title: string,
  description: string,
  category: DocCategory,
  options: { requiresSignature?: boolean; signatureDueDate?: string; employeeIds?: string[] } = {},
): Promise<OrgDocument> => {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("title", title);
  formData.append("description", description || "");
  formData.append("category", category);
  if (options.employeeIds?.length) {
    // Only these employees will see the document (and be asked to sign it).
    formData.append("employeeIds", JSON.stringify(options.employeeIds));
  }
  if (options.requiresSignature) {
    formData.append("requiresSignature", "true");
    if (options.signatureDueDate) formData.append("signatureDueDate", options.signatureDueDate);
  }

  const token = getToken();
  const response = await fetch(`${API_URL}/documents/upload`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: formData,
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: "Upload failed" }));
    throw new Error(error.message || "Upload failed");
  }

  const result = await response.json();
  const doc = result.data;

  return {
    id: doc._id || doc.id,
    _id: doc._id,
    title: doc.title,
    description: doc.description,
    category: doc.category || "Other",
    fileName: doc.fileName,
    mimeType: doc.mimeType,
    size: doc.fileSize || doc.size || 0,
    dataUrl: doc.dataUrl || "",
    uploadedAt: doc.uploadedAt || doc.createdAt,
    uploadedBy: "You",
    audience: "all",
    requiresSignature: !!doc.requiresSignature,
    signatureDueDate: doc.signatureDueDate || null,
    signedCount: 0,
    recipientEmployeeIds: Array.isArray(doc.recipientEmployeeIds) ? doc.recipientEmployeeIds.map(String) : [],
  };
};

export interface DocumentRecipientOption { id: string; name: string; department: string; email?: string }

/** HR: employees to choose from when sending a document to selected people. */
export const loadDocumentRecipientOptions = async (): Promise<DocumentRecipientOption[]> => {
  const result = await apiRequest("/employees");
  const list: any[] = Array.isArray(result?.data) ? result.data : Array.isArray(result) ? result : [];
  return list
    .filter(e => e && (e._id || e.id) && e.employmentStatus !== "terminated")
    .map(e => ({
      id: String(e._id || e.id),
      name: `${e.firstName || ""} ${e.lastName || ""}`.trim() || e.email || "Employee",
      department: typeof e.department === "object" ? (e.department?.name || "") : String(e.department || ""),
      email: e.email,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
};

/* ─── Document signing ─────────────────────────────────────────────────────── */

/** Employee signs a document: typed full name + drawn signature (PNG data URL). */
export const signDocument = async (
  id: string,
  payload: { signerName: string; signatureImage: string; agree: boolean },
): Promise<{ signedAt: string; signerName: string }> => {
  const token = getToken();
  const response = await fetch(`${API_URL}/documents/employee/${id}/sign`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(payload),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.message || "Signing failed. Please try again.");
  return body.data;
};

/** Download a file from the API (e.g. a PDF) using the logged-in user's token. */
const downloadFromApi = async (endpoint: string, fallbackName: string): Promise<void> => {
  const token = getToken();
  const response = await fetch(`${API_URL}${endpoint}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.message || "Download failed.");
  }
  const blob = await response.blob();
  const disposition = response.headers.get("Content-Disposition") || "";
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = match?.[1] || fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

/** Employee: download the signing certificate for a document they signed. */
export const downloadMySignatureCertificate = (documentId: string) =>
  downloadFromApi(`/documents/employee/${documentId}/signature-certificate`, "signature-certificate.pdf");

export interface DocumentSignatureSummary {
  requiresSignature: boolean;
  dueDate: string | null;
  signed: Array<{ id: string; employeeId: string; employeeName: string; department?: string; signerName: string; signedAt: string }>;
  pending: Array<{ employeeId: string; employeeName: string; department?: string; email?: string }>;
}

/** HR: who has signed a document and who still needs to. */
export const loadDocumentSignatures = async (documentId: string): Promise<DocumentSignatureSummary> => {
  const result = await apiRequest(`/documents/${documentId}/signatures`);
  return result.data;
};

/** HR: download any signer's certificate. */
export const downloadSignatureCertificate = (documentId: string, signatureId: string) =>
  downloadFromApi(`/documents/${documentId}/signatures/${signatureId}/certificate`, "signature-certificate.pdf");

export const deleteDocument = async (id: string): Promise<boolean> => {
  try {
    const result = await apiRequest(`/documents/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    return result.success !== false;
  } catch (error) {
    console.error("[documentsLibrary] Error deleting document:", error);
    return false;
  }
};

/* ─────────────────────────────────────────────────────────────────────────
 * Types
 * ────────────────────────────────────────────────────────────────────── */

export type DocCategory =
  | "Employment"
  | "Policy"
  | "Benefits"
  | "Compliance"
  | "Training"
  | "Payslip"
  | "Other";

export interface OrgDocument {
  id: string;
  _id?: string;
  title: string;
  description?: string;
  category: DocCategory;
  fileName: string;
  mimeType: string;
  size: number;         // bytes
  dataUrl: string;      // base64 data URL (temp frontend storage)
  uploadedAt: string;   // ISO
  uploadedBy?: string;
  /** Reserved for future per-employee scoping. Defaults to "all". */
  audience?: "all";
  /** Employees must sign this document. */
  requiresSignature?: boolean;
  signatureDueDate?: string | null;
  /** Employee view: when the logged-in employee signed it, if they have. */
  mySignature?: { signedAt: string; signerName: string } | null;
  /** HR view: how many employees have signed it. */
  signedCount?: number;
  /** HR view: sent only to these employees (empty = everyone). */
  recipientEmployeeIds?: string[];
}

import type { PayslipData } from "./payslipPdf";

export interface PayslipMeta {
  id: string;
  period: string;      // e.g. "October 2025"
  issueDate: string;   // ISO
  gross: number;
  net: number;
  currency: string;    // e.g. "R"
  fileName: string;
  /**
   * Full structured payslip payload used to render the PDF on demand.
   * Kept optional for backward compatibility with anything that only
   * needs the summary fields above.
   */
  data?: PayslipData;
}

/* ─────────────────────────────────────────────────────────────────────────
 * Category metadata (icon + tint) — sourced from the Kago accent palette
 * used elsewhere in the app so the UI stays cohesive.
 * ────────────────────────────────────────────────────────────────────── */

export const CATEGORY_META: Record<
  DocCategory,
  { label: string; icon: React.ComponentType<any>; color: string; bg: string; blurb: string }
> = {
  Employment: {
    label: "Employment",
    icon: FileText,
    color: "#0369A1",
    bg: "rgba(3,105,161,0.10)",
    blurb: "Contracts, offer letters, employment conditions",
  },
  Policy: {
    label: "Company Policy",
    icon: ShieldCheck,
    color: "#7C3AED",
    bg: "rgba(124,58,237,0.10)",
    blurb: "Code of conduct, IT & remote-work policies",
  },
  Benefits: {
    label: "Benefits",
    icon: HeartHandshake,
    color: "#059669",
    bg: "rgba(5,150,105,0.10)",
    blurb: "Medical aid, pension, wellness programmes",
  },
  Compliance: {
    label: "Compliance",
    icon: Landmark,
    color: "#B45309",
    bg: "rgba(180,83,9,0.10)",
    blurb: "BCEA, POPIA, health & safety notices",
  },
  Training: {
    label: "Training",
    icon: GraduationCap,
    color: "#DB2777",
    bg: "rgba(219,39,119,0.10)",
    blurb: "Handbooks, onboarding & course materials",
  },
  Payslip: {
    label: "Payslip",
    icon: Receipt,
    color: "#E6614F",
    bg: "rgba(230,97,79,0.12)",
    blurb: "Monthly earning statements",
  },
  Other: {
    label: "Other",
    icon: FileArchive,
    color: "#475569",
    bg: "rgba(71,85,105,0.10)",
    blurb: "Miscellaneous documents",
  },
};

export const CATEGORY_ORDER: DocCategory[] = [
  "Employment", "Policy", "Benefits", "Compliance", "Training", "Payslip", "Other",
];

/* ─────────────────────────────────────────────────────────────────────────
 * Constraints
 * ────────────────────────────────────────────────────────────────────── */

/** Per-file cap. Base64 in localStorage is expensive; keep it sane. */
export const MAX_FILE_BYTES = 4 * 1024 * 1024; // 4 MB

export const ACCEPTED_MIME =
  ".pdf,.doc,.docx,.txt,.png,.jpg,.jpeg,application/pdf," +
  "application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document," +
  "text/plain,image/png,image/jpeg";

/* ─────────────────────────────────────────────────────────────────────────
 * Formatting helpers
 * ────────────────────────────────────────────────────────────────────── */

export const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

export const formatDate = (iso: string): string => {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      day: "2-digit", month: "short", year: "numeric",
    });
  } catch { return iso; }
};

export const formatMoney = (n: number, currency = "R"): string =>
  `${currency} ${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/* ─────────────────────────────────────────────────────────────────────────
 * File → base64 data URL
 * ────────────────────────────────────────────────────────────────────── */

export const fileToDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

/** Trigger a browser download for a data URL / URL. */
export const downloadDataUrl = (dataUrl: string, fileName: string): void => {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
};

/* ─────────────────────────────────────────────────────────────────────────
 * Storage (localStorage today, HTTP tomorrow)
 * ────────────────────────────────────────────────────────────────────── */

const DOCS_KEY = "kago:orgDocuments";
const PAYSLIP_KEY = "kago:latestPayslip";

export const loadOrgDocuments = (): OrgDocument[] => {
  try {
    const raw = localStorage.getItem(DOCS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
};

export const saveOrgDocuments = (docs: OrgDocument[]): void => {
  try { localStorage.setItem(DOCS_KEY, JSON.stringify(docs)); }
  catch (err) {
    console.warn("[documentsLibrary] Failed to persist documents:", err);
  }
};

export const loadLatestPayslip = (): PayslipMeta | null => {
  try {
    const raw = localStorage.getItem(PAYSLIP_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as PayslipMeta;
  } catch { return null; }
};

export const saveLatestPayslip = (slip: PayslipMeta | null): void => {
  try {
    if (slip == null) localStorage.removeItem(PAYSLIP_KEY);
    else localStorage.setItem(PAYSLIP_KEY, JSON.stringify(slip));
  } catch (err) {
    console.warn("[documentsLibrary] Failed to persist payslip:", err);
  }
};

/**
 * A stored payslip (from the API) → the data the payslip PDF template needs.
 * Used by the employee's Documents page AND the owner/manager Payroll page,
 * so both produce exactly the same payslip.
 */
export const payslipDocToMeta = (doc: any): PayslipMeta => {
  const line = (label: string, amount: unknown) => ({ label, amount: Number(amount) || 0 });
  // "2026-11" → "November 2026"; names like "October" or "November 2026" are kept.
  const ym = /^(\d{4})-(\d{2})$/.exec(String(doc.period || ""));
  const periodLabel = ym
    ? new Date(Date.UTC(+ym[1], +ym[2] - 1, 15)).toLocaleString("en-ZA", { month: "long", year: "numeric", timeZone: "UTC" })
    : doc.period;
  const otherAllowances = Number(doc.allowances?.other) || 0;
  const overtime = Number(doc.overtime?.amount) || 0;
  const extraWork = Number(doc.bonus) || 0;
  const earnings = [
    line("Basic Salary", doc.basicSalary),
    line("Housing Allowance", doc.allowances?.housing),
    line("Transport Allowance", doc.allowances?.transport),
    line("Medical Allowance", doc.allowances?.medical),
    // Only shown when there is something to show.
    ...(otherAllowances ? [line("Other Allowances", otherAllowances)] : []),
    ...(overtime ? [line(`Overtime (${Math.round((Number(doc.overtime?.hours) || 0) * 100) / 100} h)`, overtime)] : []),
    ...(extraWork ? [line("Weekend & Public Holiday Work", extraWork)] : []),
  ];
  const deductions = [
    line("PAYE", doc.deductions?.paye),
    line("UIF", doc.deductions?.uif),
    ...(Number(doc.deductions?.pension) ? [line("Pension", doc.deductions.pension)] : []),
    ...(Number(doc.deductions?.medicalAid) ? [line("Medical Aid", doc.deductions.medicalAid)] : []),
    ...(Number(doc.deductions?.other) ? [line("Other Deductions", doc.deductions.other)] : []),
  ];
  return {
    id: doc._id || doc.id,
    period: doc.period || "",
    issueDate: doc.payDate || doc.createdAt || new Date().toISOString(),
    gross: doc.grossEarnings || doc.gross || 0,
    net: doc.netPay || doc.net || 0,
    currency: doc.currency || "R",
    fileName: `Payslip_${doc.employeeSnapshot?.employeeNumber ? `${doc.employeeSnapshot.employeeNumber}_` : ""}${doc.period || "current"}.pdf`,
    data: {
      reference: doc._id,
      period: periodLabel,
      periodStart: doc.periodStart,
      periodEnd: doc.periodEnd,
      payDate: doc.payDate,
      currency: doc.currency || "R",
      employer: doc.employerSnapshot || {
        name: "Kago Human Capital",
        registrationNo: "",
        payeReference: "",
        address: "",
      },
      employee: doc.employeeSnapshot || {
        name: "Employee",
        employeeNumber: "",
        idNumber: "",
        department: "",
        position: "",
        bank: "",
        accountLast4: "",
        paymentMethod: "EFT",
      },
      earnings,
      deductions,
      ytd: doc.ytd || { gross: 0, tax: 0, net: 0 },
      leaveBalances: [],
      notes: payslipTimeNote(doc),
    },
  } as PayslipMeta;
};

/** "Time: 168.5 h worked · 2.0 h overtime · Unpaid breaks 5 h 30 m (40 m during overtime)." (same wording as the PDF) */
function payslipTimeNote(doc: any): string {
  const base = "This is a computer-generated payslip.";
  const t = doc?.timeSummary;
  if (!t || !(Number(t.hoursWorked) > 0)) return base; // payslips from before this change
  const hm = (minutes: number) => {
    const m = Math.round(Number(minutes) || 0);
    return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} m` : `${m} m`;
  };
  const parts = [`${Number(t.hoursWorked).toFixed(1)} h worked`];
  if (Number(t.overtimeHours) > 0) parts.push(`${Number(t.overtimeHours).toFixed(1)} h overtime`);
  if (Number(t.breakMinutes) > 0) {
    parts.push(`Unpaid breaks ${hm(t.breakMinutes)}${Number(t.overtimeBreakMinutes) > 0 ? ` (${hm(t.overtimeBreakMinutes)} during overtime)` : ""}`);
  }
  return `Time: ${parts.join(" · ")}. ${base}`;
}

export const loadLatestPayslipAsync = async (): Promise<PayslipMeta | null> => {
  try {
    const result = await apiRequest("/payroll/employee/payslips/latest");
    const doc = result.data;
    if (!doc) return null;
    return payslipDocToMeta(doc);
  } catch (error) {
    console.error("[documentsLibrary] Error loading latest payslip:", error);
    return null;
  }
};

/** Owner / payroll / HR: an employee's stored payslips, newest first, ready for the PDF template. */
export const loadEmployeePayslipsForOwner = async (employeeId: string): Promise<PayslipMeta[]> => {
  const result = await apiRequest(`/payroll/payslips?employeeId=${encodeURIComponent(employeeId)}`);
  const list: any[] = Array.isArray(result?.data) ? result.data : [];
  return list.map(payslipDocToMeta);
};

/* ─────────────────────────────────────────────────────────────────────────
 * ID generation
 * ────────────────────────────────────────────────────────────────────── */

export const newId = (): string =>
  `doc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

/* ─────────────────────────────────────────────────────────────────────────
 * Demo payslip — returns a rich, structured `PayslipData` payload so the
 * PDF renderer can produce a professional statement end-to-end during
 * frontend development. When the backend ships, swap `loadLatestPayslip()`
 * for a real API call and this function can be removed.
 * ────────────────────────────────────────────────────────────────────── */

export const demoPayslip = (employeeName = "Employee"): PayslipMeta => {
  const now = new Date();
  const monthName = now.toLocaleString("en-ZA", { month: "long" });
  const year = now.getFullYear();
  const monthIdx = now.getMonth();
  const monthsPaid = monthIdx + 1;

  const basic = 28450;
  const travel = 1500;
  const bonus = 0;
  const overtime = 0;

  const paye = 5432.10;
  const uif = 177.72;
  const medical = 653.61;
  const pension = basic * 0.075;

  const gross = basic + travel + bonus + overtime;
  const totalDed = paye + uif + medical + pension;
  const net = gross - totalDed;

  const periodStart = new Date(year, monthIdx, 1).toISOString();
  const periodEnd   = new Date(year, monthIdx + 1, 0).toISOString();
  const payDate     = new Date(year, monthIdx, 25).toISOString();
  const reference   = `PS-${now.getTime().toString(36).toUpperCase()}`;

  const data: PayslipData = {
    reference,
    period: `${monthName} ${year}`,
    periodStart,
    periodEnd,
    payDate,
    currency: "R",
    employer: {
      name: "Kago Human Capital",
      registrationNo: "2021/123456/07",
      payeReference: "7010123456",
      address: "1st Floor, Sandton Central, Johannesburg, 2196",
    },
    employee: {
      name: employeeName,
      employeeNumber: "EMP-00042",
      idNumber: "9101015800086",
      department: "Engineering",
      position: "Software Engineer",
      bank: "Standard Bank",
      accountLast4: "4321",
      paymentMethod: "EFT",
    },
    earnings: [
      { label: "Basic salary",     amount: basic },
      { label: "Travel allowance", amount: travel },
      { label: "Overtime",         amount: overtime },
      { label: "Bonus",            amount: bonus },
    ],
    deductions: [
      { label: "PAYE",           amount: paye },
      { label: "UIF (1%)",       amount: uif },
      { label: "Medical aid",    amount: medical },
      { label: "Pension (7.5%)", amount: pension },
    ],
    ytd: {
      gross: gross * monthsPaid,
      tax:   paye * monthsPaid,
      net:   net * monthsPaid,
    },
    leaveBalances: [
      { label: "Annual",       days: 15 },
      { label: "Sick",         days: 12 },
      { label: "Family Resp.", days: 3 },
    ],
    notes: "This is a computer-generated payslip and does not require a signature.",
  };

  return {
    id: `ps_${now.getTime()}`,
    period: `${monthName} ${year}`,
    issueDate: now.toISOString(),
    gross,
    net,
    currency: "R",
    fileName: `Payslip-${monthName}-${year}.pdf`,
    data,
  };
};
