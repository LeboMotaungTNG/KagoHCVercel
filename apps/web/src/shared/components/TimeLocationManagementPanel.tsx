import { useTimeAttendanceAccess } from '../utils/timeAttendanceAccess';
import {
  productionAttendanceConfigured,
  localAttendanceConfigured
} from '../utils/timeAttendanceAccess';

import { isAllowedAttendanceApi } from '../utils/timeAttendanceAccess';
import { attendanceLayoutStyle } from './timeAttendanceTheme';
import { useEffect, useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';

export const timeLocationManagementEnabled =
  productionAttendanceConfigured ||
  (
    localAttendanceConfigured &&
    import.meta.env.VITE_ENABLE_TIME_LOCATION_PILOT === 'true'
  );

interface Site {
  id: string;
  name: string;
  address: string;
  centre: {
    type: 'Point';
    coordinates: number[];
  };
  radiusM: number;
  active: boolean;
}

interface EmployeeRow {
  id: string;
  name: string;
  code: string;
  policy: {
    revision: string | null;
    locationRequired: boolean;
    siteIds: string[];
    acknowledgedAt: string | null;
  };
}

interface ManagementData {
  scope: string;
  ownerId: string;
  actorId: string;
  role: string;
  page: number;
  hasMore: boolean;
  sitesTruncated: boolean;
  sites: Site[];
  employees: EmployeeRow[];
}

interface SiteForm {
  id: string;
  name: string;
  address: string;
  lat: string;
  lng: string;
  radiusM: string;
}

const emptySite: SiteForm = {
  id: '',
  name: '',
  address: '',
  lat: '',
  lng: '',
  radiusM: '150',
};

const field: CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '10px 12px',
  border: '1px solid #d0d5dd',
  borderRadius: 8,
  background: '#fff',
};

const button: CSSProperties = {
  padding: '9px 14px',
  borderRadius: 8,
  border: '1px solid #d0d5dd',
  background: '#fff',
  cursor: 'pointer',
};

const primary: CSSProperties = {
  ...button,
  background: '#176452',
  borderColor: '#176452',
  color: '#fff',
};

function readToken(): string | null {
  try {
    return localStorage.getItem('token');
  } catch {
    return null;
  }
}

function apiBase(): string {
  const url = new URL(import.meta.env.VITE_API_URL);

  if (
    !isAllowedAttendanceApi(url) ||
    url.pathname.replace(/\/$/, '') !== '/api/v1' ||
    url.username || url.password ||
    url.search || url.hash
  ) {
    throw new Error('Explicit local attendance API required.');
  }

  return url.origin + '/api/v1/time';
}

class RequestError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

async function callAPI(
  token: string,
  endpoint: string,
  method = 'GET',
  body?: unknown,
  scope?: string,
  revision?: string
) {
  if (readToken() !== token) {
    throw new Error('Account changed. Refresh this page.');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(apiBase() + endpoint, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(scope
          ? { 'X-Time-Management-Scope': scope }
          : {}),
        ...(revision !== undefined
          ? { 'X-Time-Location-Policy-Revision': revision }
          : {}),
      },
      ...(body !== undefined
        ? { body: JSON.stringify(body) }
        : {}),
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      signal: controller.signal,
    });

    const result = await response.json();

    if (
      !response.ok ||
      result.success !== true ||
      readToken() !== token
    ) {
      throw new RequestError(
        response.status,
        result.message || 'Request could not be completed.'
      );
    }

    return result.data;
  } finally {
    clearTimeout(timeout);
  }
}

function TimeLocationManagementPanelContent() {
  const [data, setData] = useState<ManagementData | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);

  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');
  const [form, setForm] = useState<SiteForm>(emptySite);

  const [selected, setSelected] = useState<EmployeeRow | null>(null);
  const [assigned, setAssigned] = useState<string[]>([]);
  const [required, setRequired] = useState(false);

  async function refresh(
    page = 1,
    query = search,
    expectedScope?: string
  ) {
    const current = readToken();

    if (!current) {
      setData(null);
      setToken(null);
      return;
    }

    setBusy(true);

    try {
      const params = new URLSearchParams({
        search: query.trim(),
        page: String(page),
      });

      const result = await callAPI(
        current,
        `/manage/location?${params}`,
        'GET',
        undefined,
        expectedScope
      ) as ManagementData;

      if (
        current !== readToken() ||
        !['owner', 'hr', 'hr_manager'].includes(result.role) ||
        result.scope !== `${result.ownerId}:${result.actorId}` ||
        !Array.isArray(result.sites) ||
        !Array.isArray(result.employees)
      ) {
        throw new Error('Management account could not be verified.');
      }

      setToken(current);
      setData(result);
      setDenied(false);
      setSelected(null);
      setAssigned([]);
    } catch (error) {
      setData(null);
      setSelected(null);

      if (error instanceof RequestError && error.status === 403) {
        setDenied(true);
        return;
      }

      setMessage(
        error instanceof Error
          ? error.message
          : 'Unable to load attendance settings.'
      );
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!timeLocationManagementEnabled) return;

    void refresh(1, '');

    const accountChanged = () => {
      setData(null);
      setToken(null);
      setSelected(null);
      setForm(emptySite);
      void refresh(1, '');
    };

    window.addEventListener('storage', accountChanged);

    return () => {
      window.removeEventListener('storage', accountChanged);
    };
  }, []);

  async function mutate(
    endpoint: string,
    method: string,
    body?: unknown,
    revision?: string
  ) {
    if (!data || !token || readToken() !== token || busy) return;

    setBusy(true);
    setMessage('');

    try {
      await callAPI(
        token,
        endpoint,
        method,
        body,
        data.scope,
        revision
      );

      await refresh(data.page, search, data.scope);
      setMessage('Change submitted. Review the refreshed settings.');
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'Unable to save settings.'
      );

      if (
        error instanceof RequestError &&
        [401, 403, 409].includes(error.status)
      ) {
        setData(null);
        setSelected(null);
      }
    } finally {
      setBusy(false);
    }
  }

  async function saveSite(event: FormEvent) {
    event.preventDefault();

    const lat = Number(form.lat);
    const lng = Number(form.lng);
    const radiusM = Number(form.radiusM);

    if (
      !form.name.trim() ||
      !form.lat.trim() ||
      !form.lng.trim() ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      !Number.isFinite(radiusM) ||
      lat < -90 || lat > 90 ||
      lng < -180 || lng > 180 ||
      radiusM < 50 || radiusM > 1000
    ) {
      setMessage(
        'Provide valid coordinates and a radius from 50 to 1000 metres.'
      );
      return;
    }

    await mutate(
      form.id ? `/sites/${form.id}` : '/sites',
      form.id ? 'PUT' : 'POST',
      {
        name: form.name.trim(),
        address: form.address.trim(),
        centre: {
          type: 'Point',
          coordinates: [lng, lat],
        },
        radiusM,
      }
    );
  }

  function editSite(site: Site) {
    setForm({
      id: site.id,
      name: site.name,
      address: site.address,
      lat: String(site.centre.coordinates[1]),
      lng: String(site.centre.coordinates[0]),
      radiusM: String(site.radiusM),
    });
  }

  function selectEmployee(employee: EmployeeRow) {
    setSelected(employee);
    setAssigned(employee.policy.siteIds);
    setRequired(employee.policy.locationRequired);
  }

  if (
    !timeLocationManagementEnabled ||
    denied ||
    (token && token !== readToken())
  ) return null;

  return (
    <section className="card border-0 shadow-sm rounded-4 mb-4 p-4" style={attendanceLayoutStyle({
      margin: '24px 0',
      border: '1px solid #e4e7ec',
      borderRadius: 14,
      padding: 24,
      background: '#fff',
      color: '#182230',
    })}>
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 12,
      }}>
        <div>
          <h2 className="fw-bold text-dark" style={attendanceLayoutStyle({ margin: 0 })}>Attendance sites</h2>
          <p style={{ color: '#667085', margin: '6px 0' }}>
            Configure work sites and employee location requirements.
          </p>
        </div>

        <button className="btn btn-outline-secondary"
          type="button"
          style={attendanceLayoutStyle(button)}
          disabled={busy}
          onClick={() => void refresh(1)}
        >
          Refresh
        </button>
      </div>

      {message && (
        <p role="status" style={{ padding: 12, background: '#f2f4f7' }}>
          {message}
        </p>
      )}

      {busy && <p role="status">Loading or saving settings...</p>}

      {!data ? (
        <p>Waiting for authorised account verification.</p>
      ) : (
        <>
          <h3 className="fw-bold text-dark">{form.id ? 'Edit work site' : 'Create work site'}</h3>

          <form onSubmit={saveSite} style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: 14,
            padding: 16,
            background: '#f8fafc',
            borderRadius: 10,
          }}>
            {([
              ['name', 'Site name'],
              ['address', 'Address'],
              ['lat', 'Latitude'],
              ['lng', 'Longitude'],
              ['radiusM', 'Geofence radius (metres)'],
            ] as const).map(([key, label]) => (
              <label key={key} style={{ display: 'grid', gap: 6 }}>
                {label}
                <input className="form-control"
                  style={attendanceLayoutStyle(field)}
                  value={form[key]}
                  required={key !== 'address'}
                  maxLength={key === 'address' ? 500 : 120}
                  onChange={event => setForm(previous => ({
                    ...previous,
                    [key]: event.target.value,
                  }))}
                  disabled={busy}
                />
              </label>
            ))}

            <div style={{ display: 'flex', alignItems: 'end', gap: 8 }}>
              <button className="btn btn-info text-white" type="submit" style={attendanceLayoutStyle(primary)} disabled={busy}>
                {form.id ? 'Save site' : 'Create site'}
              </button>

              <button className="btn btn-info text-white"
                type="button"
                style={attendanceLayoutStyle(button)}
                disabled={busy}
                onClick={() => setForm(emptySite)}
              >
                Clear
              </button>
            </div>
          </form>

          <div style={{ overflowX: 'auto', marginTop: 20 }}>
            <table className="table table-hover align-middle mb-0" style={attendanceLayoutStyle({ width: '100%', borderCollapse: 'collapse' })}>
              <thead>
                <tr style={{ textAlign: 'left', background: '#f2f4f7' }}>
                  {['Site', 'Radius', 'Status', 'Actions'].map(label => (
                    <th key={label} style={{ padding: 12 }}>{label}</th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {data.sites.map(site => (
                  <tr key={site.id} style={{ borderBottom: '1px solid #eee' }}>
                    <td style={{ padding: 12 }}>
                      <strong>{site.name}</strong>
                      <div style={{ fontSize: 12, color: '#667085' }}>
                        {site.address}
                      </div>
                    </td>
                    <td>{site.radiusM} m</td>
                    <td>{site.active ? 'Active' : 'Inactive'}</td>
                    <td>
                      <button className="btn btn-info text-white"
                        type="button"
                        style={attendanceLayoutStyle(button)}
                        disabled={busy}
                        onClick={() => editSite(site)}
                      >
                        Edit
                      </button>

                      {site.active && (
                        <button className="btn btn-outline-danger"
                          type="button"
                          style={attendanceLayoutStyle({ ...button, color: '#b42318', margin: 6 })}
                          disabled={busy}
                          onClick={() => {
                            if (window.confirm(
                              `Deactivate ${site.name}? Historical records remain retained.`
                            )) {
                              void mutate(`/sites/${site.id}`, 'DELETE');
                            }
                          }}
                        >
                          Deactivate
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {data.sites.length === 0 && <p>No work sites configured.</p>}

            {data.sitesTruncated && (
              <p>Site listing limit reached. Request additional pagination.</p>
            )}
          </div>

          <h3 className="fw-bold text-dark" style={attendanceLayoutStyle({ marginTop: 28 })}>Employee site assignments</h3>

          <form
            onSubmit={event => {
              event.preventDefault();
              void refresh(1, search, data.scope);
            }}
            style={{ display: 'flex', gap: 10 }}
          >
            <input className="form-control"
              aria-label="Search employees"
              style={attendanceLayoutStyle(field)}
              placeholder="Search employee name or code"
              value={search}
              maxLength={100}
              onChange={event => setSearch(event.target.value)}
            />

            <button className="btn btn-info text-white" type="submit" style={attendanceLayoutStyle(button)} disabled={busy}>
              Search
            </button>
          </form>

          <div style={{ overflowX: 'auto', marginTop: 12 }}>
            <table className="table table-hover align-middle mb-0" style={attendanceLayoutStyle({ width: '100%', borderCollapse: 'collapse' })}>
              <thead>
                <tr style={{ textAlign: 'left', background: '#f2f4f7' }}>
                  {['Employee', 'Location required', 'Sites', 'Notice', 'Action'].map(label => (
                    <th key={label} style={{ padding: 10 }}>{label}</th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {data.employees.map(employee => (
                  <tr key={employee.id} style={{ borderBottom: '1px solid #eee' }}>
                    <td style={{ padding: 12 }}>
                      <strong>{employee.name}</strong>
                      <div style={{ color: '#667085', fontSize: 12 }}>
                        {employee.code}
                      </div>
                    </td>
                    <td>{employee.policy.locationRequired ? 'Yes' : 'No'}</td>
                    <td>{employee.policy.siteIds.length}</td>
                    <td>
                      {employee.policy.locationRequired
                        ? employee.policy.acknowledgedAt
                          ? 'Acknowledged'
                          : 'Pending'
                        : 'Not required'}
                    </td>
                    <td>
                      <button className="btn btn-info text-white"
                        type="button"
                        style={attendanceLayoutStyle(button)}
                        disabled={busy}
                        onClick={() => selectEmployee(employee)}
                      >
                        Configure
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {data.employees.length === 0 && (
              <p>No matching active employees.</p>
            )}
          </div>

          <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
            <button className="btn btn-info text-white"
              type="button"
              style={attendanceLayoutStyle(button)}
              disabled={busy || data.page <= 1}
              onClick={() => void refresh(data.page - 1, search, data.scope)}
            >
              Previous
            </button>

            <span style={{ alignSelf: 'center' }}>Page {data.page}</span>

            <button className="btn btn-info text-white"
              type="button"
              style={attendanceLayoutStyle(button)}
              disabled={busy || !data.hasMore}
              onClick={() => void refresh(data.page + 1, search, data.scope)}
            >
              Next
            </button>
          </div>

          {selected && (
            <div style={{
              padding: 18,
              marginTop: 20,
              border: '1px solid #d0d5dd',
              borderRadius: 10,
            }}>
              <h4 className="fw-bold text-dark" style={attendanceLayoutStyle({ marginTop: 0 })}>{selected.name}</h4>

              <label>
                <input className="form-check-input"
                  type="checkbox"
                  checked={required}
                  disabled={busy}
                  onChange={event => setRequired(event.target.checked)}
                />
                {' '}Require location at attendance punches
              </label>

              <h4 className="fw-bold text-dark">Assigned sites</h4>

              {data.sites.filter(site =>
                site.active || assigned.includes(site.id)
              ).map(site => (
                <label key={site.id} style={{
                  display: 'block',
                  padding: '7px 0',
                }}>
                  <input className="form-check-input"
                    type="checkbox"
                    checked={assigned.includes(site.id)}
                    disabled={busy}
                    onChange={event => setAssigned(previous =>
                      event.target.checked
                        ? [...previous, site.id]
                        : previous.filter(id => id !== site.id)
                    )}
                  />
                  {' '}{site.name}
                  {!site.active && ' (inactive — remove assignment)'}
                </label>
              ))}

              <p style={{ color: '#667085', fontSize: 13 }}>
                Saving a changed policy requires the employee to
                acknowledge the location notice again.
              </p>

              <button className="btn btn-info text-white"
                type="button"
                style={attendanceLayoutStyle(primary)}
                disabled={busy || (required && assigned.length === 0)}
                onClick={() => void mutate(
                  `/employees/${selected.id}/location-policy`,
                  'PUT',
                  {
                    locationRequired: required,
                    siteIds: assigned,
                  },
                  selected.policy.revision || 'none'
                )}
              >
                Save employee policy
              </button>

              <button className="btn btn-outline-secondary"
                type="button"
                style={attendanceLayoutStyle({ ...button, marginLeft: 10 })}
                disabled={busy}
                onClick={() => setSelected(null)}
              >
                Cancel
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
export function TimeLocationManagementPanel() {
  const access = useTimeAttendanceAccess();



  if (access.status !== 'enabled') return null;

  if (!access.locationEnabled) return null;

  return (
    <TimeLocationManagementPanelContent key={access.version} />
  );
}
