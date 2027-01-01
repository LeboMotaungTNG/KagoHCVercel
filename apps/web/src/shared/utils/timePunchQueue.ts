
import {
  workingModeFields,
  type WorkingMode
} from './timePunchWorkMode';

export type PunchType =
  'in' | 'out' | 'break_start' | 'break_end';

export type PunchSource = 'web' | 'android';

export type QueueOutcome =
  'acknowledged' | 'retry' | 'paused' | 'needs_review';

export interface QueuedPunch {
  workMode?: WorkingMode;

  localId?: number;
  scope: string;
  clientPunchId: string;
  type: PunchType;
  deviceTime: string;
  source: PunchSource;
  capturedOffline: boolean;
  attempts: number;
  state: 'pending' | 'needs_review';
  lastOutcome?: QueueOutcome;
}

const DATABASE = 'kagohc-time-attendance';
const STORE = 'pendingPunches';

export function punchScope(
  ownerId: string,
  actorId: string
): string {
  const id = /^[a-f0-9]{24}$/i;

  if (!id.test(ownerId) || !id.test(actorId)) {
    throw new Error('Invalid authenticated attendance scope');
  }

  return `${ownerId}:${actorId}`.toLowerCase();
}

function validateScope(scope: string): void {
  if (!/^[a-f0-9]{24}:[a-f0-9]{24}$/.test(scope)) {
    throw new Error('Invalid attendance queue scope');
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);

    request.onupgradeneeded = () => {
      const db = request.result;

      const store = db.createObjectStore(STORE, {
        keyPath: 'localId',
        autoIncrement: true,
      });

      store.createIndex('scope', 'scope', {
        unique: false,
      });

      store.createIndex(
        'scopePunch',
        ['scope', 'clientPunchId'],
        { unique: true }
      );
    };

    request.onsuccess = () => {
      const db = request.result;

      db.onversionchange = () => db.close();

      resolve(db);
    };

    request.onerror = () =>
      reject(request.error || new Error('Unable to open attendance queue'));

    request.onblocked = () =>
      reject(new Error('Attendance queue database is blocked'));
  });
}

async function transact<T>(
  mode: IDBTransactionMode,
  operation: (
    store: IDBObjectStore,
    setResult: (value: T) => void
  ) => void
): Promise<T> {
  const db = await openDatabase();

  return new Promise<T>((resolve, reject) => {
    let result: T;

    const tx = db.transaction(STORE, mode);

    tx.oncomplete = () => {
      db.close();
      resolve(result);
    };

    tx.onabort = () => {
      db.close();
      reject(tx.error || new Error('Attendance queue transaction aborted'));
    };

    try {
      operation(tx.objectStore(STORE), value => {
        result = value;
      });
    } catch (error) {
      tx.abort();
      db.close();
      reject(error);
    }
  });
}

/**
 * Persist the event before attempting any network request.
 * Tokens and GPS coordinates are not stored in this foundation.
 */
export async function enqueuePunch(
  scope: string,
  type: PunchType,
  source: PunchSource,
  capturedOffline: boolean, workMode?: WorkingMode
): Promise<QueuedPunch> {
  validateScope(scope);

  if (!['in', 'out', 'break_start', 'break_end'].includes(type)) {
    throw new Error('Invalid punch type');
  }

  if (!['web', 'android'].includes(source)) {
    throw new Error('Invalid punch source');
  }

  const entry: QueuedPunch = {
    ...workingModeFields(type, workMode),
    scope,
    clientPunchId: crypto.randomUUID(),
    type,
    source,
    deviceTime: new Date().toISOString(),
    capturedOffline,
    attempts: 0,
    state: 'pending',
  };

  return transact<QueuedPunch>('readwrite', (store, done) => {
    const request = store.add(entry);

    request.onsuccess = () => done({
      ...entry,
      localId: Number(request.result),
    });
  });
}

export async function listPunches(
  scope: string
): Promise<QueuedPunch[]> {
  validateScope(scope);

  return transact<QueuedPunch[]>('readonly', (store, done) => {
    const request = store.index('scope').getAll(scope);

    request.onsuccess = () => {
      const rows = request.result as QueuedPunch[];

      done(rows.sort(
        (a, b) => (a.localId || 0) - (b.localId || 0)
      ));
    };
  });
}

/**
 * Record a transmission attempt atomically.
 * Returns undefined for an unknown or review-only punch.
 */
export async function markPunchAttempt(
  scope: string,
  clientPunchId: string
): Promise<QueuedPunch | undefined> {
  validateScope(scope);

  return transact<QueuedPunch | undefined>(
    'readwrite',
    (store, done) => {
      const request = store.index('scopePunch').get([
        scope,
        clientPunchId,
      ]);

      request.onsuccess = () => {
        const entry = request.result as QueuedPunch | undefined;

        if (!entry || entry.state !== 'pending') {
          done(undefined);
          return;
        }

        entry.attempts++;

        store.put(entry);
        done(entry);
      };
    }
  );
}

/**
 * Build a retry using the original UUID and capture timestamp.
 * A delayed transmission is marked offline for server review.
 */
export function buildPunchPayload(
  entry: QueuedPunch,
  now: number = Date.now()
) {
  return {
    ...workingModeFields(entry.type, entry.workMode),
    clientPunchId: entry.clientPunchId,
    type: entry.type,
    source: entry.source,
    deviceTime: entry.deviceTime,
    offline:
      entry.capturedOffline ||
      entry.attempts > 1 ||
      now - Date.parse(entry.deviceTime) > 300000,
    locationStatus: 'not_required' as const,
  };
}

/**
 * Only acknowledge a successful response referring
 * to the exact submitted clientPunchId.
 */
export function classifyPunchResponse(
  status: number,
  body: unknown,
  clientPunchId: string
): QueueOutcome {
  if (status === 200 || status === 201) {
    const response = body as {
      success?: boolean;
      data?: {
        id?: string;
        clientPunchId?: string;
      };
    } | null;

    return response?.success === true &&
      typeof response.data?.id === 'string' &&
      response.data.id.length > 0 &&
      response.data.clientPunchId === clientPunchId
      ? 'acknowledged'
      : 'retry';
  }

  if ([401, 403, 404].includes(status)) {
    return 'paused';
  }

  if ([400, 409, 422].includes(status)) {
    return 'needs_review';
  }

  return 'retry';
}

/**
 * Retain failed and review-required punches.
 * Delete only after the caller verifies server acknowledgement.
 */
export async function settlePunch(
  scope: string,
  clientPunchId: string,
  outcome: QueueOutcome
): Promise<void> {
  validateScope(scope);

  return transact<void>('readwrite', (store, done) => {
    const request = store.index('scopePunch').get([
      scope,
      clientPunchId,
    ]);

    request.onsuccess = () => {
      const entry = request.result as QueuedPunch | undefined;

      if (!entry || entry.localId === undefined) {
        done(undefined);
        return;
      }

      if (outcome === 'acknowledged') {
        store.delete(entry.localId);
      } else {
        entry.lastOutcome = outcome;

        if (outcome === 'needs_review') {
          entry.state = 'needs_review';
        }

        store.put(entry);
      }

      done(undefined);
    };
  });
}