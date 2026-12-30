import { attendanceLayoutStyle } from './timeAttendanceTheme';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { timePunchPilotEnabled } from '../utils/usePunch';

type RecordRow = Record<string, unknown>;

interface Period {
  id: string;
  start: string;
  end: string;
  frequency: string;
  status: string;
  lockVersion: number;
}

interface Workspace {
  scope: string;
  role: string;
  periods: Period[];
  employees: Array<{ id: string; name: string }>;
}

interface Run {
  id: string;
  period: string;
  periodStart: string;
  periodEnd: string;
  frequency: string;
  status: string;
}

interface Compensation {
  captured: boolean;
  reviewHash: string;
  rates: RecordRow[];
}

interface Preview {
  status: string;
  previewOnly: boolean;
  canApprove: boolean;
  canExport: boolean;
  employeeCount: number;
  provisionalEarningsCents: number;
  provisionalEarnings: number;
  blockingReasons: string[];
  employees: RecordRow[];
}

const enabled =
  import.meta.env.DEV === true &&
  timePunchPilotEnabled &&
  import.meta.env.VITE_ENABLE_TIME_PAYROLL_IMPORT === 'true';

const panel: CSSProperties = {
  padding: 24,
  margin: '24px 0',
  background: '#fff',
  border: '1px solid #dce4e1',
  borderRadius: 12,
  color: '#17362f'
};

const controls: CSSProperties = {
  display: 'flex',
  alignItems: 'end',
  flexWrap: 'wrap',
  gap: 12,
  margin: '16px 0'
};

const field: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6
};

const input: CSSProperties = {
  padding: 9,
  borderRadius: 6,
  border: '1px solid #cbd5d1',
  background: '#fff',
  color: '#17362f'
};

const button: CSSProperties = {
  background: '#17644f',
  color: '#fff',
  border: 0,
  borderRadius: 6,
  padding: '9px 14px',
  cursor: 'pointer'
};

function readToken() {
  try {
    return localStorage.getItem('token');
  } catch {
    return null;
  }
}

function money(cents: number) {
  return new Intl.NumberFormat('en-ZA', {
    style: 'currency',
    currency: 'ZAR'
  }).format(cents / 100);
}

function label(value: string) {
  return value
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ');
}

function dateKey(value: string) {
  return value.slice(0, 10);
}

async function api<T>(
  token: string,
  path: string,
  method = 'GET',
  body?: unknown,
  scope?: string
): Promise<T> {
  if (!enabled || readToken() !== token) {
    throw new Error('Payroll pilot session changed.');
  }

  const url = new URL(import.meta.env.VITE_API_URL);

  if (
    url.protocol !== 'http:' ||
    !['localhost', '127.0.0.1'].includes(url.hostname) ||
    !url.port ||
    url.pathname.replace(/\/$/, '') !== '/api/v1' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('Local payroll pilot API required.');
  }

  const controller = new AbortController();

  const timeout = window.setTimeout(
    () => controller.abort(),
    30000
  );

  try {
    const response = await fetch(
      url.origin + '/api/v1' + path,
      {
        method,
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        signal: controller.signal,

        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',

          ...(scope
            ? { 'X-Time-Management-Scope': scope }
            : {})
        },

        ...(body !== undefined
          ? { body: JSON.stringify(body) }
          : {})
      }
    );

    const responseBody = await response.json();

    if (readToken() !== token) {
      throw new Error('Payroll session changed.');
    }

    if (!response.ok || responseBody.success !== true) {
      throw new Error(
        responseBody.message ||
        `Payroll request failed (${response.status})`
      );
    }

    return responseBody.data as T;

  } finally {
    window.clearTimeout(timeout);
  }
}

function displayValue(key: string, value: unknown): string {
  if (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    /cents$/i.test(key)
  ) {
    return money(value);
  }

  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';

  return String(value);
}

function Details({ row }: { row: RecordRow }) {
  return (
    <div style={{ padding: 12 }}>
      {Object.entries(row).map(([key, value]) => {
        if (
          /hash|fingerprint|bank|taxreference|password|token/i.test(key) ||
          key === 'employeeId'
        ) return null;

        if (Array.isArray(value)) {
          return (
            <div key={key}>
              <strong>{label(key)}</strong>

              {value.map((item, index) => (
                <div key={index} style={{
                  borderTop: '1px solid #e5ebe8',
                  paddingTop: 6
                }}>
                  {item && typeof item === 'object'
                    ? <Details row={item as RecordRow} />
                    : displayValue(key, item)}
                </div>
              ))}
            </div>
          );
        }

        if (value && typeof value === 'object') {
          return (
            <div key={key}>
              <strong>{label(key)}</strong>
              <Details row={value as RecordRow} />
            </div>
          );
        }

        return (
          <div key={key} style={{ marginBottom: 5 }}>
            <strong>{label(key)}: </strong>
            {displayValue(key, value)}
          </div>
        );
      })}
    </div>
  );
}

export function TimePayrollPreviewPanel() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);

  const [runId, setRunId] = useState('');
  const [periodId, setPeriodId] = useState('');

  const [compensation, setCompensation] =
    useState<Compensation | null>(null);

  const [preview, setPreview] = useState<Preview | null>(null);

  const [reference, setReference] = useState('');
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const running = useRef(false);

  const run = runs.find(item => item.id === runId);

  const period = workspace?.periods.find(
    item => item.id === periodId
  );

  const matchingPeriod =
    Boolean(run && period) &&
    dateKey(run?.periodStart || '') === period?.start &&
    dateKey(run?.periodEnd || '') === period?.end &&
    run?.frequency === period?.frequency;

  useEffect(() => {
    if (!enabled) return;

    const timer = window.setInterval(() => {
      if (token && readToken() !== token) {
        setToken(null);
        setWorkspace(null);
        setRuns([]);
        setRunId('');
        setPeriodId('');
        setCompensation(null);
        setPreview(null);
        setVerified(false);
        setReference('');
        setMessage('Session changed. Reload payroll preview.');
      }
    }, 500);

    return () => window.clearInterval(timer);
  }, [token]);

  function clearReview() {
    setCompensation(null);
    setPreview(null);
    setVerified(false);
    setReference('');
  }

  async function execute(action: () => Promise<void>) {
    if (running.current) return;

    running.current = true;
    setBusy(true);
    setMessage('');

    try {
      await action();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'Payroll preview operation failed.'
      );
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function session() {
    if (!workspace || !token || readToken() !== token) {
      throw new Error('Reload the payroll workspace.');
    }

    return { token, scope: workspace.scope };
  }

  async function listRuns(
    current: string,
    scope: string
  ): Promise<Run[]> {
    const records = await api<RecordRow[]>(
      current,
      '/payroll/runs',
      'GET',
      undefined,
      scope
    );

    return records
      .filter(row => row.attendanceSource === 'locked_timesheets')
      .map(row => ({
        id: String(row._id || row.id || ''),
        period: String(row.period || ''),
        periodStart: String(row.periodStart || ''),
        periodEnd: String(row.periodEnd || ''),
        frequency: String(row.frequency || ''),
        status: String(row.status || '')
      }))
      .filter(row => /^[0-9a-f]{24}$/i.test(row.id));
  }

  async function loadWorkspace() {
    const current = readToken();

    if (!current) {
      throw new Error('Sign in to load payroll preview.');
    }

    setWorkspace(null);
    setRuns([]);
    setRunId('');
    setPeriodId('');
    clearReview();

    const data = await api<Workspace>(
      current,
      '/time/management-workspace'
    );

    if (!['owner', 'payroll_officer'].includes(data.role)) {
      throw new Error('Attendance payroll access is not permitted.');
    }

    const available = await listRuns(current, data.scope);

    setToken(current);
    setWorkspace(data);
    setRuns(available);

    setPeriodId(
      data.periods.find(item => item.status === 'locked')?.id || ''
    );

    setRunId(available[0]?.id || '');
    setMessage('Attendance payroll workspace loaded.');
  }

  async function createRun() {
    const current = session();

    if (!period || period.status !== 'locked') {
      throw new Error('Select a locked attendance period.');
    }

    const latest = await listRuns(current.token, current.scope);

    const existing = latest.find(item =>
      dateKey(item.periodStart) === period.start &&
      dateKey(item.periodEnd) === period.end &&
      item.frequency === period.frequency
    );

    if (existing) {
      setRuns(latest);
      setRunId(existing.id);
      clearReview();

      setMessage('An attendance-managed run already exists.');
      return;
    }

    if (!window.confirm(
      'Create a provisional attendance-managed payroll run?'
    )) return;

    await api(
      current.token,
      '/payroll/runs',
      'POST',
      {
        period: period.frequency === 'monthly'
          ? period.start.slice(0, 7)
          : `${period.start} to ${period.end}`,

        periodStart: period.start,
        periodEnd: period.end,
        frequency: period.frequency,
        attendanceSource: 'locked_timesheets'
      },
      current.scope
    );

    const updated = await listRuns(
      current.token,
      current.scope
    );

    setRuns(updated);

    const created = updated.find(item =>
      dateKey(item.periodStart) === period.start &&
      dateKey(item.periodEnd) === period.end &&
      item.frequency === period.frequency
    );

    setRunId(created?.id || '');
    clearReview();

    setMessage(
      created
        ? 'Attendance-managed payroll run created.'
        : 'Refresh payroll runs and verify the created run.'
    );
  }

  async function importAttendance() {
    const current = session();

    if (!run || !period || !matchingPeriod) {
      throw new Error('Select matching payroll and attendance periods.');
    }

    if (!window.confirm(
      'Import this locked attendance snapshot into the selected payroll run?'
    )) return;

    clearReview();

    await api(
      current.token,
      `/payroll/runs/${run.id}/import-timesheets`,
      'POST',
      {
        periodId: period.id,
        expectedLockVersion: period.lockVersion
      },
      current.scope
    );

    setRuns(await listRuns(current.token, current.scope));

    setMessage('Locked attendance snapshot imported.');
  }

  async function reviewCompensation() {
    const current = session();

    clearReview();

    const data = await api<Compensation>(
      current.token,
      `/payroll/runs/${runId}/compensation`,
      'GET',
      undefined,
      current.scope
    );

    if (!Array.isArray(data.rates)) {
      throw new Error('Invalid compensation response.');
    }

    setCompensation(data);

    setMessage(
      data.captured
        ? 'Verified compensation snapshot already captured.'
        : 'Review the server-derived compensation records.'
    );
  }

  async function captureCompensation() {
    const current = session();

    if (!compensation || compensation.captured || !verified) {
      throw new Error('Review and verify compensation first.');
    }

    const verificationReference = reference.trim();

    if (
      verificationReference.length < 3 ||
      verificationReference.length > 200
    ) {
      throw new Error('Enter a verification reference of 3–200 characters.');
    }

    if (!window.confirm(
      'Capture this immutable compensation snapshot?'
    )) return;

    const result = await api<Compensation>(
      current.token,
      `/payroll/runs/${runId}/compensation`,
      'POST',
      {
        expectedReviewHash: compensation.reviewHash,
        verificationReference
      },
      current.scope
    );

    setCompensation(result);
    setVerified(false);
    setPreview(null);

    setMessage('Verified compensation captured.');
  }

  async function calculatePreview() {
    const current = session();

    setPreview(null);

    const result = await api<Preview>(
      current.token,
      `/payroll/runs/${runId}/attendance-earnings-preview`,
      'GET',
      undefined,
      current.scope
    );

    if (
      result.status !== 'provisional' ||
      result.previewOnly !== true ||
      result.canApprove !== false ||
      result.canExport !== false
    ) {
      throw new Error('Unexpected payroll preview safety status.');
    }

    setPreview(result);

    setMessage('Provisional attendance earnings calculated.');
  }

  function employeeName(row: RecordRow) {
    const id = String(row.employeeId || '');

    return workspace?.employees.find(
      item => item.id === id
    )?.name || id || 'Employee';
  }

  if (!enabled) return null;

  return (
    <section className="card border-0 shadow-sm rounded-4 mb-4 p-4" style={attendanceLayoutStyle(panel)}>
      <h2 className="fw-bold text-dark">Attendance Payroll Preview</h2>

      <p style={{
        background: '#fff4dc',
        padding: 12,
        borderRadius: 6,
        color: '#8a5b08'
      }}>
        Local pilot — provisional earnings only.
        This workflow cannot approve, submit or export payroll.
      </p>

      <button className="btn btn-info text-white"
        style={attendanceLayoutStyle(button)}
        disabled={busy}
        onClick={() => void execute(loadWorkspace)}
      >
        {busy ? 'Please wait...' : 'Load payroll workspace'}
      </button>

      {message && (
        <p role="status" style={{
          background: '#edf4f0',
          padding: 10
        }}>
          {message}
        </p>
      )}

      {workspace && (
        <>
          <h3 className="fw-bold text-dark">Attendance-managed payroll run</h3>

          <div style={controls}>
            <label style={field}>
              Locked attendance period

              <select className="form-select"
                style={attendanceLayoutStyle(input)}
                value={periodId}
                disabled={busy}
                onChange={event => {
                  setPeriodId(event.target.value);
                  clearReview();
                }}
              >
                <option value="">Select locked period</option>

                {workspace.periods
                  .filter(item => item.status === 'locked')
                  .map(item => (
                    <option key={item.id} value={item.id}>
                      {item.start} to {item.end}
                    </option>
                  ))}
              </select>
            </label>

            <button className="btn btn-info text-white"
              style={attendanceLayoutStyle(button)}
              disabled={busy || !periodId}
              onClick={() => void execute(createRun)}
            >
              Create managed run
            </button>

            <label style={field}>
              Payroll run

              <select className="form-select"
                style={attendanceLayoutStyle(input)}
                value={runId}
                disabled={busy}
                onChange={event => {
                  setRunId(event.target.value);
                  clearReview();
                }}
              >
                <option value="">Select payroll run</option>

                {runs.map(item => (
                  <option key={item.id} value={item.id}>
                    {item.period} — {label(item.status)}
                  </option>
                ))}
              </select>
            </label>

            <button className="btn btn-info text-white"
              style={attendanceLayoutStyle(button)}
              disabled={
                busy ||
                !matchingPeriod ||
                run?.status !== 'draft'
              }
              onClick={() => void execute(importAttendance)}
            >
              Import locked attendance
            </button>
          </div>

          {run && (
            <>
              <p>Run status: {label(run.status)}</p>

              <button className="btn btn-info text-white"
                style={attendanceLayoutStyle(button)}
                disabled={busy || run.status !== 'attendance_imported'}
                onClick={() => void execute(reviewCompensation)}
              >
                Review compensation
              </button>
            </>
          )}

          {compensation && (
            <>
              <h3 className="fw-bold text-dark">Employee compensation review</h3>

              <p>
                {compensation.captured
                  ? 'Captured immutable compensation snapshot'
                  : 'Review current employee compensation and schedule records.'}
              </p>

              {compensation.rates.map((row, index) => (
                <details
                  key={index}
                  style={{
                    border: '1px solid #dce4e1',
                    borderRadius: 6,
                    padding: 10,
                    marginBottom: 8
                  }}
                >
                  <summary>{employeeName(row)}</summary>
                  <Details row={row} />
                </details>
              ))}

              {!compensation.captured && (
                <div style={controls}>
                  <label style={field}>
                    Verification reference

                    <input className="form-control"
                      style={attendanceLayoutStyle(input)}
                      value={reference}
                      maxLength={200}
                      onChange={event => setReference(event.target.value)}
                    />
                  </label>

                  <label>
                    <input className="form-check-input"
                      type="checkbox"
                      checked={verified}
                      onChange={event => setVerified(event.target.checked)}
                    />
                    {' '}I have verified these compensation records.
                  </label>

                  <button className="btn btn-info text-white"
                    style={attendanceLayoutStyle(button)}
                    disabled={
                      busy ||
                      !verified ||
                      reference.trim().length < 3
                    }
                    onClick={() => void execute(captureCompensation)}
                  >
                    Capture compensation
                  </button>
                </div>
              )}

              {compensation.captured && (
                <button className="btn btn-info text-white"
                  style={attendanceLayoutStyle(button)}
                  disabled={busy}
                  onClick={() => void execute(calculatePreview)}
                >
                  Calculate earnings preview
                </button>
              )}
            </>
          )}

          {preview && (
            <>
              <h3 className="fw-bold text-dark">Provisional earnings</h3>

              <div style={{
                background: '#edf4f0',
                padding: 20,
                borderRadius: 8
              }}>
                <p>Employees: {preview.employeeCount}</p>

                <strong style={{ fontSize: 26 }}>
                  {money(preview.provisionalEarningsCents)}
                </strong>
              </div>

              <h4 className="fw-bold text-dark">Employee earnings breakdown</h4>

              {preview.employees.map((row, index) => (
                <details key={index} style={{ padding: 12 }}>
                  <summary>{employeeName(row)}</summary>
                  <Details row={row} />
                </details>
              ))}

              <h4 className="fw-bold text-dark">Outstanding payroll safeguards</h4>

              <ul>
                {preview.blockingReasons.map(reason => (
                  <li key={reason}>{label(reason)}</li>
                ))}
              </ul>

              <p>
                Payroll approval and export are unavailable for this preview.
              </p>
            </>
          )}
        </>
      )}
    </section>
  );
}