
import { useState } from 'react';

import {
  chooseWorkingMode,
  isWorkingMode,
  workingModeLabels,
  type WorkingMode
} from '../utils/timePunchWorkMode';

import { useTimeAttendanceAccess } from '../utils/timeAttendanceAccess';
import { attendanceLayoutStyle } from './timeAttendanceTheme';
import type { CSSProperties } from 'react';

import {
  timePunchPilotEnabled,
  usePunch,
} from '../utils/usePunch';

import type {
  PunchType,
} from '../utils/timePunchQueue';

export { timePunchPilotEnabled };

const actions: {
  type: PunchType;
  label: string;
}[] = [
  { type: 'in', label: 'Clock in' },
  { type: 'out', label: 'Clock out' },
  { type: 'break_start', label: 'Start break' },
  { type: 'break_end', label: 'End break' },
];

const card: CSSProperties = {
  background: '#fff',
  border: '1px solid #e4e7ec',
  borderRadius: 14,
  padding: 22,
  marginBottom: 16,
};

function formatTime(value: string | null) {
  if (!value) return '-';

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return '-';

  return date.toLocaleString('en-ZA', {
    timeZone: 'Africa/Johannesburg',
  });
}

function TimePunchPanelContent() {
  const punch = usePunch();

  const [modeChoice, setModeChoice] = useState<{
    revision: string | null;
    mode: WorkingMode;
  } | null>(null);

  const allowedModes =
    punch.locationPolicy?.allowedWorkModes ?? [];

  const selectedMode = chooseWorkingMode(
    allowedModes,
    modeChoice?.revision === punch.locationPolicy?.revision
      ? modeChoice?.mode
      : undefined
  );

  const needsModeSelection =
    allowedModes.length > 1 && !selectedMode;

  const confirmedStatus = !punch.confirmed
    ? 'Awaiting confirmation'
    : punch.confirmed.onBreak
      ? 'On break'
      : punch.confirmed.clockedIn
        ? 'Clocked in'
        : 'Clocked out';

  return (
    <section className="card border-0 shadow-sm rounded-4 mb-4 p-4" style={attendanceLayoutStyle(card)}>
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        gap: 12,
        alignItems: 'center',
        flexWrap: 'wrap',
      }}>
        <h3 className="fw-bold text-dark" style={attendanceLayoutStyle({ margin: 0 })}>
          Time and attendance
        </h3>

        <span style={{
          color: punch.online ? '#147d64' : '#b45309',
          fontWeight: 600,
        }}>
          {punch.online ? 'Online' : 'Offline'}
        </span>
      </div>

      <p style={{
        fontSize: 12,
        color: '#667085',
      }}>
        Server-verified attendance
      </p>

      {!punch.projected.clockedIn && allowedModes.length > 0 && (
        <div className="mb-3">

          <label
            className="form-label fw-semibold"
            htmlFor="employee-working-mode"
          >
            Working mode
          </label>

          <select
            id="employee-working-mode"
            className="form-select"
            value={selectedMode ?? ''}
            disabled={punch.busy || allowedModes.length === 1}
            onChange={event => {
              const value = event.target.value;

              setModeChoice(
                isWorkingMode(value)
                  ? {
                      revision:
                        punch.locationPolicy?.revision ?? null,
                      mode: value
                    }
                  : null
              );
            }}
          >
            {allowedModes.length > 1 && (
              <option value="">Select working mode</option>
            )}

            {allowedModes.map(mode => (
              <option key={mode} value={mode}>
                {workingModeLabels[mode]}
              </option>
            ))}
          </select>

          {needsModeSelection && (
            <small className="text-muted">
              Select your working mode before clocking in.
            </small>
          )}
        </div>
      )}

      {punch.locationPolicy?.locationRequired && (
        <div style={{
          border: '1px solid #d0d5dd',
          borderRadius: 10,
          padding: 14,
          marginTop: 12,
          background: '#f8fafc',
          fontSize: 13,
        }}>
          <strong>Attendance location</strong>

          <p style={{ margin: '8px 0', lineHeight: 1.6 }}>
            {punch.locationPolicy.notice}
          </p>

          {punch.locationPolicy.acknowledged ? (
            <span style={{ color: '#176452' }}>
              Location notice acknowledged.
            </span>
          ) : (
            <button className="btn btn-info text-white"
              type="button"
              disabled={punch.busy || !punch.online}
              onClick={() => {
                void punch.acknowledgeLocation();
              }}
              style={attendanceLayoutStyle({
                border: 0,
                borderRadius: 8,
                padding: '10px 14px',
                background: '#176452',
                color: '#fff',
              })}
            >
              Acknowledge location notice
            </button>
          )}

          <p style={{ marginBottom: 0, color: '#667085' }}>
            One position may be sent when you punch.
            No background tracking takes place.
            Offline punches are saved without GPS.
          </p>
        </div>
      )}

      {punch.locationMessage && (
        <p role="status" style={{
          color: '#475467',
          fontSize: 13,
          marginTop: 10,
        }}>
          {punch.locationMessage}
        </p>
      )}

      <div style={{ margin: '18px 0' }}>
        <strong>{confirmedStatus}</strong>

        <p style={{
          color: '#667085',
          fontSize: 13,
          marginBottom: 0,
        }}>
          Last server-confirmed punch: {
            formatTime(
              punch.confirmed?.lastEffectiveTime ?? null
            )
          }
        </p>
      </div>

      <div
        role="status"
        aria-live="polite"
        style={{
          background: '#f0f7f4',
          padding: 12,
          borderRadius: 8,
          marginBottom: 16,
          fontSize: 14,
        }}
      >
        {punch.message}
      </div>

      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
        gap: 10,
      }}>
        {actions.map(action => {
          const disabled =
            !punch.canCapture(action.type) ||
            (action.type === 'in' && needsModeSelection);

          return (
            <button className="btn btn-info text-white"
              key={action.type}
              type="button"
              disabled={disabled}
              onClick={() => {
                void punch.capture(
                  action.type,
                  action.type === 'in'
                    ? selectedMode
                    : undefined
                );

                if (action.type === 'in') {
                  setModeChoice(null);
                }
              }}
              style={attendanceLayoutStyle({
                border: 0,
                padding: 12,
                borderRadius: 8,
                fontWeight: 600,
                background: disabled ? '#e4e7ec' : '#176452',
                color: disabled ? '#7a8290' : '#fff',
                cursor: disabled ? 'not-allowed' : 'pointer',
              })}
            >
              {action.label}
            </button>
          );
        })}
      </div>

      <div style={{ marginTop: 20 }}>
        <strong>
          Unsynchronised punches: {punch.pending.length}
        </strong>

        {punch.pending.length > 0 && (
          <ul style={{ paddingLeft: 20 }}>
            {punch.pending.map(entry => (
              <li
                key={entry.clientPunchId}
                style={{
                  fontSize: 13,
                  padding: '5px 0',
                  color: entry.state === 'needs_review'
                    ? '#b42318'
                    : '#667085',
                }}
              >
                {entry.type.replace('_', ' ')}
                {entry.workMode
                  ? ' - ' + workingModeLabels[entry.workMode]
                  : ''}
                {' - '}
                {formatTime(entry.deviceTime)}
                {' - '}
                {entry.state === 'needs_review'
                  ? 'Requires correction'
                  : 'Saved, waiting to sync'}
              </li>
            ))}
          </ul>
        )}

        <button className="btn btn-outline-secondary"
          type="button"
          disabled={punch.busy || !punch.online}
          onClick={() => {
            void punch.synchronise();
          }}
          style={attendanceLayoutStyle({
            border: '1px solid #d0d5dd',
            borderRadius: 8,
            padding: '8px 12px',
            background: '#fff',
            marginTop: 12,
            cursor: 'pointer',
          })}
        >
          Synchronise now
        </button>
      </div>
    </section>
  );
}
export function TimePunchPanel() {
  const access = useTimeAttendanceAccess();


  if (access.status === 'checking') {
    return (
      <div className="card border-0 shadow-sm rounded-4 p-4">
        Verifying attendance access...
      </div>
    );
  }

  if (access.status === 'unavailable') {
    return (
      <div className="alert alert-warning">
        Attendance access could not be verified.
        Reconnect or refresh the page.
      </div>
    );
  }


  if (access.status !== 'enabled') return null;



  return (
    <TimePunchPanelContent key={access.version} />
  );
}
