import type { WorkingMode } from './timePunchWorkMode';
import {
  punchScope,
  enqueuePunch,
  listPunches,
  markPunchAttempt,
  buildPunchPayload,
  classifyPunchResponse,
  settlePunch,
} from './timePunchQueue';

import type {
  PunchType,
  PunchSource,
} from './timePunchQueue';

export interface PunchSession {
  readonly baseUrl: string;
  readonly token: string;
  readonly ownerId: string;
  readonly actorId: string;
  readonly employeeId: string;
  readonly scope: string;
  readonly queueScope: string;
}

export interface SyncResult {
  status:
    | 'drained'
    | 'busy'
    | 'paused'
    | 'retry'
    | 'needs_review';

  acknowledged: number;
}

const queueStore = {
  listPunches,
  markPunchAttempt,
  settlePunch,
};

type QueueStore = typeof queueStore;
type TokenReader = () => string | null;

const running = new Set<string>();

function validateBaseUrl(
  value: string,
  trustedHttpsApi?: string
): string {
  const url = new URL(value);

  // Foundation testing is restricted to a local API.
  if (
    !(
      (
        url.protocol === 'http:' &&
        ['localhost', '127.0.0.1'].includes(url.hostname) &&
        Boolean(url.port)
      ) ||
      (
        url.protocol === 'https:' &&
        trustedHttpsApi !== undefined &&
        url.href === new URL(trustedHttpsApi).href
      )
    ) ||
    url.pathname.replace(/\/$/, '') !== '/api/v1' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error('Invalid attendance API URL');
  }

  return url.origin + '/api/v1';
}

async function requestJson(
  fetcher: typeof fetch,
  url: string,
  options: RequestInit
) {
  const controller = new AbortController();

  const timeout = setTimeout(
    () => controller.abort(),
    15000
  );

  try {
    const response = await fetcher(url, {
      ...options,
      signal: controller.signal,
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
    });

    const body = await response.json().catch(() => null);

    return {
      status: response.status,
      ok: response.ok,
      body,
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function deriveQueueScope(
  baseUrl: string,
  ownerId: string,
  actorId: string,
  employeeId: string
): Promise<string> {
  // Bind persisted records to the API environment, tenant,
  // user and employee assignment without storing the JWT.

  const input = JSON.stringify([
    baseUrl,
    ownerId,
    actorId,
    employeeId,
  ]);

  const bytes = new TextEncoder().encode(input);

  const hash = new Uint8Array(
    await globalThis.crypto.subtle.digest('SHA-256', bytes)
  );

  const hex = Array.from(hash)
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');

  return punchScope(
    hex.slice(0, 24),
    hex.slice(24, 48)
  );
}

export async function verifyPunchSession(
  apiUrl: string,
  token: string,
  fetcher: typeof fetch = fetch,
  trustedHttpsApi?: string
): Promise<PunchSession> {
  if (!token || !token.trim()) {
    throw new Error('Authentication required');
  }

  const baseUrl = validateBaseUrl(apiUrl, trustedHttpsApi);

  const result = await requestJson(
    fetcher,
    `${baseUrl}/time/me/today`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    }
  );

  const data = result.body?.data;

  if (
    !result.ok ||
    result.body?.success !== true ||
    typeof data?.ownerId !== 'string' ||
    typeof data?.actorId !== 'string' ||
    typeof data?.employeeId !== 'string' ||
    !/^[0-9a-f]{24}$/i.test(data.employeeId)
  ) {
    throw new Error('Unable to verify attendance account');
  }

  const ownerId = data.ownerId.toLowerCase();
  const actorId = data.actorId.toLowerCase();
  const employeeId = data.employeeId.toLowerCase();

  const scope = punchScope(ownerId, actorId);

  const queueScope = await deriveQueueScope(
    baseUrl,
    ownerId,
    actorId,
    employeeId
  );

  return Object.freeze({
    baseUrl,
    token,
    ownerId,
    actorId,
    employeeId,
    scope,
    queueScope,
  });
}

export async function captureVerifiedPunch(
  session: PunchSession,
  getCurrentToken: TokenReader,
  type: PunchType,
  source: PunchSource,
  capturedOffline: boolean, workMode?: WorkingMode
) {
  if (getCurrentToken() !== session.token) {
    throw new Error('Attendance session changed');
  }

  // The punch is saved before any network transmission.
  return enqueuePunch(
    session.queueScope,
    type,
    source,
    capturedOffline, workMode
  );
}

export async function flushPunchQueue(
  session: PunchSession,
  getCurrentToken: TokenReader,
  fetcher: typeof fetch = fetch,
  store: QueueStore = queueStore
): Promise<SyncResult> {
  const current = () => getCurrentToken() === session.token;

  if (!current()) {
    return { status: 'paused', acknowledged: 0 };
  }

  if (running.has(session.queueScope)) {
    return { status: 'busy', acknowledged: 0 };
  }

  running.add(session.queueScope);

  async function run(): Promise<SyncResult> {
    let acknowledged = 0;

    const entries = await store.listPunches(
      session.queueScope
    );

    for (const entry of entries) {
      if (!current()) {
        return { status: 'paused', acknowledged };
      }

      if (entry.scope !== session.queueScope) {
        throw new Error('Queue scope mismatch');
      }

      // Do not silently skip unresolved earlier punches.
      if (entry.state === 'needs_review') {
        return { status: 'needs_review', acknowledged };
      }

      const attempted = await store.markPunchAttempt(
        session.queueScope,
        entry.clientPunchId
      );

      if (!attempted) {
        return { status: 'retry', acknowledged };
      }

      if (
        attempted.scope !== session.queueScope ||
        attempted.clientPunchId !== entry.clientPunchId
      ) {
        throw new Error('Punch identity mismatch');
      }

      if (!current()) {
        return { status: 'paused', acknowledged };
      }

      let outcome: ReturnType<typeof classifyPunchResponse>;

      try {
        const result = await requestJson(
          fetcher,
          `${session.baseUrl}/time/punches`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${session.token}`,
              'Content-Type': 'application/json',
              'X-Time-Attendance-Scope': session.scope,
              'X-Time-Attendance-Employee': session.employeeId,
            },
            body: JSON.stringify(
              buildPunchPayload(attempted)
            ),
          }
        );

        outcome = classifyPunchResponse(
          result.status,
          result.body,
          attempted.clientPunchId
        );
      } catch {
        outcome = 'retry';
      }

      await store.settlePunch(
        session.queueScope,
        attempted.clientPunchId,
        outcome
      );

      if (outcome === 'acknowledged') {
        acknowledged++;
      } else {
        return {
          status: outcome,
          acknowledged,
        };
      }
    }

    return {
      status: current() ? 'drained' : 'paused',
      acknowledged,
    };
  }

  try {
    // Web Locks serialise synchronisation across tabs
    // when supported by the browser.
    if (
      typeof navigator !== 'undefined' &&
      navigator.locks
    ) {
      return await navigator.locks.request(
        `kagohc-time-${session.queueScope}`,
        { ifAvailable: true },
        async (lock): Promise<SyncResult> => {
          if (!lock) {
            return {
              status: 'busy',
              acknowledged: 0,
            };
          }

          return run();
        }
      );
    }

    return await run();
  } finally {
    running.delete(session.queueScope);
  }
}