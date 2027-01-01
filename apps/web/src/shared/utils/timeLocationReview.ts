export interface ReviewEvidence {
  location: {
    lat: number;
    lng: number;
    accuracyM: number;
  };
  address: string | null;
  addressStatus: 'pending' | 'resolved' | 'unavailable';
}

export interface LocationReviewRow {
  punchId: string;
  employeeId: string;
  employeeName: string;
  effectiveTime: string;
  type: string;
  geofence: string;
  locationStatus: string;
  siteName: string | null;
  workMode: string | null;
  workModeStatus: string;
  exceptionCodes: string[];
  evidence: ReviewEvidence | null;
}

export interface LocationReviewResult {
  ownerId: string;
  actorId: string;
  date: string;
  page: number;
  pageSize: number;
  hasMore: boolean;
  rows: LocationReviewRow[];
}

export interface ReviewEmployee {
  id: string;
  name: string;
}

function isId(value: unknown): value is string {
  return typeof value === 'string' &&
    /^[a-f0-9]{24}$/i.test(value);
}

function validEvidence(value: any): boolean {

  if (value === null) return true;

  const location = value?.location;

  return Boolean(
    location &&
    typeof location.lat === 'number' &&
    Number.isFinite(location.lat) &&
    location.lat >= -90 &&
    location.lat <= 90 &&

    typeof location.lng === 'number' &&
    Number.isFinite(location.lng) &&
    location.lng >= -180 &&
    location.lng <= 180 &&

    typeof location.accuracyM === 'number' &&
    Number.isFinite(location.accuracyM) &&
    location.accuracyM >= 0 &&

    ['pending','resolved','unavailable'].includes(
      value.addressStatus
    ) &&

    (
      value.address === null ||
      (
        typeof value.address === 'string' &&
        value.address.length <= 500
      )
    )
  );
}

export function parseLocationReview(
  response: unknown,
  expectedScope: string,
  date: string,
  page: number
): LocationReviewResult {

  const envelope = response as any;

  const data = envelope?.data;

  if (
    envelope?.success !== true ||
    !data ||
    !isId(data.ownerId) ||
    !isId(data.actorId) ||
    data.ownerId + ':' + data.actorId !== expectedScope ||
    data.date !== date ||
    data.page !== page ||
    data.pageSize !== 50 ||
    typeof data.hasMore !== 'boolean' ||
    !Array.isArray(data.rows) ||
    data.rows.length > 50
  ) {
    throw new Error('Location review response could not be verified');
  }

  for (const row of data.rows) {

    if (
      !row ||
      !isId(row.punchId) ||
      !isId(row.employeeId) ||
      typeof row.employeeName !== 'string' ||
      typeof row.effectiveTime !== 'string' ||
      !Number.isFinite(new Date(row.effectiveTime).getTime()) ||
      !['in','out','break_start','break_end'].includes(row.type) ||
      typeof row.geofence !== 'string' ||
      !Array.isArray(row.exceptionCodes) ||
      row.exceptionCodes.some(
        (code: unknown) => typeof code !== 'string'
      ) ||
      !validEvidence(row.evidence)
    ) {
      throw new Error('Invalid attendance location record');
    }
  }

  return data as LocationReviewResult;
}

export function locationStatusLabel(
  row: LocationReviewRow
): string {

  if (!row.evidence) return 'No location evidence';

  switch (row.geofence) {
    case 'inside': return 'Inside geofence';
    case 'outside': return 'Outside geofence';
    case 'uncertain': return 'Uncertain location';
    case 'not_required': return 'Not required';
    default: return 'Requires review';
  }
}

export function locationMarkerColour(
  row: LocationReviewRow
): string {

  if (!row.evidence) return '#64748b';

  if (row.workModeStatus === 'unapproved') {
    return '#dc2626';
  }

  switch (row.geofence) {
    case 'inside': return '#15803d';
    case 'outside': return '#dc2626';
    case 'uncertain': return '#d97706';
    default: return '#64748b';
  }
}

export function reviewEmployees(
  input: unknown,
  rows: readonly LocationReviewRow[] = []
): ReviewEmployee[] {

  const employees = new Map<string,ReviewEmployee>();

  if (Array.isArray(input)) {

    for (const item of input) {

      const id = item?.id ??
        item?._id ??
        item?.employeeId;

      if (!isId(id)) continue;

      const name = item?.name ??
        [item?.firstName,item?.lastName]
          .filter(Boolean).join(' ');

      employees.set(id,{
        id,
        name:typeof name === 'string' && name
          ? name
          : id
      });
    }
  }

  for (const row of rows) {

    if (!employees.has(row.employeeId)) {

      employees.set(row.employeeId,{
        id:row.employeeId,
        name:row.employeeName
      });
    }
  }

  return [...employees.values()].sort(
    (a,b) => a.name.localeCompare(b.name)
  );
}

export function todaySast(): string {

  return new Date(
    Date.now() + 7200000
  ).toISOString().slice(0,10);
}
