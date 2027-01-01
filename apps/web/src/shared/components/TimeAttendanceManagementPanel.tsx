import { TimeAttendanceLocationReview } from './TimeAttendanceLocationReview';
import { useTimeAttendanceAccess } from '../utils/timeAttendanceAccess';
import { isAllowedAttendanceApi } from '../utils/timeAttendanceAccess';
import { attendanceLayoutStyle } from './timeAttendanceTheme';
import { TimePayrollPreviewPanel } from "./TimePayrollPreviewPanel";
import { TimeCorrectionsPanel } from "./TimeCorrectionsPanel";
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';
import { timePunchPilotEnabled } from '../utils/usePunch';

interface EmployeeRow {
  id: string;
  name: string;
  employeeNumber: string;
}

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
  canConfigure: boolean;
  truncated: boolean;
  employees: EmployeeRow[];
  periods: Period[];
  schedules: Array<{ id: string; name: string }>;
}

interface Timesheet {
  id: string;
  status: string;
  revision: number;
  workedMinutes: number;
  rejectionReason?: string;
  lines: Array<{
    payCode: string;
    minutes: number;
  }>;
  exceptions: Array<{
    code: string;
    severity: string;
    resolved: boolean;
  }>;
}

interface Day {
  shiftDate: string;
  state: string;
  periodStatus?: string;
  requiresRecalculation?: boolean;
  timesheet: Timesheet | null;
}

interface Week {
  weekStart: string;
  weekEnd: string;
  requiresRecalculation: boolean;
  days: Day[];
}

interface Settings {
  revision: string;
  rules: Record<string, unknown>;
}

type SetupAction =
  | 'seed'
  | 'schedule'
  | 'period'
  | 'assignment'
  | 'threshold'
  | 'eligibility';

interface Readiness {
  ready: boolean;
  lockVersion: number;
  punchRevision: number;
  calculationRevision: number;
  blockers: Array<{ code: string }>;
}

const panel: CSSProperties = {
  margin: '24px 0',
  padding: 24,
  background: '#fff',
  border: '1px solid #dce4e1',
  borderRadius: 12,
  color: '#17362f'
};

const grid: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'end',
  gap: 12,
  marginBottom: 16
};

const field: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 5,
  minWidth: 160
};

const inputStyle: CSSProperties = {
  border: '1px solid #cbd5d1',
  borderRadius: 6,
  padding: 9,
  background: '#fff',
  color: '#17362f'
};

const button: CSSProperties = {
  padding: '9px 14px',
  border: 0,
  borderRadius: 6,
  background: '#17644f',
  color: '#fff',
  cursor: 'pointer'
};

function readToken() {
  try {
    return localStorage.getItem('token');
  } catch {
    return null;
  }
}

function monday(date: string) {
  const value = new Date(date + 'T00:00:00Z');
  value.setUTCDate(
    value.getUTCDate() - ((value.getUTCDay() + 6) % 7)
  );
  return value.toISOString().slice(0, 10);
}

function label(value: string) {
  return value.replace(/_/g, ' ');
}

async function api<T>(
  token: string,
  endpoint: string,
  method = 'GET',
  body?: unknown,
  scope?: string
): Promise<T> {
  if (!timePunchPilotEnabled || readToken() !== token) {
    throw new Error('Attendance session changed. Reload the workspace.');
  }

  const url = new URL(import.meta.env.VITE_API_URL);

  if (
    !isAllowedAttendanceApi(url) ||
    url.pathname.replace(/\/$/, '') !== '/api/v1' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('A local attendance pilot API is required.');
  }

  const response = await fetch(
    url.origin + '/api/v1/time' + endpoint,
    {
      method,
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(scope ? { 'X-Time-Management-Scope': scope } : {})
      },
      ...(body !== undefined
        ? { body: JSON.stringify(body) }
        : {})
    }
  );

  const result = await response.json();

  if (readToken() !== token) {
    throw new Error('Attendance session changed.');
  }

  if (!response.ok || result.success !== true) {
    throw new Error(
      result.message || `Request failed (${response.status})`
    );
  }

  return result.data as T;
}

function TimeAttendanceManagementPanelContent() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [employeeId, setEmployeeId] = useState('');
  const [periodId, setPeriodId] = useState('');
  const [weekStart, setWeekStart] = useState(
    monday(new Date().toISOString().slice(0, 10))
  );

  const [week, setWeek] = useState<Week | null>(null);
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const busyRef = useRef(false);

  const selectedPeriod = workspace?.periods.find(
    item => item.id === periodId
  );

  const periodMutable =
    selectedPeriod?.status === 'open' ||
    selectedPeriod?.status === 'in_review';

  useEffect(() => {
    if (!timePunchPilotEnabled) return;

    const interval = window.setInterval(() => {
      if (token && readToken() !== token) {
        setWorkspace(null);
        setWeek(null);
        setReadiness(null);
        setToken(null);
        setEmployeeId('');
        setPeriodId('');
        setMessage('Session changed. Reload the workspace.');
      }
    }, 500);

    return () => window.clearInterval(interval);
  }, [token]);

  async function execute(action: () => Promise<void>) {
    if (busyRef.current) return;

    busyRef.current = true;
    setBusy(true);
    setMessage('');

    try {
      await action();
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'Attendance operation failed.'
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function loadWorkspace() {
    setSettings(null);
    const current = readToken();

    if (!current) {
      throw new Error('Sign in to load attendance management.');
    }

    setWorkspace(null);
    setWeek(null);
    setReadiness(null);

    const data = await api<Workspace>(
      current,
      '/management-workspace'
    );

    setToken(current);
    setWorkspace(data);
    setEmployeeId(data.employees[0]?.id || '');
    setPeriodId(data.periods[0]?.id || '');

    if (data.periods[0]) {
      setWeekStart(monday(data.periods[0].start));
    }

    setMessage('Management workspace loaded.');
  }

  function currentSession() {
    if (!token || !workspace || readToken() !== token) {
      throw new Error('Reload the verified management workspace.');
    }

    return {
      token,
      scope: workspace.scope
    };
  }

  function timesheetPath() {
    if (!periodId || !employeeId) {
      throw new Error('Select an employee and attendance period.');
    }

    return `/periods/${periodId}/employees/${employeeId}/timesheets`;
  }

  async function loadWeek() {
    const session = currentSession();

    setWeek(null);

    const data = await api<Week>(
      session.token,
      timesheetPath() + '?weekStart=' + encodeURIComponent(weekStart),
      'GET',
      undefined,
      session.scope
    );

    setWeek(data);
  }

  async function generate() {
    const session = currentSession();

    setWeek(null);
    setReadiness(null);

    await api(
      session.token,
      timesheetPath() + '/generate',
      'POST',
      { weekStart },
      session.scope
    );

    await loadWeek();
    setMessage('Weekly timesheet generated.');
  }

  async function review(
    row: Timesheet,
    action: 'approve' | 'reject' | 'reopen'
  ) {
    const session = currentSession();

    const payload: {
      expectedRevision: number;
      note?: string;
    } = {
      expectedRevision: row.revision
    };

    if (action !== 'approve') {
      const reason = window.prompt(
        `Enter the reason to ${action} this timesheet:`
      );

      if (!reason?.trim()) return;

      payload.note = reason.trim();
    } else if (!window.confirm('Approve this timesheet day?')) {
      return;
    }

    setWeek(null);
    setReadiness(null);

    await api(
      session.token,
      `/timesheets/${row.id}/${action}`,
      'POST',
      payload,
      session.scope
    );

    await loadWeek();

    setMessage('Timesheet review saved.');
  }

  async function resolveException(
    row: Timesheet,
    exceptionCode: string
  ) {
    const session = currentSession();

    const note = window.prompt(
      'Enter the evidence or reason for resolving this exception:'
    );

    if (!note?.trim()) return;

    setWeek(null);
    setReadiness(null);

    await api(
      session.token,
      `/timesheets/${row.id}/resolve`,
      'POST',
      {
        expectedRevision: row.revision,
        exceptionCode,
        note: note.trim()
      },
      session.scope
    );

    await loadWeek();

    setMessage('Exception reviewed.');
  }

  async function checkReadiness() {
    const session = currentSession();

    setReadiness(null);

    const result = await api<Readiness>(
      session.token,
      `/periods/${periodId}/lock-readiness`,
      'GET',
      undefined,
      session.scope
    );

    setReadiness(result);
  }

  async function changePeriod(action: 'review' | 'lock') {
    const session = currentSession();

    if (!readiness) {
      throw new Error('Check period readiness first.');
    }

    if (action === 'lock' && !readiness.ready) {
      throw new Error('Resolve all period blockers first.');
    }

    if (!window.confirm(
      action === 'lock'
        ? 'Lock this attendance period? This does not process payroll.'
        : 'Move this attendance period into review?'
    )) return;

    const payload = action === 'lock'
      ? {
          expectedLockVersion: readiness.lockVersion,
          expectedPunchRevision: readiness.punchRevision,
          expectedCalculationRevision: readiness.calculationRevision
        }
      : {
          expectedLockVersion: readiness.lockVersion
        };

    setWeek(null);
    setReadiness(null);

    await api(
      session.token,
      `/periods/${periodId}/${action}`,
      'POST',
      payload,
      session.scope
    );

    await loadWorkspace();
    setMessage('Attendance period updated.');
  }

  async function loadSettings() {
    const session = currentSession();

    setSettings(null);

    const result = await api<Settings>(
      session.token,
      '/settings',
      'GET',
      undefined,
      session.scope
    );

    setSettings(result);
  }

  async function refreshConfiguration() {
    const session = currentSession();

    const result = await api<Workspace>(
      session.token,
      '/management-workspace'
    );

    if (result.scope !== session.scope) {
      setWorkspace(null);
      setSettings(null);

      throw new Error('Management scope changed. Reload the workspace.');
    }

    setWorkspace(result);
  }

  function saveSetup(
    event: FormEvent<HTMLFormElement>,
    action: SetupAction
  ) {
    event.preventDefault();

    const values = new FormData(event.currentTarget);

    const value = (name: string) =>
      String(values.get(name) || '').trim();

    void execute(async () => {
      const session = currentSession();

      if (!workspace?.canConfigure) {
        throw new Error('Configuration access is not permitted.');
      }

      let endpoint = '';
      let method = 'POST';
      let body: Record<string, unknown> = {};

      switch (action) {
        case 'seed':
          endpoint = '/configuration/seed';

          body = {
            year: Number(value('year'))
          };
          break;

        case 'schedule': {
          const weekdays = values
            .getAll('weekday')
            .map(Number);

          if (!weekdays.length) {
            throw new Error('Select at least one working day.');
          }

          endpoint = '/schedules';

          body = {
            name: value('name'),

            days: weekdays.map(dayOfWeek => ({
              dayOfWeek,
              start: value('start'),
              end: value('end'),
              breakMinutes: Number(value('breakMinutes'))
            })),

            ordinaryHoursPerWeek:
              Number(value('ordinaryHours')),

            graceMinutes:
              Number(value('graceMinutes')),

            worksSundaysOrdinarily: weekdays.includes(0),
            timezone: 'Africa/Johannesburg'
          };

          break;
        }

        case 'period':
          endpoint = '/periods';

          body = {
            frequency: value('frequency'),
            start: value('start'),
            end: value('end')
          };

          break;

        case 'assignment':
          if (!employeeId) {
            throw new Error('Select an employee first.');
          }

          endpoint =
            `/employees/${employeeId}/schedule-assignment`;

          body = {
            scheduleId: value('scheduleId'),
            effectiveFrom: value('effectiveFrom'),
            timeMode: value('timeMode')
          };

          break;

        case 'threshold':
          if (!settings) {
            throw new Error('Load the current attendance rules first.');
          }

          endpoint = '/settings';
          method = 'PUT';

          body = {
            expectedRevision: settings.revision,

            rules: {
              ...settings.rules,

              annualEarningsThresholdCents:
                Number(value('thresholdCents')),

              thresholdEffectiveFrom:
                value('effectiveFrom'),

              thresholdSource:
                value('reference')
            }
          };

          break;

        case 'eligibility':
          if (!employeeId || !periodId) {
            throw new Error(
              'Select an employee and attendance period first.'
            );
          }

          endpoint =
            `/periods/${periodId}/employees/${employeeId}/eligibility`;

          body = {
            annualEarningsCents:
              Number(value('annualEarningsCents')),

            contractualPremiums:
              value('contractualPremiums') === 'yes',

            reference:
              value('reference')
          };

          break;
      }

      if (!window.confirm('Save this attendance configuration?')) {
        return;
      }

      setWeek(null);
      setReadiness(null);

      const result = await api<{ _id?: string }>(
        session.token,
        endpoint,
        method,
        body,
        session.scope
      );

      await refreshConfiguration();

      if (action === 'period' && result?._id) {
        setPeriodId(String(result._id));
        setWeekStart(monday(value('start')));
      }

      if (action === 'threshold') {
        await loadSettings();
      }

      setMessage('Attendance configuration saved.');
    });
  }

  if (!timePunchPilotEnabled) return null;

  return (
    <section className="card border-0 shadow-sm rounded-4 mb-4 p-4" style={attendanceLayoutStyle(panel)}>
      <h2 className="fw-bold text-dark">Time and Attendance Management</h2>

      <p style={{ color: '#64746c' }}>
        Local pilot — review working time and attendance periods.
      </p>

      <button className="btn btn-info text-white"
        style={attendanceLayoutStyle(button)}
        disabled={busy}
        onClick={() => void execute(loadWorkspace)}
      >
        {busy ? 'Please wait...' : 'Load management workspace'}
      </button>

      {message && (
        <p role="status" style={{ padding: 10, background: '#edf4f0' }}>
          {message}
        </p>
      )}

      {workspace && (
        <>
          <p>Access: {label(workspace.role)}</p>

          {workspace.truncated && (
            <p>Results are limited. Additional records are not displayed.</p>
          )}

          <div style={grid}>
            <label style={field}>
              Employee

              <select className="form-select"
                style={attendanceLayoutStyle(inputStyle)}
                disabled={busy}
                value={employeeId}
                onChange={event => {
                  setEmployeeId(event.target.value);
                  setWeek(null);
                }}
              >
                <option value="">Select employee</option>

                {workspace.employees.map(employee => (
                  <option key={employee.id} value={employee.id}>
                    {employee.name} ({employee.employeeNumber})
                  </option>
                ))}
              </select>
            </label>

            <label style={field}>
              Attendance period

              <select className="form-select"
                style={attendanceLayoutStyle(inputStyle)}
                disabled={busy}
                value={periodId}
                onChange={event => {
                  const id = event.target.value;

                  setPeriodId(id);
                  setWeek(null);
                  setReadiness(null);

                  const selected = workspace.periods.find(
                    item => item.id === id
                  );

                  if (selected) {
                    setWeekStart(monday(selected.start));
                  }
                }}
              >
                <option value="">Select period</option>

                {workspace.periods.map(period => (
                  <option key={period.id} value={period.id}>
                    {period.start} to {period.end} — {period.status}
                  </option>
                ))}
              </select>
            </label>

            <label style={field}>
              Week beginning Monday

              <input className="form-control"
                style={attendanceLayoutStyle(inputStyle)}
                type="date"
                value={weekStart}
                disabled={busy}
                onChange={event => {
                  if (event.target.value) {
                    setWeekStart(monday(event.target.value));
                    setWeek(null);
                  }
                }}
              />
            </label>

            <button className="btn btn-info text-white"
              style={attendanceLayoutStyle(button)}
              disabled={busy || !periodId || !employeeId}
              onClick={() => void execute(loadWeek)}
            >
              View timesheet
            </button>

            {workspace.canConfigure && (
              <button className="btn btn-info text-white"
                style={attendanceLayoutStyle(button)}
                disabled={
                  busy ||
                  !periodId ||
                  !employeeId ||
                  !periodMutable
                }
                onClick={() => void execute(generate)}
              >
                Generate week
              </button>
            )}
          </div>

          {workspace.canConfigure && (
            <details style={{
              border: '1px solid #dce4e1',
              borderRadius: 8,
              padding: 16,
              margin: '20px 0'
            }}>
              <summary style={{
                cursor: 'pointer',
                fontWeight: 600
              }}>
                Attendance configuration
              </summary>

              <p>
                Configure working schedules, periods and verified
                eligibility before generating timesheets.
              </p>

              <h4 className="fw-bold text-dark">Initialise reference data</h4>

              <form
                style={grid}
                onSubmit={event => saveSetup(event, 'seed')}
              >
                <label style={field}>
                  Calendar year

                  <input className="form-control"
                    style={attendanceLayoutStyle(inputStyle)}
                    name="year"
                    type="number"
                    min={2000}
                    max={2099}
                    defaultValue={new Date().getFullYear()}
                    required
                  />
                </label>

                <button className="btn btn-info text-white" style={attendanceLayoutStyle(button)} disabled={busy}>
                  Initialise reference data
                </button>
              </form>

              <hr />

              <h4 className="fw-bold text-dark">Create work schedule</h4>

              <form
                onSubmit={event => saveSetup(event, 'schedule')}
              >
                <div style={grid}>
                  <label style={field}>
                    Schedule name

                    <input className="form-control"
                      style={attendanceLayoutStyle(inputStyle)}
                      name="name"
                      required
                      maxLength={100}
                    />
                  </label>

                  <label style={field}>
                    Start time

                    <input className="form-control"
                      style={attendanceLayoutStyle(inputStyle)}
                      name="start"
                      type="time"
                      defaultValue="08:30"
                      required
                    />
                  </label>

                  <label style={field}>
                    End time

                    <input className="form-control"
                      style={attendanceLayoutStyle(inputStyle)}
                      name="end"
                      type="time"
                      defaultValue="17:30"
                      required
                    />
                  </label>

                  <label style={field}>
                    Break minutes

                    <input className="form-control"
                      style={attendanceLayoutStyle(inputStyle)}
                      name="breakMinutes"
                      type="number"
                      min={0}
                      defaultValue={60}
                      required
                    />
                  </label>

                  <label style={field}>
                    Ordinary weekly hours

                    <input className="form-control"
                      style={attendanceLayoutStyle(inputStyle)}
                      name="ordinaryHours"
                      type="number"
                      min={0.25}
                      max={45}
                      step={0.25}
                      defaultValue={40}
                      required
                    />
                  </label>

                  <label style={field}>
                    Grace minutes

                    <input className="form-control"
                      style={attendanceLayoutStyle(inputStyle)}
                      name="graceMinutes"
                      type="number"
                      min={0}
                      max={180}
                      defaultValue={5}
                      required
                    />
                  </label>
                </div>

                <div style={grid}>
                  {[
                    [1, 'Mon'],
                    [2, 'Tue'],
                    [3, 'Wed'],
                    [4, 'Thu'],
                    [5, 'Fri'],
                    [6, 'Sat'],
                    [0, 'Sun']
                  ].map(([day, name]) => (
                    <label key={day}>
                      <input className="form-check-input"
                        type="checkbox"
                        name="weekday"
                        value={day}
                        defaultChecked={Number(day) >= 1 && Number(day) <= 5}
                      />
                      {' '}{name}
                    </label>
                  ))}

                  <button className="btn btn-info text-white" style={attendanceLayoutStyle(button)} disabled={busy}>
                    Create schedule
                  </button>
                </div>
              </form>

              <hr />

              <h4 className="fw-bold text-dark">Assign employee schedule</h4>

              <p>
                Selected employee:{' '}
                {workspace.employees.find(
                  item => item.id === employeeId
                )?.name || 'No employee selected'}
              </p>

              <form
                style={grid}
                onSubmit={event => saveSetup(event, 'assignment')}
              >
                <label style={field}>
                  Work schedule

                  <select className="form-select"
                    style={attendanceLayoutStyle(inputStyle)}
                    name="scheduleId"
                    required
                    defaultValue=""
                  >
                    <option value="">Select schedule</option>

                    {workspace.schedules.map(schedule => (
                      <option
                        key={schedule.id}
                        value={schedule.id}
                      >
                        {schedule.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label style={field}>
                  Effective from

                  <input className="form-control"
                    style={attendanceLayoutStyle(inputStyle)}
                    name="effectiveFrom"
                    type="date"
                    required
                  />
                </label>

                <label style={field}>
                  Time mode

                  <select className="form-select" style={attendanceLayoutStyle(inputStyle)} name="timeMode">
                    <option value="hourly">Hourly</option>
                    <option value="exception">Exception-based</option>
                  </select>
                </label>

                <button className="btn btn-info text-white"
                  style={attendanceLayoutStyle(button)}
                  disabled={busy || !employeeId}
                >
                  Assign schedule
                </button>
              </form>

              <hr />

              <h4 className="fw-bold text-dark">Verified earnings threshold</h4>

              <p>
                Only enter the approved threshold, effective date
                and authoritative reference. No legal threshold
                is automatically assumed.
              </p>

              <button className="btn btn-info text-white"
                type="button"
                style={attendanceLayoutStyle(button)}
                disabled={busy}
                onClick={() => void execute(loadSettings)}
              >
                Load current rules
              </button>

              {settings && (
                <form
                  key={settings.revision}
                  style={{ ...grid, marginTop: 12 }}
                  onSubmit={event => saveSetup(event, 'threshold')}
                >
                  <label style={field}>
                    Annual threshold in cents (ZAR)

                    <input className="form-control"
                      style={attendanceLayoutStyle(inputStyle)}
                      name="thresholdCents"
                      type="number"
                      min={1}
                      step={1}
                      defaultValue={
                        typeof settings.rules.annualEarningsThresholdCents === 'number'
                          ? settings.rules.annualEarningsThresholdCents
                          : ''
                      }
                      required
                    />
                  </label>

                  <label style={field}>
                    Effective from

                    <input className="form-control"
                      style={attendanceLayoutStyle(inputStyle)}
                      name="effectiveFrom"
                      type="date"
                      defaultValue={String(
                        settings.rules.thresholdEffectiveFrom || ''
                      )}
                      required
                    />
                  </label>

                  <label style={field}>
                    Approved reference

                    <input className="form-control"
                      style={attendanceLayoutStyle(inputStyle)}
                      name="reference"
                      defaultValue={String(
                        settings.rules.thresholdSource || ''
                      )}
                      required
                    />
                  </label>

                  <button className="btn btn-info text-white" style={attendanceLayoutStyle(button)} disabled={busy}>
                    Save threshold
                  </button>
                </form>
              )}

              <hr />

              <h4 className="fw-bold text-dark">Create attendance period</h4>

              <form
                style={grid}
                onSubmit={event => saveSetup(event, 'period')}
              >
                <label style={field}>
                  Frequency

                  <select className="form-select"
                    style={attendanceLayoutStyle(inputStyle)}
                    name="frequency"
                    defaultValue="monthly"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="weekly">Weekly</option>
                    <option value="bi-weekly">Bi-weekly</option>
                  </select>
                </label>

                <label style={field}>
                  Start date

                  <input className="form-control"
                    style={attendanceLayoutStyle(inputStyle)}
                    name="start"
                    type="date"
                    required
                  />
                </label>

                <label style={field}>
                  End date

                  <input className="form-control"
                    style={attendanceLayoutStyle(inputStyle)}
                    name="end"
                    type="date"
                    required
                  />
                </label>

                <button className="btn btn-info text-white" style={attendanceLayoutStyle(button)} disabled={busy}>
                  Create period
                </button>
              </form>

              <hr />

              <h4 className="fw-bold text-dark">Verify employee overtime eligibility</h4>

              <p>
                Verification applies to the employee and attendance
                period selected above.
              </p>

              <form
                style={grid}
                onSubmit={event => saveSetup(event, 'eligibility')}
              >
                <label style={field}>
                  Verified annual earnings in cents (ZAR)

                  <input className="form-control"
                    style={attendanceLayoutStyle(inputStyle)}
                    type="number"
                    name="annualEarningsCents"
                    min={0}
                    step={1}
                    required
                  />
                </label>

                <label style={field}>
                  Contractual premiums

                  <select className="form-select"
                    style={attendanceLayoutStyle(inputStyle)}
                    name="contractualPremiums"
                    defaultValue=""
                    required
                  >
                    <option value="">Select verified status</option>
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                  </select>
                </label>

                <label style={field}>
                  Verification reference

                  <input className="form-control"
                    style={attendanceLayoutStyle(inputStyle)}
                    name="reference"
                    maxLength={200}
                    required
                  />
                </label>

                <button className="btn btn-info text-white"
                  style={attendanceLayoutStyle(button)}
                  disabled={
                    busy ||
                    !employeeId ||
                    !periodId ||
                    !periodMutable
                  }
                >
                  Verify eligibility
                </button>
              </form>
            </details>
          )}

          {week && (
            <>
              <h3 className="fw-bold text-dark">{week.weekStart} – {week.weekEnd}</h3>

              {week.requiresRecalculation && (
                <p style={{ color: '#a16207' }}>
                  Some days require calculation or further review.
                </p>
              )}

              <div style={{ overflowX: 'auto' }}>
                <table className="table table-hover align-middle mb-0" style={attendanceLayoutStyle({
                  width: '100%',
                  borderCollapse: 'collapse',
                  textAlign: 'left'
                })}>
                  <thead>
                    <tr>
                      {[
                        'Date',
                        'Status',
                        'Worked hours',
                        'Pay codes',
                        'Exceptions',
                        'Actions'
                      ].map(item => (
                        <th key={item} style={{ padding: 10 }}>
                          {item}
                        </th>
                      ))}
                    </tr>
                  </thead>

                  <tbody>
                    {week.days.map(day => {
                      const row = day.timesheet;

                      const editable =
                        (day.periodStatus === 'open' ||
                          day.periodStatus === 'in_review') &&
                        day.state !== 'stale' &&
                        day.state !== 'time_pending';

                      return (
                        <tr
                          key={day.shiftDate}
                          style={{ borderTop: '1px solid #e5ebe8' }}
                        >
                          <td style={{ padding: 10 }}>
                            {day.shiftDate}
                          </td>

                          <td style={{ padding: 10 }}>
                            {label(row?.status || day.state)}
                            <div>{label(day.state)}</div>
                            {row?.rejectionReason && (
                              <small>{row.rejectionReason}</small>
                            )}
                          </td>

                          <td style={{ padding: 10 }}>
                            {row
                              ? (row.workedMinutes / 60).toFixed(2)
                              : '—'}
                          </td>

                          <td style={{ padding: 10 }}>
                            {row?.lines.map((line, index) => (
                              <div key={index}>
                                {line.payCode}: {(line.minutes / 60).toFixed(2)}h
                              </div>
                            ))}
                          </td>

                          <td style={{ padding: 10 }}>
                            {row?.exceptions.map((exception, index) => (
                              <div key={index}>
                                {label(exception.code)}
                                {exception.resolved
                                  ? ' — resolved'
                                  : ` — ${exception.severity}`}

                                {editable &&
                                  row.status === 'pending' &&
                                  !exception.resolved &&
                                  exception.severity === 'warning' && (
                                    <button className="btn btn-info text-white"
                                      disabled={busy}
                                      onClick={() => void execute(
                                        () => resolveException(
                                          row,
                                          exception.code
                                        )
                                      )}
                                    >
                                      Resolve
                                    </button>
                                  )}
                              </div>
                            ))}
                          </td>

                          <td style={{ padding: 10 }}>
                            {row &&
                              editable &&
                              row.status === 'pending' && (
                                <div style={grid}>
                                  <button className="btn btn-info text-white"
                                    disabled={busy}
                                    onClick={() => void execute(
                                      () => review(row, 'approve')
                                    )}
                                  >
                                    Approve
                                  </button>

                                  <button className="btn btn-outline-danger"
                                    disabled={busy}
                                    onClick={() => void execute(
                                      () => review(row, 'reject')
                                    )}
                                  >
                                    Reject
                                  </button>
                                </div>
                              )}

                            {row &&
                              editable &&
                              ['approved', 'rejected'].includes(row.status) && (
                                <button className="btn btn-outline-secondary"
                                  disabled={busy}
                                  onClick={() => void execute(
                                    () => review(row, 'reopen')
                                  )}
                                >
                                  Reopen
                                </button>
                              )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {token && (
            <TimeCorrectionsPanel
              key={workspace.scope}
              mode="management"
              token={token}
              scope={workspace.scope}
              employees={workspace.employees}
              onChanged={() => {
                setWeek(null);
                setReadiness(null);
              }}
            />
          )}

          {workspace.role === 'owner' && (
            <TimePayrollPreviewPanel key={workspace.scope} />
          )}

          {workspace.canConfigure && periodId && (
            <div style={{ marginTop: 22 }}>
              <h3 className="fw-bold text-dark">Attendance period controls</h3>

              <div style={grid}>
                <button className="btn btn-info text-white"
                  style={attendanceLayoutStyle(button)}
                  disabled={busy}
                  onClick={() => void execute(checkReadiness)}
                >
                  Check lock readiness
                </button>

                <button className="btn btn-info text-white"
                  style={attendanceLayoutStyle(button)}
                  disabled={
                    busy ||
                    !readiness ||
                    selectedPeriod?.status !== 'open'
                  }
                  onClick={() => void execute(
                    () => changePeriod('review')
                  )}
                >
                  Enter review
                </button>

                <button className="btn btn-info text-white"
                  style={attendanceLayoutStyle(button)}
                  disabled={
                    busy ||
                    !readiness?.ready ||
                    selectedPeriod?.status !== 'in_review'
                  }
                  onClick={() => void execute(
                    () => changePeriod('lock')
                  )}
                >
                  Lock period
                </button>
              </div>

              {readiness && (
                <>
                  <p>
                    {readiness.ready
                      ? 'Period is ready for locking.'
                      : 'Period has unresolved blockers.'}
                  </p>

                  <ul>
                    {readiness.blockers?.map((blocker, index) => (
                      <li key={index}>{label(blocker.code)}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}

          <p style={{ color: '#64746c' }}>
            Timesheet approval and period locking do not process payroll.
          </p>
        </>
      )}


      {workspace && (
        <TimeAttendanceLocationReview
          key={workspace.scope}
          scope={workspace.scope}
          employeeOptions={
            (workspace as unknown as {
              employees?: unknown
            }).employees
          }
        />
      )}

</section>
  );
}
export function TimeAttendanceManagementPanel() {
  const access = useTimeAttendanceAccess();



  if (access.status !== 'enabled') return null;



  return (
    <TimeAttendanceManagementPanelContent key={access.version} />
  );
}
