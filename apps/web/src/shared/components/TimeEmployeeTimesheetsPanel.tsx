import { useTimeAttendanceAccess } from '../utils/timeAttendanceAccess';
import { verifyConfiguredPunchSession } from '../utils/timeAttendanceAccess';
import { attendanceLayoutStyle } from './timeAttendanceTheme';
import React, { useEffect, useState } from 'react';



import {
  timePunchPilotEnabled
} from '../utils/usePunch';

interface PayLine {
  payCode: string;
  minutes: number;
}

interface TimesheetException {
  code: string;
  severity: string;
  resolved: boolean;
}

interface Timesheet {
  id: string;
  status: string;
  revision: number;
  workedMinutes: number;
  lines: PayLine[];
  exceptions: TimesheetException[];
}

interface TimesheetDay {
  shiftDate: string;
  state: string;
  periodStatus?: string;
  timesheet: Timesheet | null;
}

interface TimesheetWeek {
  employeeId: string;
  weekStart: string;
  weekEnd: string;
  days: TimesheetDay[];
}

function readToken(): string | null {
  try {
    return window.localStorage.getItem('token');
  } catch {
    return null;
  }
}

function todayInSouthAfrica(): string {

  const parts = new Intl.DateTimeFormat(
    'en-ZA',
    {
      timeZone: 'Africa/Johannesburg',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }
  ).formatToParts(new Date());

  const value = (name: string) =>
    parts.find(part => part.type === name)?.value;

  return (
    value('year') + '-' +
    value('month') + '-' +
    value('day')
  );
}

function mondayOf(date: string): string {

  const value = new Date(date + 'T00:00:00Z');

  if (!Number.isFinite(value.getTime())) {
    return mondayOf(todayInSouthAfrica());
  }

  const offset = (value.getUTCDay() + 6) % 7;

  value.setUTCDate(value.getUTCDate() - offset);

  return value.toISOString().slice(0, 10);
}

function addDays(date: string, days: number): string {

  const value = new Date(date + 'T00:00:00Z');

  value.setUTCDate(value.getUTCDate() + days);

  return value.toISOString().slice(0, 10);
}

function formatDate(date: string): string {

  return new Intl.DateTimeFormat(
    'en-ZA',
    {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC'
    }
  ).format(new Date(date + 'T00:00:00Z'));
}

function minutesLabel(minutes: number): string {

  const seconds = Math.round(minutes * 60);

  const hours = Math.floor(seconds / 3600);

  const remainingMinutes =
    Math.floor((seconds % 3600) / 60);

  const remainingSeconds = seconds % 60;

  return (
    hours + 'h ' +
    remainingMinutes + 'm' +
    (remainingSeconds ? ' ' + remainingSeconds + 's' : '')
  );
}

function label(value: string): string {
  return value
    .replace(/_/g, ' ')
    .replace(/^./, first => first.toUpperCase());
}

function statusColour(state: string): string {
  if (state === 'approved') return '#067647';

  if (
    state === 'review_required' ||
    state === 'stale' ||
    state === 'time_pending'
  ) {
    return '#b54708';
  }

  if (state === 'rejected') return '#b42318';

  return '#475467';
}

function validateWeek(
  data: any,
  employeeId: string,
  weekStart: string
): TimesheetWeek {

  if (
    !data ||
    data.employeeId !== employeeId ||
    data.weekStart !== weekStart ||
    data.weekEnd !== addDays(weekStart, 6) ||
    !Array.isArray(data.days) ||
    data.days.length !== 7
  ) {
    throw new Error('Timesheet response could not be verified');
  }

  for (let index = 0; index < 7; index++) {

    const day = data.days[index];

    if (
      !day ||
      day.shiftDate !== addDays(weekStart, index) ||
      typeof day.state !== 'string'
    ) {
      throw new Error('Invalid attendance day');
    }

    if (day.timesheet === null) {
      continue;
    }

    const row = day.timesheet;

    if (
      !row ||
      typeof row.id !== 'string' ||
      typeof row.status !== 'string' ||
      typeof row.workedMinutes !== 'number' ||
      !Number.isFinite(row.workedMinutes) ||
      row.workedMinutes < 0 ||
      !Array.isArray(row.lines) ||
      !Array.isArray(row.exceptions)
    ) {
      throw new Error('Invalid timesheet record');
    }

    if (row.lines.some((line: any) =>
      !line ||
      typeof line.payCode !== 'string' ||
      typeof line.minutes !== 'number' ||
      !Number.isFinite(line.minutes) ||
      line.minutes < 0
    )) {
      throw new Error('Invalid attendance pay-code line');
    }

    if (row.exceptions.some((item: any) =>
      !item ||
      typeof item.code !== 'string' ||
      typeof item.severity !== 'string' ||
      typeof item.resolved !== 'boolean'
    )) {
      throw new Error('Invalid attendance exception');
    }
  }

  return data as TimesheetWeek;
}

const buttonStyle: React.CSSProperties = {
  border: '1px solid #d0d5dd',
  borderRadius: 8,
  padding: '8px 14px',
  background: '#ffffff',
  cursor: 'pointer',
  color: '#344054'
};

function TimeEmployeeTimesheetsPanelContent() {

  const [token, setToken] = useState(readToken);

  const [weekStart, setWeekStart] = useState(
    () => mondayOf(todayInSouthAfrica())
  );

  const [data, setData] =
    useState<TimesheetWeek | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {

    if (!timePunchPilotEnabled) return;

    const updateAccount = () => {
      setToken(readToken());
    };

    window.addEventListener('storage', updateAccount);

    window.addEventListener('focus', updateAccount);

    const timer = window.setInterval(
      updateAccount,
      500
    );

    return () => {

      window.removeEventListener(
        'storage',
        updateAccount
      );

      window.removeEventListener(
        'focus',
        updateAccount
      );

      window.clearInterval(timer);
    };

  }, []);

  useEffect(() => {

    if (!timePunchPilotEnabled) return;

    let cancelled = false;

    const controller = new AbortController();

    setData(null);
    setError('');

    if (!token) {
      setLoading(false);
      setError('Sign in to view your timesheets.');
      return;
    }

    setLoading(true);

    async function load() {

      try {

        const currentToken = token;

        if (!currentToken) {
          throw new Error('Authentication required');
        }

        const session = await verifyConfiguredPunchSession(
          import.meta.env.VITE_API_URL,
          currentToken
        );

        if (
          cancelled ||
          readToken() !== currentToken
        ) {
          return;
        }

        const timeout = window.setTimeout(
          () => controller.abort(),
          15000
        );

        try {

          const response = await fetch(
            session.baseUrl +
              '/time/me/timesheets?weekStart=' +
              encodeURIComponent(weekStart),

            {
              headers: {
                Authorization: 'Bearer ' + session.token,

                'X-Time-Attendance-Scope':
                  session.scope,

                'X-Time-Attendance-Employee':
                  session.employeeId
              },

              signal: controller.signal,
              credentials: 'omit',
              cache: 'no-store',
              redirect: 'error'
            }
          );

          const body = await response.json();

          if (
            cancelled ||
            readToken() !== currentToken
          ) {
            return;
          }

          if (
            !response.ok ||
            body?.success !== true
          ) {
            throw new Error(
              body?.message ||
                'Unable to retrieve your timesheets.'
            );
          }

          const verified = validateWeek(
            body.data,
            session.employeeId,
            weekStart
          );

          setData(verified);

        } finally {
          window.clearTimeout(timeout);
        }

      } catch (failure) {

        if (!cancelled && readToken() === token) {
          setError(
            failure instanceof Error
              ? failure.message
              : 'Unable to retrieve timesheets.'
          );
        }

      } finally {

        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      cancelled = true;
      controller.abort();
    };

  }, [token, weekStart, refresh]);

  if (!timePunchPilotEnabled) {
    return null;
  }

  const visibleData =
    token && token === readToken()
      ? data
      : null;

  const total = visibleData?.days.reduce(
    (sum, day) =>
      sum + (day.timesheet?.workedMinutes || 0),
    0
  ) || 0;

  const generated = visibleData?.days.filter(
    day => day.timesheet !== null
  ).length || 0;

  function changeWeek(value: string) {
    setData(null);
    setWeekStart(mondayOf(value));
  }

  return (

    <section className="card border-0 shadow-sm rounded-4 mb-4 p-4"
      aria-label="My weekly timesheets"
      style={attendanceLayoutStyle({
        background: '#ffffff',
        border: '1px solid #e4e7ec',
        borderRadius: 12,
        padding: 20,
        margin: '20px 0',
        color: '#101828'
      })}
    >

      <h3 className="fw-bold text-dark" style={attendanceLayoutStyle({ marginTop: 0 })}>
        My weekly timesheets
      </h3>

      <div
        style={{
          display: 'flex',
          gap: 8,
          alignItems: 'center',
          flexWrap: 'wrap',
          marginBottom: 18
        }}
      >

        <button className="btn btn-info text-white"
          type="button"
          style={attendanceLayoutStyle(buttonStyle)}
          onClick={() =>
            changeWeek(addDays(weekStart, -7))
          }
        >
          Previous week
        </button>

        <input className="form-control"
          type="date"
          aria-label="Select attendance week"
          style={attendanceLayoutStyle(buttonStyle)}
          value={weekStart}
          onChange={event => {
            if (event.target.value) {
              changeWeek(event.target.value);
            }
          }}
        />

        <button className="btn btn-info text-white"
          type="button"
          style={attendanceLayoutStyle(buttonStyle)}
          onClick={() =>
            changeWeek(addDays(weekStart, 7))
          }
        >
          Next week
        </button>

        <button className="btn btn-outline-secondary"
          type="button"
          style={attendanceLayoutStyle(buttonStyle)}
          disabled={loading}
          onClick={() => setRefresh(value => value + 1)}
        >
          Refresh
        </button>

      </div>

      {loading && (
        <p role="status">Loading timesheets...</p>
      )}

      {error && (
        <p role="alert" style={{ color: '#b42318' }}>
          {error}
        </p>
      )}

      {visibleData && (

        <>
          <div
            style={{
              display: 'flex',
              gap: 24,
              flexWrap: 'wrap',
              background: '#f8fafc',
              padding: 16,
              borderRadius: 8,
              marginBottom: 16
            }}
          >

            <div>
              <small>Recorded work time</small>
              <h4 className="fw-bold text-dark" style={attendanceLayoutStyle({ margin: '4px 0' })}>
                {minutesLabel(total)}
              </h4>
            </div>

            <div>
              <small>Generated days</small>
              <h4 className="fw-bold text-dark" style={attendanceLayoutStyle({ margin: '4px 0' })}>
                {generated} / 7
              </h4>
            </div>

            <div>
              <small>Attendance week</small>
              <h4 className="fw-bold text-dark" style={attendanceLayoutStyle({ margin: '4px 0' })}>
                {visibleData.weekStart} ? {visibleData.weekEnd}
              </h4>
            </div>

          </div>

          <div style={{ overflowX: 'auto' }}>

            <table className="table table-hover align-middle mb-0"
              style={attendanceLayoutStyle({
                width: '100%',
                borderCollapse: 'collapse',
                textAlign: 'left'
              })}
            >
              <thead>
                <tr>
                  {[
                    'Date',
                    'Worked time',
                    'Pay codes',
                    'Exceptions',
                    'Status'
                  ].map(heading => (
                    <th
                      key={heading}
                      style={{
                        padding: 12,
                        background: '#f9fafb',
                        borderBottom: '1px solid #e4e7ec'
                      }}
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>

                {visibleData.days.map(day => (

                  <tr
                    key={day.shiftDate}
                    style={{
                      borderBottom: '1px solid #e4e7ec'
                    }}
                  >

                    <td style={{ padding: 12 }}>
                      {formatDate(day.shiftDate)}
                    </td>

                    <td style={{ padding: 12 }}>
                      {day.timesheet
                        ? minutesLabel(day.timesheet.workedMinutes)
                        : '?'}
                    </td>

                    <td style={{ padding: 12 }}>
                      {day.timesheet?.lines.length
                        ? day.timesheet.lines.map(line => (
                            <div key={line.payCode}>
                              {line.payCode}: {minutesLabel(line.minutes)}
                            </div>
                          ))
                        : '?'}
                    </td>

                    <td style={{ padding: 12 }}>
                      {day.timesheet?.exceptions.length
                        ? day.timesheet.exceptions.map((item, index) => (
                            <div
                              key={item.code + index}
                              style={{
                                color: item.resolved
                                  ? '#067647'
                                  : '#b54708'
                              }}
                            >
                              {label(item.code)}
                              {item.resolved ? ' (resolved)' : ''}
                            </div>
                          ))
                        : '?'}
                    </td>

                    <td style={{ padding: 12 }}>
                      <span
                        style={{
                          color: statusColour(day.state),
                          fontWeight: 600
                        }}
                      >
                        {label(day.state)}
                      </span>

                      {day.periodStatus && (
                        <div style={{
                          color: '#667085',
                          fontSize: 12
                        }}>
                          Period: {label(day.periodStatus)}
                        </div>
                      )}
                    </td>
                  </tr>

                ))}

              </tbody>
            </table>

          </div>

          <p
            style={{
              marginTop: 16,
              color: '#667085',
              fontSize: 13
            }}
          >
            Timesheet information is subject to review and
            payroll approval. Missing days are not treated as
            zero payable hours.
          </p>

        </>

      )}

    </section>
  );
}

export function TimeEmployeeTimesheetsPanel() {
  const access = useTimeAttendanceAccess();



  if (access.status !== 'enabled') return null;



  return (
    <TimeEmployeeTimesheetsPanelContent key={access.version} />
  );
}
