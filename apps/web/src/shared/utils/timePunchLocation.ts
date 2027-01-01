
import {
  parseAllowedWorkingModes,
  type WorkingMode
} from './timePunchWorkMode';

import type { PunchSession } from './timePunchSync';

export interface LocationPolicy {
  allowedWorkModes: WorkingMode[];
  locationRequired: boolean;
  acknowledged: boolean;
  captureAllowed: boolean;
  revision: string | null;
  notice: string;
  noticeVersion: string;
}

export interface LocationFix {
  lat: number;
  lng: number;
  accuracyM: number;
}

export interface TransientLocation {
  clientPunchId: string;
  queueScope: string;
  revision: string;
  expiresAt: number;
  location: LocationFix;
}

type TokenReader = () => string | null;

async function requestPolicy(
  session: PunchSession,
  getToken: TokenReader,
  endpoint: string,
  body?: unknown
): Promise<LocationPolicy> {
  if (getToken() !== session.token) {
    throw new Error('Attendance account changed');
  }

  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    15000
  );

  try {
    const response = await fetch(
      `${session.baseUrl}/time/me/${endpoint}`,
      {
        method: body ? 'POST' : 'GET',
        headers: {
          Authorization: `Bearer ${session.token}`,
          'Content-Type': 'application/json',
          'X-Time-Attendance-Scope': session.scope,
          'X-Time-Attendance-Employee': session.employeeId,
        },
        ...(body
          ? { body: JSON.stringify(body) }
          : {}),
        signal: controller.signal,
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
      }
    );

    const result = await response.json();
    const data = result?.data;

    if (
      !response.ok ||
      result?.success !== true ||
      getToken() !== session.token ||
      data?.ownerId !== session.ownerId ||
      data?.actorId !== session.actorId ||
      data?.employeeId !== session.employeeId ||
      typeof data.locationRequired !== 'boolean' ||
      typeof data.acknowledged !== 'boolean' ||
      typeof data.captureAllowed !== 'boolean' ||
      typeof data.notice !== 'string' ||
      typeof data.noticeVersion !== 'string' ||
      (
        data.revision !== null &&
        typeof data.revision !== 'string'
      )
    ) {
      throw new Error('Location policy could not be verified');
    }

    return {
      locationRequired: data.locationRequired,
      allowedWorkModes: parseAllowedWorkingModes(
        data.allowedWorkModes
      ),
      acknowledged: data.acknowledged,
      captureAllowed:
        data.captureAllowed &&
        data.locationRequired &&
        data.acknowledged &&
        Boolean(data.revision),
      revision: data.revision,
      notice: data.notice,
      noticeVersion: data.noticeVersion,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function readLocationPolicy(
  session: PunchSession,
  getToken: TokenReader
) {
  return requestPolicy(
    session,
    getToken,
    'location-policy'
  );
}

export async function acknowledgeLocationPolicy(
  session: PunchSession,
  policy: LocationPolicy,
  getToken: TokenReader
) {
  await requestPolicy(
    session,
    getToken,
    'location-acknowledgement',
    {
      acknowledged: true,
      revision: policy.revision,
      version: policy.noticeVersion,
    }
  );
  return readLocationPolicy(session, getToken);
}

export async function requestPunchLocation(
  policy: LocationPolicy,
  online: boolean,
  geolocation?: Geolocation
): Promise<LocationFix | undefined> {
  if (
    !online ||
    !policy.locationRequired ||
    !policy.acknowledged ||
    !policy.captureAllowed ||
    !policy.revision ||
    !geolocation
  ) return undefined;

  return new Promise(resolve => {
    let finished = false;

    const complete = (fix?: LocationFix) => {
      if (finished) return;

      finished = true;
      clearTimeout(timeout);
      resolve(fix);
    };

    const timeout = setTimeout(
      () => complete(),
      11000
    );

    try {
      geolocation.getCurrentPosition(
        position => {
          const {
            latitude,
            longitude,
            accuracy,
          } = position.coords;

          if (
            !Number.isFinite(latitude) ||
            !Number.isFinite(longitude) ||
            !Number.isFinite(accuracy) ||
            latitude < -90 ||
            latitude > 90 ||
            longitude < -180 ||
            longitude > 180 ||
            accuracy < 0 ||
            !Number.isFinite(position.timestamp) ||
            Math.abs(Date.now() - position.timestamp) > 30000
          ) {
            complete();
            return;
          }

          complete({
            lat: latitude,
            lng: longitude,
            accuracyM: accuracy,
          });
        },
        () => complete(),
        {
          enableHighAccuracy: true,
          maximumAge: 30000,
          timeout: 10000,
        }
      );
    } catch {
      complete();
    }
  });
}

export function locationAwareFetcher(
  session: PunchSession,
  transient: TransientLocation,
  isCurrent: () => boolean,
  fetcher: typeof fetch = fetch
): typeof fetch {
  let used = false;

  return async (input, init) => {
    if (
      !isCurrent() ||
      used ||
      Date.now() > transient.expiresAt ||
      transient.queueScope !== session.queueScope ||
      typeof input !== 'string' ||
      input !== `${session.baseUrl}/time/punches` ||
      init?.method !== 'POST' ||
      typeof init.body !== 'string'
    ) {
      return fetcher(input, init);
    }

    const headers = new Headers(init.headers);

    if (
      headers.get('Authorization') !== `Bearer ${session.token}` ||
      headers.get('X-Time-Attendance-Scope') !== session.scope ||
      headers.get('X-Time-Attendance-Employee') !== session.employeeId
    ) {
      return fetcher(input, init);
    }

    const payload = JSON.parse(init.body);

    if (
      payload.clientPunchId !== transient.clientPunchId ||
      payload.offline !== false
    ) {
      return fetcher(input, init);
    }

    used = true;

    headers.set(
      'X-Time-Location-Policy-Revision',
      transient.revision
    );

    return fetcher(input, {
      ...init,
      headers,
      body: JSON.stringify({
        ...payload,
        locationStatus: 'available',
        location: transient.location,
      }),
    });
  };
}