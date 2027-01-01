import type { WorkingMode } from './timePunchWorkMode';
import { verifyConfiguredPunchSession } from './timeAttendanceAccess';
import {
  attendanceConfigured,
  localAttendanceConfigured,
  productionAttendanceConfigured
} from './timeAttendanceAccess';

import {
  readLocationPolicy,
  acknowledgeLocationPolicy,
  requestPunchLocation,
  locationAwareFetcher,
} from './timePunchLocation';

import type {
  LocationPolicy,
  TransientLocation,
} from './timePunchLocation';

import {
  useEffect,
  useSyncExternalStore,
} from 'react';

import { captureVerifiedPunch, flushPunchQueue } from './timePunchSync';

import type {
  PunchSession,
} from './timePunchSync';

import {
  listPunches,
} from './timePunchQueue';

import type {
  QueuedPunch,
  PunchType,
} from './timePunchQueue';

import {
  projectPunchState,
  canCapturePunch,
} from './timePunchView';

import type {
  ConfirmedPunchState,
} from './timePunchView';

// Production builds cannot enable this development pilot.

export const timePunchPilotEnabled = attendanceConfigured;

const timeLocationPilotEnabled =
  productionAttendanceConfigured ||
  (
    localAttendanceConfigured &&
    import.meta.env.VITE_ENABLE_TIME_LOCATION_PILOT === 'true'
  );

interface PunchSnapshot {
  locationPolicy: LocationPolicy | null;
  locationMessage: string;
  confirmed: ConfirmedPunchState | null;
  pending: QueuedPunch[];
  busy: boolean;
  online: boolean;
  message: string;
}

const initial: PunchSnapshot = {
  locationPolicy: null,
  locationMessage: '',
  confirmed: null,
  pending: [],
  busy: false,
  online: true,
  message: 'Waiting for account verification.',
};

let snapshot: PunchSnapshot = initial;
let session: PunchSession | null = null;
let activeToken: string | null = null;
let working = false;

const listeners = new Set<() => void>();

function publish(patch: Partial<PunchSnapshot>) {
  snapshot = {
    ...snapshot,
    ...patch,
  };

  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const getSnapshot = () => snapshot;
const getServerSnapshot = () => initial;

function readToken(): string | null {
  try {
    return window.localStorage.getItem('token');
  } catch {
    return null;
  }
}

function alignAccount(): string | null {
  const token = readToken();

  if (token !== activeToken) {
    activeToken = token;
    session = null;

    publish({
      locationPolicy: null,
      locationMessage: '',
      confirmed: null,
      pending: [],
      message: 'Verifying current attendance account.',
    });
  }

  return token;
}

function sameAccount(token: string) {
  return readToken() === token &&
    activeToken === token;
}

function currentSession(
  token: string,
  verified: PunchSession
) {
  return sameAccount(token) && session === verified;
}

async function loadConfirmedState(
  verified: PunchSession
): Promise<ConfirmedPunchState> {
  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    15000
  );

  try {
    const response = await fetch(
      verified.baseUrl + '/time/me/today',
      {
        headers: {
          Authorization: 'Bearer ' + verified.token,
        },
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        signal: controller.signal,
      }
    );

    const body = await response.json();
    const data = body?.data;

    if (
      !response.ok ||
      body?.success !== true ||
      data?.actorId !== verified.actorId ||
      data?.ownerId !== verified.ownerId ||
      data?.employeeId !== verified.employeeId ||
      typeof data.clockedIn !== 'boolean' ||
      typeof data.onBreak !== 'boolean'
    ) {
      throw new Error(
        'Attendance account or state could not be verified.'
      );
    }

    return {
      actorId: data.actorId,
      ownerId: data.ownerId,
      employeeId: data.employeeId,
      clockedIn: data.clockedIn,
      onBreak: data.onBreak,
      openSince: data.openSince ?? null,
      lastEffectiveTime: data.lastEffectiveTime ?? null,
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function refreshLocationPolicy(
  token: string,
  verified: PunchSession
) {
  if (!timeLocationPilotEnabled) return;

  try {
    const locationPolicy = await readLocationPolicy(
      verified,
      readToken
    );

    if (currentSession(token, verified)) {
      publish({ locationPolicy, locationMessage: '' });
    }
  } catch {
    if (currentSession(token, verified)) {
      publish({
        locationPolicy: null,
        locationMessage: 'Location policy unavailable. Attendance remains available.',
      });
    }
  }
}

async function acknowledgeLocation(): Promise<void> {
  const token = alignAccount();
  const verified = session;
  const policy = snapshot.locationPolicy;

  if (
    !timeLocationPilotEnabled ||
    working ||
    !token ||
    !verified ||
    !policy ||
    !navigator.onLine
  ) return;

  working = true;
  publish({ busy: true });

  try {
    const updated = await acknowledgeLocationPolicy(
      verified,
      policy,
      readToken
    );

    if (currentSession(token, verified)) {
      publish({
        locationPolicy: updated,
        locationMessage: 'Location notice acknowledged.',
      });
    }
  } catch {
    if (currentSession(token, verified)) {
      publish({
        locationPolicy: null,
        locationMessage: 'Unable to acknowledge notice. Refresh attendance.',
      });
    }
  } finally {
    working = false;
    alignAccount();
    publish({ busy: false });
  }
}

async function synchronise(
  transient?: TransientLocation
): Promise<void> {
  if (!timePunchPilotEnabled) return;

  const token = alignAccount();

  publish({ online: navigator.onLine });

  if (!token) {
    publish({
      message: 'Sign in to access attendance.',
    });
    return;
  }

  if (!navigator.onLine || working) return;

  working = true;
  publish({ busy: true });

  try {
    if (!session) {
      const baseUrl = import.meta.env.VITE_API_URL;

      if (!baseUrl) {
        throw new Error(
          'An explicit local attendance API is required.'
        );
      }

      const verified = await verifyConfiguredPunchSession(
        baseUrl,
        token
      );

      if (!sameAccount(token)) return;

      session = verified;
    }

    const verified = session;

    if (!snapshot.confirmed) {
      const confirmed = await loadConfirmedState(
        verified
      );

      if (!currentSession(token, verified)) return;

      publish({ confirmed });
    }

    const fetcher = transient
      ? locationAwareFetcher(
          verified,
          transient,
          () => currentSession(token, verified)
        )
      : fetch;

    const result = await flushPunchQueue(
      verified,
      readToken,
      fetcher
    );

    if (!currentSession(token, verified)) return;

    const pending = await listPunches(
      verified.queueScope
    );

    if (!currentSession(token, verified)) return;

    publish({ pending });

    if (result.status === 'paused') {
      session = null;

      publish({
        confirmed: null,
        pending: [],
        message:
          'Attendance session paused. Saved punches are retained.',
      });

      return;
    }

    if (
      result.acknowledged > 0 ||
      result.status === 'drained'
    ) {
      publish({ confirmed: null });

      const confirmed = await loadConfirmedState(
        verified
      );

      if (!currentSession(token, verified)) return;

      publish({ confirmed });
    }

    await refreshLocationPolicy(token, verified);

    if (!currentSession(token, verified)) return;

    const messages = {
      drained: 'Attendance synchronised with the server.',
      busy: 'Synchronisation is running in another tab.',
      retry: 'Saved, waiting to sync.',
      needs_review: 'An earlier punch requires correction.',
    };

    publish({
      message: messages[result.status],
    });
  } catch (error) {
    if (sameAccount(token)) {
      publish({
        message:
          error instanceof Error
            ? error.message
            : 'Attendance synchronisation unavailable.',
      });
    }
  } finally {
    working = false;
    alignAccount();
    publish({ busy: false });
  }
}

async function capture(type: PunchType, workMode?: WorkingMode): Promise<void> {
  if (!timePunchPilotEnabled) return;

  const token = alignAccount();
  const verified = session;
  let transient: TransientLocation | undefined;

  if (
    working ||
    !token ||
    !verified ||
    !snapshot.confirmed
  ) {
    return;
  }

  working = true;
  publish({ busy: true });

  try {
    const pending = await listPunches(
      verified.queueScope
    );

    if (!currentSession(token, verified)) return;

    const projected = projectPunchState(
      snapshot.confirmed,
      pending
    );

    if (!canCapturePunch(projected, type)) {
      publish({
        pending,
        message: 'This punch is not valid in the current state.',
      });

      return;
    }

    const queued = await captureVerifiedPunch(
      verified,
      readToken,
      type,
      'web',
      !navigator.onLine, workMode
    );

    if (!currentSession(token, verified)) return;

    const updatedPending = await listPunches(
      verified.queueScope
    );

    if (!currentSession(token, verified)) return;

    publish({
      pending: updatedPending,
      message: 'Saved, waiting to sync.',
    });

    // Coordinates exist only in memory for this immediate submission.
    // Offline and retried punches never require stored coordinates.
    if (
      timeLocationPilotEnabled &&
      navigator.onLine &&
      pending.length === 0 &&
      currentSession(token, verified)
    ) {
      try {
        const policy = await readLocationPolicy(
          verified,
          readToken
        );

        if (!currentSession(token, verified)) return;

        publish({ locationPolicy: policy });

        if (
          policy.captureAllowed &&
          policy.revision &&
          currentSession(token, verified)
        ) {
          publish({
            locationMessage: 'Obtaining location for this punch.',
          });

          const location = await requestPunchLocation(
            policy,
            navigator.onLine,
            navigator.geolocation
          );

          if (!currentSession(token, verified)) return;

          if (
            location &&
            navigator.onLine &&
            Date.now() - new Date(queued.deviceTime).getTime() <= 30000
          ) {
            transient = {
              clientPunchId: queued.clientPunchId,
              revision: policy.revision,
              queueScope: verified.queueScope,
              location,
              expiresAt: Date.now() + 10000,
            };
          } else {
            publish({
              locationMessage: 'Location unavailable. Punch saved without GPS.',
            });
          }
        }
      } catch {
        publish({
          locationMessage: 'Location unavailable. Punch saved without GPS.',
        });
      }
    }

  } catch (error) {
    if (sameAccount(token)) {
      publish({
        message:
          error instanceof Error
            ? error.message
            : 'Unable to save attendance punch.',
      });
    }
  } finally {
    working = false;
    alignAccount();
    publish({ busy: false });
  }

  if (navigator.onLine) {
    await synchronise(transient);
  }
}

export function usePunch() {
  const state = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot
  );

  useEffect(() => {
    if (!timePunchPilotEnabled) return;

    const onOnline = () => {
      void synchronise();
    };

    const onOffline = () => {
      alignAccount();
      publish({ online: false });
    };

    const onVisibility = () => {
      if (!document.hidden) {
        void synchronise();
      }
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key === 'token' || event.key === null) {
        alignAccount();
        void synchronise();
      }
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('focus', onOnline);
    window.addEventListener('storage', onStorage);

    document.addEventListener(
      'visibilitychange',
      onVisibility
    );

    const interval = window.setInterval(
      onOnline,
      60000
    );

    void synchronise();

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('focus', onOnline);
      window.removeEventListener('storage', onStorage);

      document.removeEventListener(
        'visibilitychange',
        onVisibility
      );

      window.clearInterval(interval);
    };
  }, []);

  // Do not display another account's cached attendance.

  const visible = activeToken === readToken()
    ? state
    : initial;

  const projected = projectPunchState(
    visible.confirmed,
    visible.pending
  );

  return {
    ...visible,
    projected,
    capture,
    synchronise,
    acknowledgeLocation,
    canCapture: (type: PunchType) =>
      !visible.busy &&
      canCapturePunch(projected, type),
  };
}