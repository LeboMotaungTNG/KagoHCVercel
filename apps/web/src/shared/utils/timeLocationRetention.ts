export interface LocationRetentionSettings {
  ownerId: string;
  actorId: string;
  retentionMonths: number;
  revision: string | null;
  configured: boolean;
  processingAvailable: boolean;
}

function record(
  value: unknown
): Record<string, unknown> | null {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value)
  ) ? value as Record<string, unknown> : null;
}

export function validRetentionScope(
  scope: string
): boolean {
  return /^[a-f0-9]{24}:[a-f0-9]{24}$/i.test(scope);
}

export function parseRetentionMonthsInput(
  value: string
): number | null {

  if (!/^[1-9][0-9]*$/.test(value.trim())) {
    return null;
  }

  const months = Number(value);

  return (
    Number.isSafeInteger(months) &&
    months > 0
  ) ? months : null;
}

export function parseLocationRetentionSettings(
  payload: unknown,
  expectedScope: string
): LocationRetentionSettings {

  if (!validRetentionScope(expectedScope)) {
    throw new Error('Invalid management scope');
  }

  const root = record(payload);

  if (!root) {
    throw new Error('Invalid retention response');
  }

  const data = 'success' in root
    ? root.success === true
      ? record(root.data)
      : null
    : root;

  if (!data) {
    throw new Error('Retention settings unavailable');
  }

  const [ownerId, actorId] =
    expectedScope.split(':');

  if (
    data.ownerId !== ownerId ||
    data.actorId !== actorId ||
    typeof data.retentionMonths !== 'number' ||
    !Number.isSafeInteger(data.retentionMonths) ||
    data.retentionMonths < 1 ||
    typeof data.configured !== 'boolean' ||
    typeof data.processingAvailable !== 'boolean'
  ) {
    throw new Error('Invalid retention settings');
  }

  const revision = data.revision;

  if (
    data.configured
      ? typeof revision !== 'string' ||
        !/^[a-f0-9-]{36}$/i.test(revision)
      : revision !== null
  ) {
    throw new Error('Invalid retention revision');
  }

  return {
    ownerId,
    actorId,
    retentionMonths: data.retentionMonths,
    revision: revision as string | null,
    configured: data.configured,
    processingAvailable:
      data.processingAvailable
  };
}
