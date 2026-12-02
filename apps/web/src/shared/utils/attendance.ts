import { useState, useEffect, useCallback, useMemo } from "react";

// =============================================================================
// API Configuration
// =============================================================================
declare global {
  interface ImportMetaEnv {
    readonly VITE_API_URL?: string;
  }

  interface ImportMeta {
    readonly env: ImportMetaEnv;
  }
}

const API_URL = import.meta.env.VITE_API_URL || 'https://employee-evaluation-kago-e63baae4d822.herokuapp.com/api/v1';

// =============================================================================
// TYPES (same as before)
// =============================================================================

export type AttendanceStatus =
  | "present"
  | "absent"
  | "late"
  | "leave"
  | "holiday"
  | "half_day";

export type AlertType = "success" | "error" | "info";
export type DateRangeKey = "all" | "today" | "week" | "month" | "last_month" | "year";

export interface AttendanceBreak {
  type:     string;
  start:    string | null;
  end:      string | null;
  duration: number;
}

export interface AttendanceRecord {
  id:         number;
  date:       string;
  status:     AttendanceStatus;
  clock_in:   string | null;
  clock_out:  string | null;
  work_hours: number | null;
  /** Hours past the standard day, as calculated by the backend at clock-out. */
  overtime_hours?: number | null;
  note?:      string;
  breaks?:            AttendanceBreak[];
  total_break_time?:  number;
  /** Break minutes taken during overtime (after the standard day's work); from the server. */
  overtime_break_minutes?: number;
}

export interface ClockState {
  clockedIn:    boolean;
  clockInTime:  string | null;
  clockOutTime: string | null;
  sessionHours: number | null;
}

export interface MonthStats {
  total:    number;
  present:  number;
  late:     number;
  absent:   number;
  leave:    number;
  avgHours: number;
  rate:     number;
}

export interface ManagerAttendanceRecord {
  attendance_id: number;
  employee_id:   string;
  employee_code: string;
  full_name:     string;
  department:    string;
  position:      string;
  status:        AttendanceStatus;
  clock_in:      string | null;
  clock_out:     string | null;
  work_hours:    number | null;
  date:          string;
  breaks:            AttendanceBreak[];
  total_break_time:  number;
  overtime_break_minutes?: number;
  /** Hours past the standard day, from the server at clock-out. */
  overtime_hours?: number | null;
}

export interface Employee {
  employee_id:   string;
  employee_code: string;
  full_name:     string;
  department:    string;
  position:      string;
  email:         string;
  status:        "active" | "inactive";
}

export interface AttendanceStats {
  totalEmployees:  number;
  todayPresent:    number;
  todayAbsent:     number;
  todayLate:       number;
  todayPercentage: number;
  monthlyAverage:  number;
}

export interface ManagerFilters {
  search:    string;
  status:    AttendanceStatus | "";
  dateRange: DateRangeKey;
  dept:      string;
}

export interface Toast {
  message: string;
  type:    AlertType;
}

export interface ClockLocationPayload {
  latitude: number;
  longitude: number;
  accuracy?: number;
  optedIn: boolean;
}
// =============================================================================
// UTILITIES (same as before)
// =============================================================================



// Helper: Convert API date to local date string (YYYY-MM-DD)
export function toLocalDateStr(raw: string | Date): string {
  const d = typeof raw === "string" ? new Date(raw) : raw;
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * The backend stores "on-leave", "half-day" and "remote"; the page's filters,
 * colours and counts use "leave", "half_day" and "present". Without this the
 * Leave and Half-day filters never matched anything.
 */
export function normalizeAttendanceStatus(raw: unknown): AttendanceStatus {
  const s = String(raw || "").toLowerCase().replace(/-/g, "_");
  if (s === "on_leave" || s === "leave") return "leave";
  if (s === "half_day") return "half_day";
  if (s === "remote" || s === "present") return "present";
  if (s === "late" || s === "absent" || s === "holiday") return s as AttendanceStatus;
  return "present";
}

export function todayISO(): string {
  return toLocalDateStr(new Date());
}

export function isWeekend(d: Date): boolean {
  return d.getDay() === 0 || d.getDay() === 6;
}

export function addDays(base: Date, delta: number): Date {
  const d = new Date(base);
  d.setDate(base.getDate() + delta);
  return d;
}

export function captureLocation(): Promise<{ latitude: number; longitude: number; accuracy?: number } | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) { resolve(null); return; }
    navigator.geolocation.getCurrentPosition(
      pos => resolve({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
      }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 },
    );
  });
}

/** Label for a clock-out cell. An empty clock-out means different things
 *  depending on whether the person clocked in and whether the day is over. */
export function fmtClockOut(
  clockOut: string | null | undefined,
  clockIn: string | null | undefined,
  date?: string | null,
): string {
  if (clockOut) return fmtTime(clockOut);
  if (!clockIn) return "—";
  return !date || date.slice(0, 10) === todayISO() ? "In progress" : "Not clocked out";
}

export function fmtTime(raw: string | null | undefined): string {
  if (!raw) return "Not clocked in";

  // If already includes AM/PM (e.g., from legacy input), preserve with normalization.
  const ampmMatch = raw.match(/^(\d{1,2}:\d{2})\s*(AM|PM)$/i);
  if (ampmMatch) {
    const [_, hm, suffix] = ampmMatch;
    return `${hm} ${suffix.toUpperCase()}`;
  }

  const [hStr, mStr] = raw.split(":");
  const h = parseInt(hStr, 10);
  if (Number.isNaN(h) || !mStr) return raw;
  return `${h % 12 === 0 ? 12 : h % 12}:${mStr} ${h >= 12 ? "PM" : "AM"}`;
}

export function time24(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function fmtDate(
  dateStr: string,
  options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" },
  locale = "en-ZA"
): string {
  return new Date(dateStr).toLocaleDateString(locale, options);
}

export function fmtElapsed(totalSeconds: number): string {
  const s = Math.max(0, totalSeconds);
  return `${pad2(Math.floor(s / 3600))}:${pad2(Math.floor((s % 3600) / 60))}:${pad2(s % 60)}`;
}

export function calcWorkHours(clockIn: string, clockOut: string): number {
  const [ih, im] = clockIn.split(":").map(Number);
  const [oh, om] = clockOut.split(":").map(Number);
  return parseFloat(((oh * 60 + om - ih * 60 - im) / 60).toFixed(2));
}

/* ─────────────────────────────────────────────────────────────────────────
 * Work schedule — stored on the SERVER per company (GET/PUT
 * /attendance/work-schedule), so every user and device sees the same hours and
 * the server marks late clock-ins with it. The browser copy below is only a
 * cache so pages can show the hours instantly.
 *
 * Lets the Owner (Organisation settings → Working Hours) pin the expected
 * arrival / departure time so that
 * any employee whose clock-in is later than `arrivalTime + graceMinutes`
 * is automatically reclassified as "late" in the Manager Attendance UI.
 *
 * Stored in localStorage under "kago.workSchedule" and exposed via
 * `useWorkSchedule()` with a custom event so all subscribed components
 * (Manager dashboards, employee attendance views) re-render together.
 * ────────────────────────────────────────────────────────────────────── */

export interface WorkSchedule {
  arrivalTime:   string; // HH:MM (24h) — expected clock-in
  departureTime: string; // HH:MM (24h) — expected clock-out
  graceMinutes:  number; // grace window after arrivalTime before "late"
}

/** Hours an employee must work in a day before the rest counts as overtime. */
export const STANDARD_HOURS_PER_DAY = 8;

/**
 * Extra hours worked on a finished day. Uses the backend's figure (which follows
 * the company's overtime settings) and falls back to hours past the standard day.
 */
export function extraHoursFor(record: AttendanceRecord, standardHours = STANDARD_HOURS_PER_DAY): number {
  if (!record.clock_out) return 0;
  const fromApi = Number(record.overtime_hours);
  const extra = Number.isFinite(fromApi) && fromApi > 0
    ? fromApi
    : Math.max(0, (record.work_hours ?? 0) - standardHours);
  return Math.round(extra * 100) / 100;
}

export const DEFAULT_WORK_SCHEDULE: WorkSchedule = {
  arrivalTime:   "08:30",
  departureTime: "17:30",
  graceMinutes:  0,
};

const WORK_SCHEDULE_KEY   = "kago.workSchedule";
const WORK_SCHEDULE_EVENT = "kago:work-schedule-changed";

export function loadWorkSchedule(): WorkSchedule {
  if (typeof window === "undefined") return DEFAULT_WORK_SCHEDULE;
  try {
    const raw = window.localStorage.getItem(WORK_SCHEDULE_KEY);
    if (!raw) return DEFAULT_WORK_SCHEDULE;
    const parsed = JSON.parse(raw) as Partial<WorkSchedule>;
    return {
      arrivalTime:   typeof parsed.arrivalTime   === "string" ? parsed.arrivalTime   : DEFAULT_WORK_SCHEDULE.arrivalTime,
      departureTime: typeof parsed.departureTime === "string" ? parsed.departureTime : DEFAULT_WORK_SCHEDULE.departureTime,
      graceMinutes:  Number.isFinite(parsed.graceMinutes as number)
        ? Math.max(0, Math.min(180, parsed.graceMinutes as number))
        : DEFAULT_WORK_SCHEDULE.graceMinutes,
    };
  } catch {
    return DEFAULT_WORK_SCHEDULE;
  }
}

/** Updates the browser cache and tells open pages (not the server). */
export function saveWorkSchedule(s: WorkSchedule): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(WORK_SCHEDULE_KEY, JSON.stringify(s));
  window.dispatchEvent(new CustomEvent<WorkSchedule>(WORK_SCHEDULE_EVENT, { detail: s }));
}

const authHeaders = (): Record<string, string> => {
  const token = typeof window !== "undefined" ? window.localStorage.getItem("token") : null;
  return { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) };
};

/** The company's working hours from the server (null if it can't be reached). */
export async function fetchWorkSchedule(): Promise<WorkSchedule | null> {
  try {
    const res = await fetch(`${API_URL}/attendance/work-schedule`, { headers: authHeaders() });
    if (!res.ok) return null;
    const body = await res.json();
    const d = body?.data;
    if (!d?.arrivalTime) return null;
    const schedule: WorkSchedule = { arrivalTime: d.arrivalTime, departureTime: d.departureTime, graceMinutes: Number(d.graceMinutes) || 0 };
    saveWorkSchedule(schedule);
    return schedule;
  } catch {
    return null;
  }
}

/** Saves the company's working hours on the server (owner/admin/HR). Throws with the server's message. */
export async function updateWorkSchedule(next: WorkSchedule): Promise<WorkSchedule> {
  const res = await fetch(`${API_URL}/attendance/work-schedule`, {
    method: "PUT",
    headers: authHeaders(),
    body: JSON.stringify(next),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.message || "Working hours could not be saved.");
  const d = body?.data || next;
  const saved: WorkSchedule = { arrivalTime: d.arrivalTime, departureTime: d.departureTime, graceMinutes: Number(d.graceMinutes) || 0 };
  saveWorkSchedule(saved);
  return saved;
}

export function useWorkSchedule(): [WorkSchedule, (next: WorkSchedule) => Promise<WorkSchedule>] {
  const [schedule, setSchedule] = useState<WorkSchedule>(() => loadWorkSchedule());
  useEffect(() => {
    if (typeof window === "undefined") return;
    // The server's hours replace the cached copy as soon as they arrive.
    void fetchWorkSchedule().then(s => { if (s) setSchedule(s); });
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent<WorkSchedule>).detail;
      if (detail) setSchedule(detail);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === WORK_SCHEDULE_KEY) setSchedule(loadWorkSchedule());
    };
    window.addEventListener(WORK_SCHEDULE_EVENT, onChange as EventListener);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(WORK_SCHEDULE_EVENT, onChange as EventListener);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  const set = useCallback(async (next: WorkSchedule) => {
    const saved = await updateWorkSchedule(next);
    setSchedule(saved);
    return saved;
  }, []);
  return [schedule, set];
}

function timeToMinutes(t: string): number {
  if (!t) return 0;
  const [h, m] = t.split(":").map(Number);
  if (Number.isNaN(h)) return 0;
  return h * 60 + (Number.isFinite(m) ? m : 0);
}

export function isClockInLate(clockIn: string, schedule: WorkSchedule): boolean {
  return timeToMinutes(clockIn) > timeToMinutes(schedule.arrivalTime) + schedule.graceMinutes;
}

/** Re-derive a record's status from its clock-in against the schedule.
 *  Only flips between "present" ↔ "late" — absent/leave/holiday/half_day
 *  are left untouched. */
export function applyScheduleToStatus<T extends { status: AttendanceStatus; clock_in: string | null }>(
  rec: T,
  schedule: WorkSchedule,
): T {
  if (!rec.clock_in) return rec;
  if (rec.status !== "present" && rec.status !== "late") return rec;
  const late = isClockInLate(rec.clock_in, schedule);
  if (late && rec.status === "late") return rec;
  if (!late && rec.status === "present") return rec;
  return { ...rec, status: late ? "late" : "present" };
}

export function deriveStatus(
  clockInTime: string,
  schedule: WorkSchedule = DEFAULT_WORK_SCHEDULE,
): AttendanceStatus {
  return isClockInLate(clockInTime, schedule) ? "late" : "present";
}

export function isCurrentMonth(dateStr: string): boolean {
  const d = new Date(dateStr), now = new Date();
  return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
}

/**
 * Does a "YYYY-MM-DD" date fall in the chosen range? Shared by the personal and
 * team attendance pages so they always agree. Compared as calendar days.
 */
export function matchesDateRange(dateStr: string, range: DateRangeKey | string): boolean {
  if (!dateStr) return range === "all";
  const [y, m, day] = dateStr.split("-").map(Number);
  const d = new Date(y, (m || 1) - 1, day || 1); // local calendar day
  const now = new Date();
  if (range === "today")      return dateStr === todayISO();
  if (range === "week") {
    // This week: Monday to today (not "the last 7 days").
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    return dateStr >= toLocalDateStr(monday) && dateStr <= todayISO();
  }
  if (range === "month")      return isCurrentMonth(dateStr);
  if (range === "last_month") {
    const lm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    return d.getMonth() === lm.getMonth() && d.getFullYear() === lm.getFullYear();
  }
  if (range === "year")       return d.getFullYear() === now.getFullYear();
  return true;
}

// =============================================================================
// STYLE TOKENS
// =============================================================================

export const STATUS_COLORS: Record<AttendanceStatus, string> = {
  present:  "#10b981",
  absent:   "#ef4444",
  late:     "#f59e0b",
  leave:    "#3b82f6",
  holiday:  "#8b5cf6",
  half_day: "#f97316",
};

const STATUS_BADGE_MAP: Record<AttendanceStatus, React.CSSProperties> = {
  present:  { background: "#ecfdf3", color: "#027a48" },
  late:     { background: "#fffaeb", color: "#b54708" },
  absent:   { background: "#fef3f2", color: "#b42318" },
  leave:    { background: "#eff6ff", color: "#1d4ed8" },
  holiday:  { background: "#f5f3ff", color: "#6d28d9" },
  half_day: { background: "#fff7ed", color: "#c2410c" },
};

export function badgeStyle(status: string): React.CSSProperties {
  return STATUS_BADGE_MAP[status as AttendanceStatus] ?? { background: "#f3f4f6", color: "#374151" };
}

export function statusLabel(status: AttendanceStatus): string {
  return status.replace("_", " ");
}

// =============================================================================
// CSV HELPERS
// =============================================================================

function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url  = URL.createObjectURL(blob);
  const a    = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function formatBreakDetails(breaks: AttendanceBreak[] | undefined): string {
  if (!Array.isArray(breaks) || breaks.length === 0) return "";
  return breaks.map(b => `${b.type || "break"}:${b.duration || 0}m`).join("; ");
}

/**
 * Break minutes taken during overtime. The server works this out (stored at
 * clock-out, or from the break times for older records); overtime starts once
 * the standard day's hours have been WORKED (break time isn't work).
 */
export function overtimeBreakMinutes(r: { overtime_break_minutes?: number | null }): number {
  return Math.round(Number(r.overtime_break_minutes) || 0);
}

export function exportEmployeeCSV(
  records: AttendanceRecord[],
  /** Overtime requests by day, for the Overtime Status column. */
  overtimeByDate?: Map<string, { status: string; hours?: number }>,
): void {
  const header = "Date,Status,Clock In,Clock Out,Work Hours,Overtime Hours,Overtime Status,Total Break Time (minutes),Breaks During Overtime (minutes),Break Details,Note";
  const STATUS_LABELS: Record<string, string> = { approved: "Approved", rejected: "Rejected", cancelled: "Cancelled", pending: "Pending" };
  const statusLabel = (r: AttendanceRecord, extra: number) => {
    const request = overtimeByDate?.get(r.date);
    if (request) {
      const label = STATUS_LABELS[String(request.status || "").toLowerCase()] || "Pending";
      return request.hours ? `${label} (${request.hours} h requested)` : label;
    }
    return extra > 0 ? "Not requested" : "";
  };
  const rows = records.map(r => {
    const extra = extraHoursFor(r);
    return [r.date, r.status, r.clock_in ?? "N/A", r.clock_out ?? "N/A",
     r.work_hours ?? "N/A", extra > 0 ? extra.toFixed(2) : 0, statusLabel(r, extra),
     r.total_break_time ?? 0, overtimeBreakMinutes(r), formatBreakDetails(r.breaks), r.note ?? ""].map(v => `"${v}"`).join(",");
  });
  triggerDownload(`my-attendance-${todayISO()}.csv`, [header, ...rows].join("\n"), "text/csv");
}

export function exportManagerCSV(records: ManagerAttendanceRecord[]): void {
  const header = "Employee Code,Name,Department,Position,Status,Clock In,Clock Out,Work Hours,Overtime Hours,Total Break Time (minutes),Breaks During Overtime (minutes),Break Details,Date";
  // From the server at clock-out; blank while the shift is still open.
  const overtimeOf = (r: ManagerAttendanceRecord) =>
    !r.clock_out ? ""
      : typeof r.overtime_hours === "number" ? r.overtime_hours
        : r.work_hours != null ? Math.max(0, Math.round((r.work_hours - STANDARD_HOURS_PER_DAY) * 100) / 100) : "N/A";
  const rows = records.map(r =>
    [r.employee_code, r.full_name, r.department, r.position,
     r.status, r.clock_in ?? "N/A", r.clock_out ?? "N/A",
     r.work_hours ?? "N/A", overtimeOf(r), r.total_break_time ?? 0, overtimeBreakMinutes(r), formatBreakDetails(r.breaks), r.date].map(v => `"${v}"`).join(",")
  );
  triggerDownload(`attendance_export_${todayISO()}.csv`, [header, ...rows].join("\n"), "text/csv");
}

export function exportSingleRecord(row: ManagerAttendanceRecord): void {
  const content = [
    `Employee:   ${row.full_name} (${row.employee_code})`,
    `Department: ${row.department}`,
    `Position:   ${row.position}`,
    `Date:       ${row.date}`,
    `Status:     ${row.status}`,
    `Clock In:   ${row.clock_in  ?? "N/A"}`,
    `Clock Out:  ${row.clock_out ?? "N/A"}`,
    `Work Hours: ${row.work_hours != null ? row.work_hours + "h" : "N/A"}`,
    `Total Break Time: ${row.total_break_time ?? 0}m`,
    `Breaks During Overtime: ${overtimeBreakMinutes(row)}m`,
    `Break Details: ${formatBreakDetails(row.breaks) || "None"}`,
  ].join("\n");
  triggerDownload(`attendance_${row.employee_code}_${row.date}.txt`, content, "text/plain");
}

export function printAttendance(records: ManagerAttendanceRecord[]): boolean {
  const win = window.open("", "_blank");
  if (!win) return false;

  const tableRows = records.map(r => `
    <tr>
      <td>${r.full_name}</td><td>${r.employee_code}</td><td>${r.department}</td>
       <td><span class="badge badge-${r.status}">${r.status.replace("_"," ").toUpperCase()}</span></td>
       <td>${r.clock_in || '—'}</td>
<td>${r.clock_out || '—'}</td>
       <td>${r.work_hours != null ? r.work_hours + "h" : "_"}</td>
       <td>${r.total_break_time != null ? r.total_break_time + "m" : "0m"}</td>
       <td>${overtimeBreakMinutes(r)}m</td>
     </tr>`).join("");

  win.document.write(`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
    <title>Attendance Report</title>
    <style>
      body{font-family:Arial,sans-serif;margin:20px}h1{color:#2563eb}
      table{width:100%;border-collapse:collapse;margin-top:20px}
      th,td{border:1px solid #ddd;padding:10px;text-align:left}
      th{background:#2563eb;color:#fff}tr:nth-child(even){background:#f9fafb}
      .badge{padding:3px 8px;border-radius:4px;font-size:12px;font-weight:bold;color:#fff}
      .badge-present{background:#10b981}.badge-absent{background:#ef4444}
      .badge-late{background:#f59e0b}.badge-leave{background:#3b82f6}
      .badge-holiday{background:#8b5cf6}.badge-half_day{background:#f97316}
      @media print{.no-print{display:none}}
    </style></head><body>
    <h1>Attendance Report</h1>
    <p>Generated: ${new Date().toLocaleString()} &nbsp;|&nbsp; Records: ${records.length}</p>
    <button class="no-print" onclick="window.print()">Print</button>
    <table><thead><tr><th>Employee</th><th>Code</th><th>Department</th>
      <th>Status</th><th>Clock In</th><th>Clock Out</th><th>Hours</th><th>Break Time</th><th>Breaks in Overtime</th>
     </tr></thead><tbody>${tableRows}</tbody></table>
    </body></html>`);
  win.document.close();
  return true;
}

// =============================================================================
// REAL API HOOKS
// =============================================================================

// Employee Attendance Hook
export function useEmployeeAttendance() {
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [clock, setClock] = useState<ClockState>({
    clockedIn: false, clockInTime: null, clockOutTime: null, sessionHours: null
  });
  const [clockLoading, setClockLoading] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [historySearch, setHistorySearch] = useState("");
  const [historyStatus, setHistoryStatus] = useState<AttendanceStatus | "">("");
  const [historyRange, setHistoryRange] = useState<"all" | "week" | "month" | "last_month" | "year">("month");
  const [selectedRecord, setSelectedRecord] = useState<AttendanceRecord | null>(null);
    const [includeLocation, setIncludeLocation] = useState(false);
      const [locationTrackingAvailable, setLocationTrackingAvailable] = useState(false);

  const showAlert = useCallback((message: string, type: AlertType = "info") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4500);
  }, []);

  // Fetch attendance history
  const fetchHistory = useCallback(async () => {
    try {
      const token = localStorage.getItem('token');
      // scope=mine: only this person's own attendance, even for managers, HR and owners.
      const response = await fetch(`${API_URL}/attendance?scope=mine`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await response.json();
      
      // Handle multiple possible response structures
      let attendanceData: any[] = [];
      if (data.success === false) {
        // Explicit failure
        console.warn('Attendance fetch failed:', data);
        return;
      }


      
      // Try parsing different response shapes
      if (data.data?.data && Array.isArray(data.data.data)) {
        attendanceData = data.data.data;
      } else if (Array.isArray(data.data)) {
        attendanceData = data.data;
      } else if (Array.isArray(data)) {
        attendanceData = data;
      } else {
        attendanceData = [];
      }

      // Helper to format time strings (HH:MM or ISO datetime)
      const formatApiTime = (raw: string | null | undefined): string | null => {
        if (!raw) return null;
        // If it's already HH:MM((:SS)), return first 5 chars
        if (/^\d{2}:\d{2}(:\d{2})?$/.test(raw)) return raw.slice(0, 5);
        // If it's a full ISO datetime, extract local time
        const d = new Date(raw);
        return isNaN(d.getTime()) ? null : time24(d);
      };
      
      // Transform backend data to frontend format
      const transformed = attendanceData.map((item: any, index: number) => {
        let dateStr = '';
        if (item.date) {
          let dateObj: Date;
          if (item.date instanceof Date) {
            dateObj = item.date;
          } else if (typeof item.date === 'string') {
            dateObj = new Date(item.date);
          } else {
            dateObj = new Date();
          }
          dateStr = `${dateObj.getFullYear()}-${pad2(dateObj.getMonth() + 1)}-${pad2(dateObj.getDate())}`;
        }
        return {
          id: item.attendance_id ?? item.id ?? index,
          date: dateStr,
          status: normalizeAttendanceStatus(item.status),
          clock_in: formatApiTime(item.clock_in || item.clockInTime),
          clock_out: formatApiTime(item.clock_out || item.clockOutTime),
          work_hours: item.totalHours || item.hours_worked,
          overtime_hours: item.overtime_hours ?? item.overtimeHours ?? null,
          breaks: Array.isArray(item.breaks) ? item.breaks : [],
          total_break_time: item.total_break_time ?? 0,
          overtime_break_minutes: typeof item.overtime_break_minutes === "number" ? item.overtime_break_minutes : undefined,
        };
      });
      setRecords(transformed);
    } catch (error) {
      console.error('Error fetching attendance:', error);
    }
  }, []);

    useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) return;
    fetch(`${API_URL}/owner/company/location-tracking-status`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(res => res.json())
      .then(data => {
        if (data?.success) setLocationTrackingAvailable(!!data.data?.locationTrackingEnabled);
      })
      .catch(() => { /* default false is safe — feature just stays hidden */ });
  }, []);

  // Get today's status
  const fetchTodayStatus = useCallback(async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_URL}/attendance/today`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      const data = await response.json();
      
      // Handle multiple response shapes - the endpoint may not return a success wrapper
      let status: any = null;
      if (data.success && data.data) {
        status = data.data;
      } else if (data.data) {
        status = data.data;
      } else if (data.success === false && data.message) {
        // Explicit failure
        return;
      } else if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
        // Response is a direct status object
        status = data;
      }

      // Helper to format time strings (HH:MM or ISO datetime)
      const formatApiTime = (raw: string | null | undefined): string | null => {
        if (!raw) return null;
        // If it's already HH:MM((:SS)), return first 5 chars
        if (/^\d{2}:\d{2}(:\d{2})?$/.test(raw)) return raw.slice(0, 5);
        // If it's a full ISO datetime, extract local time
        const d = new Date(raw);
        return isNaN(d.getTime()) ? null : time24(d);
      };
      
      if (status && typeof status === 'object') {
        // Get time values - check both camelCase and snake_case
        const clockInTime = status.clockInTime || status.clock_in;
        const clockOutTime = status.clockOutTime || status.clock_out;
        const hasClockOut = !!clockOutTime;
        
        // Format times for display
        const formattedClockIn = formatApiTime(clockInTime);
        const formattedClockOut = formatApiTime(clockOutTime);
        
        // Determine if clocked in (has clockIn but no clockOut)
        const isClockedIn = !!clockInTime && !hasClockOut;
        
        setClock({
          clockedIn: isClockedIn,
          clockInTime: formattedClockIn,
          clockOutTime: formattedClockOut,
          sessionHours: status.totalHours || status.hours_worked || null
        });
      }
    } catch (error) {
      console.error('Error fetching today status:', error);
    }
  }, []);

  useEffect(() => {
    fetchHistory();
    fetchTodayStatus();
  }, []);

  const handleClockIn = async () => {
    if (clock.clockedIn) return;
    setClockLoading(true);
    try {      const token = localStorage.getItem('token');
      let location: ClockLocationPayload | undefined;
      if (includeLocation) {
        const pos = await captureLocation();
        if (pos) location = { ...pos, optedIn: true };
        else showAlert("Couldn't access your location — clocking in without it.", "info");
      }
      const response = await fetch(`${API_URL}/attendance/clock-in`, {
        method: 'POST',
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ location })
      });
      const data = await response.json();
      
      if (data.success) {
        const time = time24(new Date());
        const resuming = Boolean(clock.clockInTime && clock.clockOutTime);
        setClock({
          clockedIn: true,
          // Clocking in again keeps the day's first clock-in time.
          clockInTime: resuming ? clock.clockInTime : time,
          clockOutTime: null,
          sessionHours: null
        });
        showAlert(resuming ? `Clocked in again at ${fmtTime(time)}` : `Clocked in at ${fmtTime(time)}`, "success");
        fetchHistory();
        fetchTodayStatus();
      } else {
        const errorMsg = data.message || data.error?.message || "Failed to clock in";
        showAlert(errorMsg, "error");
        console.error('Clock in error:', data);
      }
    } catch (error) {
      showAlert(error instanceof Error ? error.message : "Network error", "error");
      console.error('Clock in exception:', error);
    } finally {
      setClockLoading(false);
    }
  };

  const handleClockOut = async () => {
    if (!clock.clockedIn) return;
    setClockLoading(true);
    try {
      const token = localStorage.getItem('token');
          const todayRecord = records.find(r => r.date === todayISO());
      let location: ClockLocationPayload | undefined;
      if (includeLocation) {
        const pos = await captureLocation();
        if (pos) location = { ...pos, optedIn: true };
      }
      const response = await fetch(`${API_URL}/attendance/clock-out`, {
        method: 'POST',
        headers: { 
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ attendance_id: todayRecord?.id, location })
      });
      const data = await response.json();
      
      // Log response for debugging shape issues
      console.log('Clock-out response:', { statusOk: response.ok, dataKeys: Object.keys(data), data });
      
      if (data.success) {
        const time = time24(new Date());
        
        // Handle multiple possible response shapes
        // Shape 1: { success, data: { hours_worked } } - flat
        // Shape 2: { success, data: { attendance: { hours_worked } } } - nested
        // Shape 3: { success, data: { totalHours } } or { hours_worked } - alternative fields
        let hours = 0;
        if (data.data) {
          // Try direct access first
          if (typeof data.data.hours_worked === 'number') {
            hours = data.data.hours_worked;
          } else if (typeof data.data.totalHours === 'number') {
            hours = data.data.totalHours;
          } else if (data.data.attendance && typeof data.data.attendance.hours_worked === 'number') {
            // Nested in attendance object
            hours = data.data.attendance.hours_worked;
          } else if (data.data.attendance && typeof data.data.attendance.totalHours === 'number') {
            hours = data.data.attendance.totalHours;
          }
        }
        
        setClock({
          clockedIn: false,
          clockInTime: clock.clockInTime,
          clockOutTime: time,
          sessionHours: hours
        });
        showAlert(`Clocked out at ${fmtTime(time)} - ${hours.toFixed(2)}h logged`, "success");
        fetchHistory();
        fetchTodayStatus();
      } else {
        showAlert(data.error?.message || "Failed to clock out", "error");
      }
    } catch (error) {
      showAlert("Network error", "error");
    } finally {
      setClockLoading(false);
    }
  };

  // Calculate month stats from records
  const monthStats = useMemo(() => {
    const currentMonth = new Date().getMonth();
    const currentYear = new Date().getFullYear();
    const monthRecords = records.filter(r => {
      const d = new Date(r.date);
      return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
    });
    const total = monthRecords.length;
    const present = monthRecords.filter(r => r.status === "present" || r.status === "half_day").length;
    const late = monthRecords.filter(r => r.status === "late").length;
    const absent = monthRecords.filter(r => r.status === "absent").length;
    const leave = monthRecords.filter(r => r.status === "leave").length;
    const hours = monthRecords.map(r => r.work_hours ?? 0).filter(Boolean);
    const avgHours = hours.length ? hours.reduce((a, b) => a + b, 0) / hours.length : 0;
    return { total, present, late, absent, leave, avgHours, rate: total ? Math.round(((present + late) / total) * 100) : 0 };
  }, [records]);

  const filteredHistory = useMemo(() => {
    return records.filter(r => {
      if (historyStatus && r.status !== historyStatus) return false;
      if (historySearch && !r.date.includes(historySearch)) return false;
      return matchesDateRange(r.date, historyRange as DateRangeKey);
    });
  }, [records, historyStatus, historySearch, historyRange]);

  return {
    records, todayRecord: records.find(r => r.date === todayISO()),
    clock, clockLoading, handleClockIn, handleClockOut,
    includeLocation, setIncludeLocation,
    locationTrackingAvailable, setLocationTrackingAvailable,
    monthStats,
    historySearch, setHistorySearch,
    historyStatus, setHistoryStatus,
    historyRange, setHistoryRange,
    filteredHistory, exportHistoryCSV: () => exportEmployeeCSV(filteredHistory),
    selectedRecord, setSelectedRecord,
    toast, clearToast: () => setToast(null),
  };
}

// Manager Attendance Hook
export function useManagerAttendance() {
  const [loading, setLoading] = useState(true);
  const [todayAttendance, setTodayAttendance] = useState<ManagerAttendanceRecord[]>([]);
  const [allHistory, setAllHistory] = useState<ManagerAttendanceRecord[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [stats, setStats] = useState<AttendanceStats>({
    totalEmployees: 0, todayPresent: 0, todayAbsent: 0,
    todayLate: 0, todayPercentage: 0, monthlyAverage: 0,
  });
  const [showNoClockIn, setShowNoClockIn] = useState(true);
  const [selectedRow, setSelectedRow] = useState<ManagerAttendanceRecord | null>(null);
  const [alert, setAlert] = useState<Toast | null>(null);
  const [filters, setFilters] = useState<ManagerFilters>({
    search: "", status: "", dateRange: "today", dept: "all",
  });

  const showAlert = useCallback((message: string, type: AlertType = "info") => {
    setAlert({ message, type });
    setTimeout(() => setAlert(null), 3000);
  }, []);

  // Fetch all attendance records
  const fetchAllAttendance = useCallback(async () => {
    setLoading(true);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_URL}/attendance`, {
        headers: { 'Authorization': `Bearer ${token}` },
        signal: controller.signal
      });
      clearTimeout(timeoutId);
      if (!response.ok) {
        throw new Error(`Attendance API ${response.status}: ${response.statusText}`);
      }
      const data = await response.json();
      if (data.success) {
        let attendanceData: any[] = [];
        
        // Handle multiple possible response structures
        if (data.data?.data && Array.isArray(data.data.data)) {
          attendanceData = data.data.data;
        } else if (Array.isArray(data.data)) {
          attendanceData = data.data;
        } else {
          attendanceData = [];
        }
        
        const transformed = attendanceData.map((item: any) => {
          // Parse date safely - handle Date objects, ISO strings, and various formats
          let dateStr = '';
          if (item.date) {
            let dateObj: Date;
            // If it's already a Date object, use it directly
            if (item.date instanceof Date) {
              dateObj = item.date;
            } else if (typeof item.date === 'string') {
              dateObj = new Date(item.date);
            } else {
              dateObj = new Date();
            }
            
            // Extract local date in YYYY-MM-DD format (not UTC)
            dateStr = `${dateObj.getFullYear()}-${pad2(dateObj.getMonth() + 1)}-${pad2(dateObj.getDate())}`;
          }

          // Helper to format time strings (HH:MM or ISO datetime)
          const formatApiTime = (raw: string | null | undefined): string | null => {
            if (!raw) return null;
            // If it's already HH:MM((:SS)), return first 5 chars
            if (/^\d{2}:\d{2}(:\d{2})?$/.test(raw)) return raw.slice(0, 5);
            // If it's a full ISO datetime, extract local time
            const d = new Date(raw);
            return isNaN(d.getTime()) ? null : time24(d);
          };
          
          // employeeId may already be a populated object (Mongo populate) - API uses camelCase
          const empObj =
            (item.employeeId && typeof item.employeeId === 'object') ? item.employeeId :
            (item.employee_id && typeof item.employee_id === 'object') ? item.employee_id :
            (item.employee && typeof item.employee === 'object')       ? item.employee     :
            null;

          const empId = String(
            (empObj && (empObj._id || empObj.id)) ||
            (typeof item.employeeId === 'string' ? item.employeeId : '') ||
            (typeof item.employee_id === 'string' ? item.employee_id : '') ||
            ''
          ).trim();

          const empCode =
            item.employee_code ||
            empObj?.employeeId ||
            empObj?.employee_code ||
            empObj?.empCode ||
            (empId ? empId.slice(-6) : '—');

          const fullName =
            item.employee_name ||
            item.full_name ||
            (empObj
              ? (empObj.full_name ||
                 `${empObj.firstName || ''} ${empObj.lastName || ''}`.trim())
              : '') ||
            'Unknown Employee';

          const dept =
            item.department ||
            (typeof empObj?.department === 'object' ? empObj.department?.name : empObj?.department) ||
            '—';

          const position =
            item.position ||
            (typeof empObj?.position === 'object' ? empObj.position?.name || empObj.position?.title : empObj?.position) ||
            'Employee';
          
          return {
            attendance_id: item.attendance_id ?? item.id,
            employee_id: empId,
            employee_code: empCode,
            full_name: fullName,
            department: dept,
            position: position,
            status: normalizeAttendanceStatus(item.status),
            clock_in: formatApiTime(item.clockInTime || item.clock_in),
            clock_out: formatApiTime(item.clockOutTime || item.clock_out),
            work_hours: item.totalHours ?? item.hours_worked ?? item.work_hours ?? null,
            date: dateStr,
            breaks: Array.isArray(item.breaks) ? item.breaks : [],
            total_break_time: item.total_break_time ?? 0,
            overtime_break_minutes: typeof item.overtime_break_minutes === "number" ? item.overtime_break_minutes : undefined,
            overtime_hours: typeof item.overtime_hours === "number" ? item.overtime_hours : null,
          };
        });
        
        const today = todayISO();
        const todayRecs = transformed.filter(r => r.date === today);
        
        // Debug: Log raw API response and transformed data
        if (transformed.length > 0) {
          console.log('=== ATTENDANCE DEBUG ===');
          console.log('Raw API record[0]:', attendanceData[0]);
          console.log('Transformed record[0]:', transformed[0]);
          console.log('Sample transformed records:', transformed.slice(0, 3).map(r => ({
            full_name: r.full_name,
            employee_code: r.employee_code,
            department: r.department,
            clock_in: r.clock_in,
            work_hours: r.work_hours,
            breaks: r.breaks,
            total_break_time: r.total_break_time
          })));
          console.log('=== END DEBUG ===');
        }
        
        setTodayAttendance(todayRecs);
        setAllHistory(transformed);
        
        // Calculate stats
        const present = todayRecs.filter(r => r.status === "present" || r.status === "half_day").length;
        const late = todayRecs.filter(r => r.status === "late").length;
        const total = todayRecs.length;
        setStats({
          totalEmployees: total,
          todayPresent: present,
          todayAbsent: todayRecs.filter(r => r.status === "absent").length,
          todayLate: late,
          todayPercentage: total ? Math.round(((present + late) / total) * 100) : 0,
          monthlyAverage: 0,
        });
        
        console.log('Attendance Summary:', {
          totalRecords: transformed.length,
          todayCount: todayRecs.length,
          todayDate: today,
          sampleRecord: transformed[0],
          allRecordDates: transformed.map(r => r.date)
        });
      } else {
        showAlert('Failed to load attendance data.', 'error');
      }
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'AbortError') {
        showAlert('Request timed out. Please try again.', 'error');
      } else {
        console.error('Error fetching attendance:', error);
        showAlert(`Failed to load attendance data: ${error instanceof Error ? error.message : 'Unknown error'}`, 'error');
      }
    } finally {
      setLoading(false);
    }
  }, [showAlert]);

  // Fetch employees
  const fetchEmployees = useCallback(async () => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    try {
      const token = localStorage.getItem('token');
      const response = await fetch(`${API_URL}/employees`, {
        headers: { 'Authorization': `Bearer ${token}` },
        signal: controller.signal
      });
      clearTimeout(timeoutId);
      if (!response.ok) {
        throw new Error(`Employees API ${response.status}: ${response.statusText}`);
      }
      const data = await response.json();
      if (data.success) {
        let employeesData = [];
        
        // Handle multiple possible response structures
        if (data.data && Array.isArray(data.data)) {
          employeesData = data.data;
        } else if (data.data?.data && Array.isArray(data.data.data)) {
          employeesData = data.data.data;
        } else {
          employeesData = [];
        }
        
        const transformed = employeesData.map((emp: any) => ({
          employee_id: String(emp._id).trim(),
          employee_code: emp.employeeId,
          full_name: `${emp.firstName} ${emp.lastName}`,
          // Departments are stored as text on the employee (an object on some older records).
          department: (typeof emp.department === 'object' ? emp.department?.name : emp.department) || '-',
          position: emp.position,
          email: emp.email,
          status: emp.employmentStatus || emp.status,
        }));
        setEmployees(transformed);
        const depts = Array.from(new Set(transformed.map(e => e.department))) as string[];
        setDepartments(depts);
      } else {
        showAlert('Failed to load employees data.', 'error');
      }
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'AbortError') {
        showAlert('Request timed out. Please try again.', 'error');
      } else {
        console.error('Error fetching employees:', error);
        showAlert(`Failed to load employees data: ${error instanceof Error ? error.message : 'Unknown error'}`, 'error');
      }
    }
  }, [showAlert]);

  useEffect(() => {
    fetchAllAttendance();
    fetchEmployees();
  }, [fetchAllAttendance, fetchEmployees]);

  useEffect(() => {
    if (!loading) return;
    const fallback = window.setTimeout(() => {
      setLoading(false);
      showAlert('Attendance loading is taking unusually long. Check backend/API connectivity and refresh.', 'error');
    }, 15000);

    return () => window.clearTimeout(fallback);
  }, [loading, showAlert]);

  // Pull the manager-configured work schedule and re-derive every record's
  // status based on it, so changing the expected arrival time flips
  // employees between "present" and "late" everywhere on the page.
  const [workSchedule, setWorkSchedule] = useWorkSchedule();

  const scheduledTodayAttendance = useMemo(
    () => todayAttendance.map(r => applyScheduleToStatus(r, workSchedule)),
    [todayAttendance, workSchedule],
  );
  const scheduledAllHistory = useMemo(
    () => allHistory.map(r => applyScheduleToStatus(r, workSchedule)),
    [allHistory, workSchedule],
  );

  const scheduledStats = useMemo<AttendanceStats>(() => {
    const present = scheduledTodayAttendance.filter(r => r.status === "present" || r.status === "half_day").length;
    const late    = scheduledTodayAttendance.filter(r => r.status === "late").length;
    // Out of everyone who should be at work: all active employees (once loaded),
    // not just the people who have a record today (that showed 1/1 = 100%).
    const activeEmployees = employees.filter(e => !["terminated", "resigned", "inactive", "suspended"].includes(String(e.status || "").toLowerCase())).length;
    const total   = activeEmployees || scheduledTodayAttendance.length;
    const onLeave = scheduledTodayAttendance.filter(r => r.status === "leave").length;
    const absent  = Math.max(0, total - present - late - onLeave);
    return {
      totalEmployees:  total,
      todayPresent:    present + late,
      todayAbsent:     absent,
      todayLate:       late,
      todayPercentage: total ? Math.round(((present + late) / total) * 100) : 0,
      monthlyAverage:  stats.monthlyAverage,
    };
  }, [scheduledTodayAttendance, employees, stats.monthlyAverage]);

  const filtered = useMemo(() => {
    let pool = filters.dateRange === "today" ? scheduledTodayAttendance : scheduledAllHistory;
    // Someone who didn't clock in today has no record, so "Absent · Today" used to
    // show nobody. Add them as absent rows (everyone without a record today).
    if (filters.status === "absent" && filters.dateRange === "today") {
      const today = todayISO();
      const withRecord = new Set(scheduledTodayAttendance.map(r => String(r.employee_id)));
      const missing = employees
        .filter(e => !["terminated", "resigned", "inactive", "suspended"].includes(String(e.status || "").toLowerCase()))
        .filter(e => !withRecord.has(String(e.employee_id)))
        .map(e => ({
          employee_id: e.employee_id, employee_code: e.employee_code || "-", full_name: e.full_name || "Unknown",
          department: e.department || "-", position: e.position || "-", status: "absent" as AttendanceStatus,
          clock_in: null, clock_out: null, work_hours: null, date: today, breaks: [], total_break_time: 0,
        } as unknown as ManagerAttendanceRecord));
      pool = [...pool, ...missing];
    }
    const q = filters.search.trim().toLowerCase();
    return pool.filter(r => {
      const matchSearch = !q ||
        String(r.full_name || "").toLowerCase().includes(q) ||
        String(r.employee_code || "").toLowerCase().includes(q);
      const matchStatus = !filters.status || r.status === filters.status;
      const matchDept = filters.dept === "all" || r.department === filters.dept;
      const matchDate = matchesDateRange(r.date, filters.dateRange);
      return matchSearch && matchStatus && matchDept && matchDate;
    });
  }, [scheduledTodayAttendance, scheduledAllHistory, filters, employees]);

  const noClockInList = useMemo(() => {
    const todayIds = new Set(todayAttendance.map(r => r.employee_id));
    const notClocked = employees.filter(e => !todayIds.has(e.employee_id)).map(emp => ({
      employee_id: emp.employee_id || "",
      employee_code: emp.employee_code || "-",
      full_name: emp.full_name || "Unknown",
      department: emp.department || "-",
      position: emp.position || "-",
      email: emp.email || "",
      status: emp.status || "active",
    }));
    
    if (notClocked.length > 0) {
      console.log('Did Not Clock In Debug:', {
        totalEmployees: employees.length,
        clockedInToday: todayAttendance.length,
        todayIds: Array.from(todayIds),
        notClockedIds: notClocked.map(e => ({ name: e.full_name, id: e.employee_id }))
      });
    }
    
    return notClocked;
  }, [todayAttendance, employees]);

  const setSearch = useCallback((v: string) => setFilters(f => ({ ...f, search: v })), []);
  const setStatus = useCallback((v: AttendanceStatus | "") => setFilters(f => ({ ...f, status: v })), []);
  const setDateRange = useCallback((v: DateRangeKey) => setFilters(f => ({ ...f, dateRange: v })), []);
  const setDept = useCallback((v: string) => setFilters(f => ({ ...f, dept: v })), []);
  const clearFilters = useCallback(() => setFilters({ search: "", status: "", dateRange: "today", dept: "all" }), []);

  const quickFilterPresent = useCallback(() => {
    setFilters({ search: "", status: "present", dateRange: "today", dept: "all" });
    setShowNoClockIn(false);
    showAlert("Showing present employees today", "info");
  }, [showAlert]);

  const quickFilterAbsent = useCallback(() => {
    setFilters({ search: "", status: "absent", dateRange: "today", dept: "all" });
    setShowNoClockIn(true);
    showAlert("Showing absent employees today", "info");
  }, [showAlert]);

  const quickFilterWeek = useCallback(() => {
    setFilters(f => ({ ...f, status: "", dateRange: "week" }));
    setShowNoClockIn(false);
    showAlert("Showing this week's attendance", "info");
  }, [showAlert]);

  const handleRefresh = useCallback(() => {
    fetchAllAttendance();
    fetchEmployees();
    showAlert("Attendance data refreshed!", "success");
  }, [fetchAllAttendance, fetchEmployees, showAlert]);

  const handleExportCSV = useCallback(() => {
    if (!filtered.length) { showAlert("No data to export", "error"); return; }
    exportManagerCSV(filtered);
    showAlert("Attendance data exported!", "success");
  }, [filtered, showAlert]);

  const handlePrint = useCallback(() => {
    if (!filtered.length) { showAlert("No data to print", "error"); return; }
    if (!printAttendance(filtered)) { showAlert("Pop-ups blocked", "error"); return; }
    showAlert("Print preview opened", "success");
  }, [filtered, showAlert]);

  const handleExportRecord = useCallback((row: ManagerAttendanceRecord) => {
    exportSingleRecord(row);
    showAlert(`Record for ${row.full_name} exported`, "success");
  }, [showAlert]);

  return {
    loading,
    todayAttendance: scheduledTodayAttendance,
    allHistory:      scheduledAllHistory,
    employees, departments,
    stats: scheduledStats,
    workSchedule, setWorkSchedule,
    noClockInList, showNoClockIn, setShowNoClockIn,
    filters, setSearch, setStatus, setDateRange, setDept, clearFilters,
    filtered,
    // Shown when the table is empty, so "Leave · Today" doesn't look broken.
    emptyMessage: filters.dateRange === "today" && filters.status
      ? `No one is ${filters.status === "leave" ? "on leave" : statusLabel(filters.status)} today. Choose This Week, This Month or All Time to see other days.`
      : "No records match your filters.",
    quickFilterPresent, quickFilterAbsent, quickFilterWeek,
    handleRefresh, handleExportCSV, handlePrint, handleExportRecord,
    selectedRow, setSelectedRow,
    alert, clearAlert: () => setAlert(null),
  };
}