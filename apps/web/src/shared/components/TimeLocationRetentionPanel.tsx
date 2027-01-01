import {
  useCallback,
  useEffect,
  useRef,
  useState
} from 'react';

import {
  validRetentionScope,
  parseRetentionMonthsInput,
  parseLocationRetentionSettings
} from '../utils/timeLocationRetention';

import type {
  LocationRetentionSettings
} from '../utils/timeLocationRetention';

export type LocationRetentionRequest = (
  method: 'GET' | 'PUT',
  path: string,
  body?: unknown
) => Promise<unknown>;

interface Props {
  scope: string;
  sessionKey: string | number;
  request: LocationRetentionRequest;
}

const endpoint =
  '/manage/location-retention';

function RetentionSettingsContent({
  scope,
  request
}: Props) {

  const requestRef = useRef(request);
  requestRef.current = request;

  const epoch = useRef(0);

  const [policy, setPolicy] =
    useState<LocationRetentionSettings | null>(
      null
    );

  const [months, setMonths] =
    useState('');

  const [loading, setLoading] =
    useState(true);

  const [saving, setSaving] =
    useState(false);

  const [error, setError] =
    useState('');

  const [message, setMessage] =
    useState('');

  const load = useCallback(async () => {

    const current = ++epoch.current;

    setLoading(true);
    setSaving(false);
    setPolicy(null);
    setError('');
    setMessage('');

    try {

      const response =
        await requestRef.current(
          'GET',
          endpoint
        );

      const verified =
        parseLocationRetentionSettings(
          response,
          scope
        );

      if (epoch.current !== current) {
        return;
      }

      setPolicy(verified);

      setMonths(
        String(verified.retentionMonths)
      );

    } catch {

      if (epoch.current === current) {
        setError(
          'Location retention settings could not be loaded.'
        );
      }

    } finally {

      if (epoch.current === current) {
        setLoading(false);
      }
    }

  }, [scope]);

  useEffect(() => {

    void load();

    return () => {
      epoch.current++;
    };

  }, [load]);

  const parsedMonths =
    parseRetentionMonthsInput(months);

  const changed =
    policy !== null &&
    parsedMonths !== policy.retentionMonths;

  async function save() {

    if (
      !policy ||
      loading ||
      saving ||
      parsedMonths === null ||
      !changed
    ) {
      return;
    }

    const current = ++epoch.current;

    setSaving(true);
    setError('');
    setMessage('');

    try {

      const response =
        await requestRef.current(
          'PUT',
          endpoint,
          {
            retentionMonths: parsedMonths,

            expectedRevision:
              policy.revision
          }
        );

      const verified =
        parseLocationRetentionSettings(
          response,
          scope
        );

      if (epoch.current !== current) {
        return;
      }

      setPolicy(verified);

      setMonths(
        String(verified.retentionMonths)
      );

      setMessage(
        'Location retention settings saved successfully.'
      );

    } catch {

      if (epoch.current === current) {
        setError(
          'Unable to save the settings. Refresh the current policy and try again.'
        );
      }

    } finally {

      if (epoch.current === current) {
        setSaving(false);
      }
    }
  }

  return (
    <section className="card border-0 shadow-sm rounded-4 mb-4 p-4">

      <h5 className="fw-bold text-dark mb-2">
        Location data retention
      </h5>

      <p className="text-muted small mb-3">
        Configure how long employee location
        coordinates and estimated addresses are
        retained after verified payroll export.
      </p>

      {loading && (
        <p className="text-muted mb-0">
          Loading retention settings...
        </p>
      )}

      {error && (
        <div className="alert alert-warning" role="alert">
          {error}
        </div>
      )}

      {message && (
        <div className="alert alert-success" role="status">
          {message}
        </div>
      )}

      {!loading && !policy && (
        <button
          className="btn btn-outline-secondary"
          type="button"
          onClick={() => void load()}
        >
          Retry
        </button>
      )}

      {policy && (

        <form
          onSubmit={event => {
            event.preventDefault();
            void save();
          }}
        >

          <div
            className="mb-3"
            style={{ maxWidth: 300 }}
          >

            <label
              htmlFor="time-location-retention-months"
              className="form-label fw-semibold"
            >
              Retention period (months)
            </label>

            <input
              id="time-location-retention-months"
              className="form-control"
              type="number"
              min={1}
              step={1}
              value={months}
              disabled={saving}
              onChange={event =>
                setMonths(event.target.value)
              }
            />

            <div className="form-text">
              Default retention: 12 months.
            </div>

            {parsedMonths === null && (
              <div className="text-danger small mt-1">
                Enter a positive whole number of months.
              </div>
            )}

          </div>

          <div className="alert alert-light border small">

            <strong>
              Attendance history remains protected.
            </strong>

            <p className="mb-0 mt-1">
              Retention removes sensitive location
              evidence only. Punches, timesheets,
              site verification results and payroll
              records are preserved.
              Changes apply to future verified exports.
            </p>

          </div>

          {!policy.processingAvailable && (

            <p className="small text-muted">
              Retention processing is not active
              in this environment.
            </p>

          )}

          <div className="d-flex flex-wrap gap-2">

            <button
              type="submit"
              className="btn btn-info text-white"
              disabled={
                saving ||
                loading ||
                parsedMonths === null ||
                !changed
              }
            >
              {saving
                ? 'Saving...'
                : 'Save retention settings'}
            </button>

            <button
              type="button"
              className="btn btn-outline-secondary"
              disabled={saving || loading}
              onClick={() => void load()}
            >
              Refresh
            </button>

          </div>

        </form>

      )}

    </section>
  );
}

export function TimeLocationRetentionPanel(
  props: Props
) {

  if (!validRetentionScope(props.scope)) {
    return null;
  }

  return (
    <RetentionSettingsContent
      key={
        props.scope + ':' +
        String(props.sessionKey)
      }
      {...props}
    />
  );
}
