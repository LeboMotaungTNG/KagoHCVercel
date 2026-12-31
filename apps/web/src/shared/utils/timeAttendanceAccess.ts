
import { useSyncExternalStore } from 'react';
import { verifyPunchSession } from './timePunchSync';

export const localAttendanceConfigured =
  import.meta.env.DEV === true &&
  import.meta.env.VITE_ENABLE_TIME_PUNCH_PILOT === 'true' &&
  typeof window !== 'undefined' &&
  ['localhost', '127.0.0.1'].includes(
    window.location.hostname
  );

export const productionAttendanceConfigured =
  import.meta.env.PROD === true &&
  import.meta.env.VITE_ENABLE_TIME_ATTENDANCE_PRODUCTION === 'true' &&
  typeof window !== 'undefined' &&
  window.location.protocol === 'https:';

export const attendanceConfigured =
  localAttendanceConfigured ||
  productionAttendanceConfigured;

export function attendanceApiBase(): string {
  const url = new URL(import.meta.env.VITE_API_URL);

  const local =
    localAttendanceConfigured &&
    url.protocol === 'http:' &&
    ['localhost', '127.0.0.1'].includes(url.hostname) &&
    Boolean(url.port);

  const production =
    productionAttendanceConfigured &&
    url.protocol === 'https:';

  if (
    (!local && !production) ||
    url.pathname.replace(/\/$/, '') !== '/api/v1' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('Invalid attendance API configuration');
  }

  return url.origin + '/api/v1';
}

export function isAllowedAttendanceApi(url: URL) {
  try {
    return (
      url.origin + url.pathname.replace(/\/$/, '') ===
        attendanceApiBase() &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    );
  } catch {
    return false;
  }
}

export function verifyConfiguredPunchSession(
  apiUrl: string,
  token: string
) {
  const configuredUrl = attendanceApiBase();

  if (!isAllowedAttendanceApi(new URL(apiUrl))) {
    throw new Error('Attendance API does not match configuration');
  }

  return verifyPunchSession(
    configuredUrl,
    token,
    fetch,
    productionAttendanceConfigured
      ? configuredUrl
      : undefined
  );
}

export interface AttendanceAccess {
  status: 'checking' | 'enabled' | 'disabled' | 'unavailable';
  locationEnabled: boolean;
  payrollPreviewEnabled: boolean;
  version: number;
}

const disabled: AttendanceAccess = {
  status: 'disabled',
  locationEnabled: false,
  payrollPreviewEnabled: false,
  version: 0
};

const checking: AttendanceAccess = {
  ...disabled,
  status: 'checking'
};

let state = attendanceConfigured ? checking : disabled;
let activeToken: string | null = null;
let version = 0;
let lastChecked = 0;
let running = false;

const listeners = new Set<() => void>();

function readToken() {
  try {
    return localStorage.getItem('token');
  } catch {
    return null;
  }
}

function publish(value: AttendanceAccess) {
  state = value;
  listeners.forEach(listener => listener());
}

async function refresh(force = false) {
  if (!attendanceConfigured) return;

  const token = readToken();

  if (token !== activeToken) {
    activeToken = token;
    version++;
    lastChecked = 0;
    running = false;

    publish({
      ...checking,
      version
    });
  }

  const currentVersion = version;

  if (localAttendanceConfigured) {
    if (state.status !== 'enabled') {
      publish({
        status: 'enabled',
        version,
        locationEnabled:
          import.meta.env.VITE_ENABLE_TIME_LOCATION_PILOT === 'true',
        payrollPreviewEnabled:
          import.meta.env.VITE_ENABLE_TIME_PAYROLL_IMPORT === 'true'
      });
    }

    return;
  }

  if (!token) {
    if (state.status !== 'unavailable') {
      publish({
        ...disabled,
        status: 'unavailable',
        version
      });
    }

    return;
  }

  if (running) return;

  if (!force && Date.now() - lastChecked < 30000) {
    return;
  }

  if (!navigator.onLine) {
    // Preserve only a previously verified current session.
    if (state.status !== 'enabled' &&
        state.status !== 'unavailable') {
      publish({
        ...disabled,
        status: 'unavailable',
        version
      });
    }

    return;
  }

  running = true;

  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    15000
  );

  try {
    const response = await fetch(
      attendanceApiBase() + '/time/capabilities',
      {
        headers: {
          Authorization: 'Bearer ' + token
        },
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        signal: controller.signal
      }
    );

    const body = await response.json().catch(() => null);

    if (
      currentVersion !== version ||
      readToken() !== token
    ) {
      return;
    }

    if (response.status === 404) {
      publish({
        ...disabled,
        version
      });

      return;
    }

    if (
      !response.ok ||
      body?.success !== true ||
      body?.data?.enabled !== true ||
      !/^[a-f0-9]{24}$/i.test(body.data.ownerId || '') ||
      !/^[a-f0-9]{24}$/i.test(body.data.actorId || '')
    ) {
      publish({
        ...disabled,
        status: 'unavailable',
        version
      });

      return;
    }

    publish({
      status: 'enabled',
      locationEnabled: body.data.locationEnabled === true,
      payrollPreviewEnabled: false,
      version
    });

  } catch {
    if (
      currentVersion === version &&
      readToken() === token &&
      state.status !== 'enabled'
    ) {
      publish({
        ...disabled,
        status: 'unavailable',
        version
      });
    }

  } finally {
    clearTimeout(timeout);

    if (currentVersion === version) {
      running = false;
      lastChecked = Date.now();
    }
  }
}

let timer: number | undefined;

function onRefresh() {
  void refresh(true);
}

function subscribe(listener: () => void) {
  listeners.add(listener);

  if (listeners.size === 1 && attendanceConfigured) {
    window.addEventListener('storage', onRefresh);
    window.addEventListener('focus', onRefresh);
    window.addEventListener('online', onRefresh);

    timer = window.setInterval(
      () => void refresh(),
      1000
    );
  }

  void refresh();

  return () => {
    listeners.delete(listener);

    if (listeners.size === 0) {
      window.removeEventListener('storage', onRefresh);
      window.removeEventListener('focus', onRefresh);
      window.removeEventListener('online', onRefresh);

      if (timer !== undefined) {
        window.clearInterval(timer);
        timer = undefined;
      }
    }
  };
}

function getSnapshot() {
  if (!attendanceConfigured) return disabled;

  return activeToken === readToken()
    ? state
    : checking;
}

export function useTimeAttendanceAccess() {
  return useSyncExternalStore(
    subscribe,
    getSnapshot,
    () => disabled
  );
}
