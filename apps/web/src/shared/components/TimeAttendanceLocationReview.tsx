import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState
} from 'react';

import {
  parseLocationReview,
  reviewEmployees,
  locationStatusLabel,
  locationMarkerColour,
  todaySast,
  type LocationReviewResult,
  type LocationReviewRow
} from '../utils/timeLocationReview';

const AttendanceMap = lazy(
  () => import('./TimeAttendanceLocationMap')
);

interface Props {
  scope: string;
  employeeOptions?: unknown;
}

export const timeLocationReviewEnabled =
  import.meta.env.DEV === true &&
  import.meta.env.VITE_ENABLE_TIME_LOCATION_EVIDENCE_PILOT === 'true' &&
  typeof window !== 'undefined' &&
  ['localhost','127.0.0.1'].includes(
    window.location.hostname
  );

function readToken(): string | null {

  try {
    return window.localStorage.getItem('token');
  } catch {
    return null;
  }
}

function apiBase(): string {

  const url = new URL(import.meta.env.VITE_API_URL);

  if (
    url.protocol !== 'http:' ||
    !['localhost','127.0.0.1'].includes(url.hostname) ||
    !url.port ||
    url.pathname.replace(/\/$/,'') !== '/api/v1' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('An explicit local attendance API is required');
  }

  return url.origin + '/api/v1/time';
}

function configuredMapStyle(): string | undefined {

  const value =
    import.meta.env.VITE_TIME_LOCATION_REVIEW_MAP_STYLE_URL ||
    import.meta.env.VITE_MAP_STYLE_URL;

  if (!value) return undefined;

  try {

    const url = new URL(value);

    if (url.username || url.password) return undefined;

    if (
      url.protocol === 'https:' ||
      (
        url.protocol === 'http:' &&
        ['localhost','127.0.0.1'].includes(url.hostname)
      )
    ) {
      return url.toString();
    }

  } catch {
    return undefined;
  }

  return undefined;
}

function formatTime(value: string) {

  return new Date(value).toLocaleString('en-ZA',{
    timeZone:'Africa/Johannesburg'
  });
}

function revealAttendanceDetails(
  panel: HTMLDivElement | null
) {
  if (!panel) return;

  panel.focus({ preventScroll: true });

  panel.scrollIntoView({
    behavior: 'auto',
    block: 'center'
  });
}

export function TimeAttendanceLocationReview({
  scope,
  employeeOptions
}: Props) {

  const token = useRef(readToken());

  const controller =
    useRef<AbortController | null>(null);

  const active = useRef(true);

  const [date,setDate] = useState(todaySast);

  const [employeeId,setEmployeeId] =
    useState('');

  const [result,setResult] =
    useState<LocationReviewResult | null>(null);

  const [selected,setSelected] =
    useState<string | null>(null);

  const detailPanel =
    useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (selected !== null) {
      revealAttendanceDetails(detailPanel.current);
    }
  }, [selected]);

  function openLocationDetails(id: string) {

    if (selected === id) {
      revealAttendanceDetails(detailPanel.current);
      return;
    }

    setSelected(id);
  }

  const [busy,setBusy] = useState(false);

  const [message,setMessage] = useState('');

  const [invalidSession,setInvalidSession] =
    useState(false);

  function clearReview() {

    controller.current?.abort();
    controller.current = null;

    setResult(null);
    setSelected(null);
    setBusy(false);
    setMessage('');
  }

  useEffect(() => {

    active.current = true;

    const checkSession = () => {

      if (readToken() !== token.current) {

        controller.current?.abort();
        controller.current = null;

        setResult(null);
        setSelected(null);
        setBusy(false);
        setInvalidSession(true);
      }
    };

    window.addEventListener('storage',checkSession);
    window.addEventListener('focus',checkSession);

    const interval = window.setInterval(
      checkSession,1000
    );

    return () => {

      active.current = false;

      controller.current?.abort();

      window.removeEventListener(
        'storage',checkSession
      );

      window.removeEventListener(
        'focus',checkSession
      );

      window.clearInterval(interval);
    };

  },[]);

  async function load(page = 1) {

    if (
      !token.current ||
      token.current !== readToken() ||
      invalidSession
    ) {
      return;
    }

    controller.current?.abort();

    const current = new AbortController();

    controller.current = current;

    setBusy(true);
    setResult(null);
    setSelected(null);
    setMessage('');

    const timeout = window.setTimeout(
      () => current.abort(),
      15000
    );

    try {

      const query = new URLSearchParams({
        date,
        page:String(page)
      });

      if (employeeId) {
        query.set('employeeId',employeeId);
      }

      const response = await fetch(
        apiBase() +
        '/manage/location-evidence?' +
        query.toString(),
        {
          headers:{
            Authorization:'Bearer ' + token.current,
            'X-Time-Management-Scope':scope
          },

          cache:'no-store',
          redirect:'error',
          credentials:'omit',
          signal:current.signal
        }
      );

      if (response.status === 404) {
        throw new Error('Location review is unavailable for this selection.');
      }

      if (!response.ok) {
        throw new Error('Attendance locations could not be loaded.');
      }

      const body = await response.json();

      if (
        !active.current ||
        controller.current !== current ||
        current.signal.aborted ||
        token.current !== readToken()
      ) {
        return;
      }

      const verified = parseLocationReview(
        body,scope,date,page
      );

      setResult(verified);

      if (!verified.rows.length) {
        setMessage('No attendance punches found for the selected date.');
      }

    } catch(error) {

      if (
        active.current &&
        controller.current === current &&
        token.current === readToken()
      ) {
        setMessage(
          error instanceof Error
            ? error.message
            : 'Location review unavailable.'
        );
      }

    } finally {

      window.clearTimeout(timeout);

      if (
        active.current &&
        controller.current === current
      ) {
        setBusy(false);
      }
    }
  }

  if (
    !timeLocationReviewEnabled ||
    invalidSession ||
    readToken() !== token.current
  ) {
    return null;
  }

  const rows = result?.rows ?? [];

  const employees = reviewEmployees(
    employeeOptions,rows
  );

  const selectedRow = rows.find(
    row => row.punchId === selected
  );

  const styleUrl = configuredMapStyle();

  const located = rows.filter(row => row.evidence);

  function statusBadge(row: LocationReviewRow) {

    return (
      <span
        className="fw-semibold"
        style={{color:locationMarkerColour(row)}}
      >
        {locationStatusLabel(row)}
      </span>
    );
  }

  return (
    <section className="card border-0 shadow-sm rounded-4 p-4 mb-4">

      <h3 className="fw-bold mb-3">
        Attendance location review
      </h3>

      <div className="row g-3 align-items-end mb-4">

        <div className="col-md-4">

          <label className="form-label">
            Attendance date
          </label>

          <input
            type="date"
            className="form-control"
            value={date}
            onChange={event => {
              clearReview();
              setDate(event.target.value);
            }}
          />

        </div>

        <div className="col-md-5">

          <label className="form-label">
            Employee
          </label>

          <select
            className="form-select"
            value={employeeId}
            onChange={event => {
              clearReview();
              setEmployeeId(event.target.value);
            }}
          >

            <option value="">All authorised employees</option>

            {employees.map(employee => (
              <option key={employee.id} value={employee.id}>
                {employee.name}
              </option>
            ))}

          </select>

        </div>

        <div className="col-md-3">

          <button
            type="button"
            className="btn btn-info text-white w-100"
            disabled={busy || !date}
            onClick={() => void load(1)}
          >
            {busy ? 'Loading...' : 'View attendance locations'}
          </button>

        </div>
      </div>

      {message && (
        <div className="alert alert-info">
          {message}
        </div>
      )}

      {result && (
        <>

          <div className="d-flex flex-wrap gap-4 mb-3">

            <div>
              <div className="text-muted small">Punches on page</div>
              <strong>{rows.length}</strong>
            </div>

            <div>
              <div className="text-muted small">With location</div>
              <strong>{located.length}</strong>
            </div>

            <div>
              <div className="text-muted small">Without location</div>
              <strong>{rows.length-located.length}</strong>
            </div>

          </div>

          {located.length > 0 && styleUrl && (

            <Suspense fallback={
              <p className="text-muted">
                Loading attendance map...
              </p>
            }>

              <AttendanceMap
                key={date+':'+result.page+':'+employeeId}
                rows={rows}
                styleUrl={styleUrl}
                selected={selected}
                onSelect={openLocationDetails}
              />

            </Suspense>
          )}

          {located.length > 0 && !styleUrl && (
            <p className="text-muted">
              A configured map style is required to display the map.
              Location information remains available in the table.
            </p>
          )}

          {selectedRow && (

            <div
              ref={detailPanel}
              tabIndex={-1}
              role="region"
              aria-label="Selected attendance location details"
              className="border rounded-3 p-3 mb-3"
            >

              <strong>{selectedRow.employeeName}</strong>

              <div>{formatTime(selectedRow.effectiveTime)}</div>

              <div>{statusBadge(selectedRow)}</div>

              <div>
                Estimated address: {
                  selectedRow.evidence?.address ||
                  'Unavailable'
                }
              </div>

              {selectedRow.evidence && (
                <div className="small text-muted">
                  GPS accuracy: {
                    Math.round(
                      selectedRow.evidence.location.accuracyM
                    )
                  } m
                </div>
              )}

            </div>
          )}

          <div className="table-responsive">

            <table className="table table-hover align-middle">

              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Time</th>
                  <th>Punch</th>
                  <th>Working mode</th>
                  <th>Location status</th>
                  <th>Estimated address</th>
                </tr>
              </thead>

              <tbody>

                {rows.map(row => (

                  <tr key={row.punchId}>

                    <td>{row.employeeName}</td>

                    <td>{formatTime(row.effectiveTime)}</td>

                    <td>{row.type.replace('_',' ')}</td>

                    <td>
                      <span className="text-capitalize">
                        {row.workMode || 'Not recorded'}
                      </span>

                      {row.workModeStatus === 'unapproved' && (
                        <div className="text-danger small">
                          Unapproved mode
                        </div>
                      )}
                    </td>

                    <td>

                      {statusBadge(row)}

                      {row.siteName && (
                        <div className="small text-muted">
                          {row.siteName}
                        </div>
                      )}

                    </td>

                    <td>

                      {row.evidence?.address ||
                        'Unavailable'}

                      {row.evidence && (

                        <div className="small text-muted">

                          Accuracy: {
                            Math.round(
                              row.evidence.location.accuracyM
                            )
                          } m

                          <button
                            type="button"
                            className="btn btn-link btn-sm"
                            onClick={() =>
                              openLocationDetails(row.punchId)
                            }
                          >
                            View details
                          </button>

                        </div>
                      )}

                    </td>

                  </tr>
                ))}

              </tbody>

            </table>

          </div>

          <div className="d-flex justify-content-between align-items-center">

            <button
              type="button"
              className="btn btn-outline-secondary"
              disabled={busy || result.page <= 1}
              onClick={() => void load(result.page-1)}
            >
              Previous
            </button>

            <span>Page {result.page}</span>

            <button
              type="button"
              className="btn btn-outline-secondary"
              disabled={busy || !result.hasMore}
              onClick={() => void load(result.page+1)}
            >
              Next
            </button>

          </div>

        </>
      )}

    </section>
  );
}
