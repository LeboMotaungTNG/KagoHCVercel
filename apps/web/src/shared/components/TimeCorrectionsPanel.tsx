import { isAllowedAttendanceApi } from '../utils/timeAttendanceAccess';
import { attendanceLayoutStyle } from './timeAttendanceTheme';
import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';

import { timePunchPilotEnabled } from '../utils/usePunch';
import { verifyPunchSession } from '../utils/timePunchSync';

type Kind =
  | 'missed_in'
  | 'missed_out'
  | 'wrong_time'
  | 'missed_break';

interface Correction {
  id: string;
  employeeId: string;
  shiftDate: string;
  kind: string;
  proposedTime: string;
  reasonCode: string;
  note: string;
  status: string;
  reviewComment: string;
}

type Props =
  | {
      mode: 'employee';
    }
  | {
      mode: 'management';
      token: string;
      scope: string;
      employees: Array<{ id: string; name: string }>;
      onChanged: () => void;
    };

interface Session {
  token: string;
  baseUrl: string;
  scope: string;
  employeeId?: string;
}

const box: CSSProperties = {
  background: '#fff',
  color: '#17362f',
  border: '1px solid #dce4e1',
  borderRadius: 10,
  margin: '20px 0',
  padding: 20
};

const fields: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'end',
  gap: 12,
  marginBottom: 16
};

const field: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 5
};

const input: CSSProperties = {
  border: '1px solid #cbd5d1',
  borderRadius: 6,
  padding: 9,
  color: '#17362f',
  background: '#fff'
};

const button: CSSProperties = {
  background: '#17644f',
  color: '#fff',
  padding: '9px 14px',
  border: 0,
  borderRadius: 6,
  cursor: 'pointer'
};

function readToken() {
  try {
    return localStorage.getItem('token');
  } catch {
    return null;
  }
}

function label(value: string) {
  return value.replace(/_/g, ' ');
}

function sastToday() {
  return new Date(
    Date.now() + 2 * 60 * 60 * 1000
  ).toISOString().slice(0, 10);
}

function formatTime(value: string) {
  const date = new Date(value);

  if (!Number.isFinite(date.getTime())) return value;

  return new Intl.DateTimeFormat('en-ZA', {
    timeZone: 'Africa/Johannesburg',
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(date);
}

function monday(date: string) {
  const value = new Date(date + 'T00:00:00Z');

  value.setUTCDate(
    value.getUTCDate() - ((value.getUTCDay() + 6) % 7)
  );

  return value.toISOString().slice(0, 10);
}

function decodeRows(value: unknown): Correction[] {
  let items: unknown = value;

  // Accept either a direct array or a paginated list envelope.
  if (
    value &&
    typeof value === 'object' &&
    !Array.isArray(value)
  ) {
    const candidates = Object.values(
      value as Record<string, unknown>
    ).filter(Array.isArray);

    if (candidates.length === 1) {
      items = candidates[0];
    }
  }

  if (!Array.isArray(items)) {
    throw new Error('Unexpected correction list response.');
  }

  return items.map(item => {
    if (!item || typeof item !== 'object') {
      throw new Error('Invalid correction record.');
    }

    const row = item as Record<string, unknown>;

    const id = String(
      row.id || row._id || row.requestId || ''
    );

    if (!/^[0-9a-f]{24}$/i.test(id)) {
      throw new Error('Invalid correction identifier.');
    }

    return {
      id,
      employeeId: String(row.employeeId || ''),
      shiftDate: String(row.shiftDate || ''),
      kind: String(row.kind || ''),
      proposedTime: String(row.proposedTime || ''),
      reasonCode: String(row.reasonCode || ''),
      note: String(row.note || ''),
      status: String(row.status || ''),
      reviewComment: String(row.reviewComment || '')
    };
  });
}

async function getSession(props: Props): Promise<Session> {
  if (!timePunchPilotEnabled) {
    throw new Error('Attendance pilot is disabled.');
  }

  const token = readToken();

  if (!token) {
    throw new Error('Please sign in again.');
  }

  if (props.mode === 'employee') {
    const verified = await verifyPunchSession(
      import.meta.env.VITE_API_URL,
      token
    );

    return {
      token,
      scope: verified.scope,
      employeeId: verified.employeeId,
      baseUrl: verified.baseUrl
    };
  }

  if (props.token !== token) {
    throw new Error('Management session changed.');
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
    throw new Error('Local attendance API required.');
  }

  return {
    token,
    scope: props.scope,
    baseUrl: url.origin + '/api/v1'
  };
}

async function request<T>(
  session: Session,
  endpoint: string,
  method = 'GET',
  body?: unknown
): Promise<T> {
  if (readToken() !== session.token) {
    throw new Error('Attendance session changed.');
  }

  const controller = new AbortController();

  const timeout = window.setTimeout(
    () => controller.abort(),
    15000
  );

  try {
    const response = await fetch(
      session.baseUrl + '/time' + endpoint,
      {
        method,
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        signal: controller.signal,

        headers: {
          Authorization: `Bearer ${session.token}`,
          'Content-Type': 'application/json',

          ...(session.employeeId
            ? {
                'X-Time-Attendance-Scope': session.scope,
                'X-Time-Attendance-Employee': session.employeeId
              }
            : {
                'X-Time-Management-Scope': session.scope
              })
        },

        ...(body !== undefined
          ? { body: JSON.stringify(body) }
          : {})
      }
    );

    const result = await response.json();

    if (readToken() !== session.token) {
      throw new Error('Attendance session changed.');
    }

    if (!response.ok || result.success !== true) {
      throw new Error(
        result.message ||
        `Correction request failed (${response.status})`
      );
    }

    return result.data as T;
  } finally {
    window.clearTimeout(timeout);
  }
}

export function TimeCorrectionsPanel(props: Props) {
  const [rows, setRows] = useState<Correction[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState('');

  const [kind, setKind] = useState<Kind>('missed_in');
  const [shiftDate, setShiftDate] = useState(sastToday());
  const [punchIds, setPunchIds] = useState<string[]>([]);
  const [originalId, setOriginalId] = useState('');

  const busyRef = useRef(false);

  const previousToken = useRef(
    timePunchPilotEnabled ? readToken() : null
  );

  // Keep an identical request UUID when retrying the same payload.
  // No employee correction notes are persisted in browser storage.
  const retry = useRef<{
    key: string;
    id: string;
  } | null>(null);

  useEffect(() => {
    if (!timePunchPilotEnabled) return;

    const timer = window.setInterval(() => {
      const current = readToken();

      if (previousToken.current !== current) {
        previousToken.current = current;

        setRows([]);
        setLoaded(false);
        setPunchIds([]);
        setOriginalId('');
        retry.current = null;

        setMessage('Session changed. Reload corrections.');
      }
    }, 500);

    return () => window.clearInterval(timer);
  }, []);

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
          : 'Correction operation failed.'
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function loadCorrections(before?: string) {
    const session = await getSession(props);

    const query = new URLSearchParams();

    if (status) query.set('status', status);
    if (before) query.set('before', before);

    const data = await request<unknown>(
      session,
      '/corrections' + (query.size ? '?' + query.toString() : '')
    );

    setRows(decodeRows(data));
    setLoaded(true);
  }

  async function loadOriginalPunches() {
    if (props.mode !== 'employee') return;

    const session = await getSession(props);

    setPunchIds([]);
    setOriginalId('');

    const data = await request<{
      days: Array<{
        shiftDate: string;
        timesheet: {
          punchIds: string[];
        } | null;
      }>;
    }>(
      session,
      '/me/timesheets?weekStart=' +
        encodeURIComponent(monday(shiftDate))
    );

    const ids = data.days.find(
      item => item.shiftDate === shiftDate
    )?.timesheet?.punchIds || [];

    setPunchIds(
      ids.filter(id => /^[0-9a-f]{24}$/i.test(id))
    );

    if (!ids.length) {
      setMessage(
        'No generated punch references for this day. Contact HR.'
      );
    }
  }

  function submitCorrection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const form = new FormData(event.currentTarget);

    void execute(async () => {
      const session = await getSession(props);

      if (props.mode !== 'employee') return;

      const localTime = String(form.get('proposedTime') || '');

      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(localTime)) {
        throw new Error('Enter a valid South African date and time.');
      }

      const proposedTime = new Date(
        localTime + ':00+02:00'
      );

      if (
        !Number.isFinite(proposedTime.getTime()) ||
        proposedTime.getTime() > Date.now()
      ) {
        throw new Error('Future or invalid correction time.');
      }

      const payload: Record<string, unknown> = {
        shiftDate,
        kind,
        proposedTime: proposedTime.toISOString(),
        reasonCode: String(form.get('reasonCode') || ''),
        note: String(form.get('note') || '').trim()
      };

      if (kind === 'missed_break') {
        payload.punchType = String(form.get('punchType') || '');
      }

      if (kind === 'wrong_time') {
        if (!punchIds.includes(originalId)) {
          throw new Error('Select a verified original punch reference.');
        }

        payload.originalPunchId = originalId;
      }

      const key = JSON.stringify({
        scope: session.scope,
        employeeId: session.employeeId,
        payload
      });

      if (retry.current?.key !== key) {
        retry.current = {
          key,
          id: crypto.randomUUID()
        };
      }

      await request(
        session,
        '/corrections',
        'POST',
        {
          ...payload,
          clientRequestId: retry.current.id
        }
      );

      retry.current = null;

      setRows([]);
      setLoaded(false);

      setMessage(
        'Correction submitted successfully. Refresh requests to view its status.'
      );
    });
  }

  async function decide(
    row: Correction,
    action: 'approve' | 'reject'
  ) {
    if (props.mode !== 'management') return;

    const comment = window.prompt(
      `Enter the reason to ${action} this correction:`
    )?.trim();

    if (!comment) return;

    if (comment.length > 1000) {
      throw new Error('Comment must not exceed 1000 characters.');
    }

    const session = await getSession(props);

    await request(
      session,
      `/corrections/${row.id}/${action}`,
      'POST',
      { comment }
    );

    props.onChanged();

    setRows([]);
    setLoaded(false);

    setMessage(
      'Correction decision saved. Refresh requests to view its status.'
    );
  }

  if (!timePunchPilotEnabled) return null;

  return (
    <section className="card border-0 shadow-sm rounded-4 mb-4 p-4" style={attendanceLayoutStyle(box)}>
      <h3 className="fw-bold text-dark">
        {props.mode === 'employee'
          ? 'Attendance correction requests'
          : 'Correction review'}
      </h3>

      {props.mode === 'employee' && (
        <form onSubmit={submitCorrection}>
          <div style={fields}>
            <label style={field}>
              Shift date

              <input className="form-control"
                style={attendanceLayoutStyle(input)}
                type="date"
                value={shiftDate}
                max={sastToday()}
                required
                disabled={busy}
                onChange={event => {
                  setShiftDate(event.target.value);
                  setPunchIds([]);
                  setOriginalId('');
                }}
              />
            </label>

            <label style={field}>
              Correction type

              <select className="form-select"
                style={attendanceLayoutStyle(input)}
                value={kind}
                disabled={busy}
                onChange={event => {
                  setKind(event.target.value as Kind);
                  setPunchIds([]);
                  setOriginalId('');
                }}
              >
                <option value="missed_in">Missed clock-in</option>
                <option value="missed_out">Missed clock-out</option>
                <option value="missed_break">Missed break punch</option>
                <option value="wrong_time">Incorrect punch time</option>
              </select>
            </label>

            <label style={field}>
              Correct date and time (SAST)

              <input className="form-control"
                style={attendanceLayoutStyle(input)}
                type="datetime-local"
                name="proposedTime"
                required
                disabled={busy}
              />
            </label>

            {kind === 'missed_break' && (
              <label style={field}>
                Missing break event

                <select className="form-select" style={attendanceLayoutStyle(input)} name="punchType">
                  <option value="break_start">Start break</option>
                  <option value="break_end">End break</option>
                </select>
              </label>
            )}

            {kind === 'wrong_time' && (
              <>
                <button className="btn btn-info text-white"
                  style={attendanceLayoutStyle(button)}
                  type="button"
                  disabled={busy || !shiftDate}
                  onClick={() => void execute(loadOriginalPunches)}
                >
                  Load original punches
                </button>

                <label style={field}>
                  Original punch reference

                  <select className="form-select"
                    style={attendanceLayoutStyle(input)}
                    required
                    value={originalId}
                    onChange={event => setOriginalId(event.target.value)}
                  >
                    <option value="">Select known reference</option>

                    {punchIds.map(id => (
                      <option key={id} value={id}>
                        {id}
                      </option>
                    ))}
                  </select>
                </label>

                <small>
                  Confirm the original reference with HR if you are unsure.
                </small>
              </>
            )}

            <label style={field}>
              Reason

              <select className="form-select" style={attendanceLayoutStyle(input)} name="reasonCode" required>
                <option value="power_outage">Power outage</option>
                <option value="no_network">No network</option>
                <option value="device_issue">Device issue</option>
                <option value="forgot">Forgot</option>
                <option value="other">Other</option>
              </select>
            </label>
          </div>

          <label style={field}>
            Supporting explanation

            <textarea className="form-control"
              style={attendanceLayoutStyle(input)}
              name="note"
              maxLength={1000}
              rows={3}
              placeholder="Explain what happened"
            />
          </label>

          <button className="btn btn-info text-white"
            type="submit"
            style={attendanceLayoutStyle({ ...button, marginTop: 12 })}
            disabled={
              busy ||
              !shiftDate ||
              (kind === 'wrong_time' && !originalId)
            }
          >
            Submit correction
          </button>
        </form>
      )}

      <h4 className="fw-bold text-dark">Submitted requests</h4>

      <div style={fields}>
        <label style={field}>
          Status

          <select className="form-select"
            style={attendanceLayoutStyle(input)}
            value={status}
            disabled={busy}
            onChange={event => {
              setStatus(event.target.value);
              setRows([]);
              setLoaded(false);
            }}
          >
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
        </label>

        <button className="btn btn-outline-secondary"
          style={attendanceLayoutStyle(button)}
          disabled={busy}
          onClick={() => void execute(() => loadCorrections())}
        >
          {busy ? 'Please wait...' : 'Refresh requests'}
        </button>
      </div>

      {message && (
        <p role="status" style={{ background: '#edf4f0', padding: 10 }}>
          {message}
        </p>
      )}

      {loaded && rows.length === 0 && (
        <p>No correction requests found.</p>
      )}

      {rows.length > 0 && (
        <>
          <div style={{ overflowX: 'auto' }}>
            <table className="table table-hover align-middle mb-0" style={attendanceLayoutStyle({
              width: '100%',
              borderCollapse: 'collapse',
              textAlign: 'left'
            })}>
              <thead>
                <tr>
                  {props.mode === 'management' && <th>Employee</th>}
                  <th>Shift date</th>
                  <th>Correction</th>
                  <th>Proposed time</th>
                  <th>Reason</th>
                  <th>Status</th>
                  {props.mode === 'management' && <th>Decision</th>}
                </tr>
              </thead>

              <tbody>
                {rows.map(row => (
                  <tr key={row.id} style={{
                    borderTop: '1px solid #dce4e1'
                  }}>
                    {props.mode === 'management' && (
                      <td style={{ padding: 8 }}>
                        {props.employees.find(
                          employee => employee.id === row.employeeId
                        )?.name || row.employeeId}
                      </td>
                    )}

                    <td style={{ padding: 8 }}>{row.shiftDate}</td>
                    <td style={{ padding: 8 }}>{label(row.kind)}</td>

                    <td style={{ padding: 8 }}>
                      {formatTime(row.proposedTime)}
                    </td>

                    <td style={{ padding: 8 }}>
                      {label(row.reasonCode)}
                      <div>{row.note}</div>
                    </td>

                    <td style={{ padding: 8 }}>
                      {label(row.status)}
                      <div>{row.reviewComment}</div>
                    </td>

                    {props.mode === 'management' && (
                      <td style={{ padding: 8 }}>
                        {row.status === 'pending' && (
                          <div style={fields}>
                            <button className="btn btn-info text-white"
                              disabled={busy}
                              onClick={() => void execute(
                                () => decide(row, 'approve')
                              )}
                            >
                              Approve
                            </button>

                            <button className="btn btn-outline-danger"
                              disabled={busy}
                              onClick={() => void execute(
                                () => decide(row, 'reject')
                              )}
                            >
                              Reject
                            </button>
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <button className="btn btn-info text-white"
            style={attendanceLayoutStyle({ ...button, marginTop: 12 })}
            disabled={busy}
            onClick={() => void execute(
              () => loadCorrections(rows[rows.length - 1].id)
            )}
          >
            Older requests
          </button>
        </>
      )}
    </section>
  );
}