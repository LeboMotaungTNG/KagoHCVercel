const MAP_NAME_FIELDS = new Set([
  'name',
  'name:en',
  'name_en',
  'name:latin',
  'name:local',
  'name:nonlatin'
]);

export function assessSiteDeviceAccuracy(
  accuracy: unknown,
  radiusM: number | null
) {
  const radius =
    typeof radiusM === 'number' &&
    Number.isFinite(radiusM) &&
    radiusM >= 50 &&
    radiusM <= 1000
      ? radiusM
      : 150;

  const maximumAccuracyM = Math.min(200, radius);

  return {
    accepted:
      typeof accuracy === 'number' &&
      Number.isFinite(accuracy) &&
      accuracy >= 0 &&
      accuracy <= maximumAccuracyM,

    maximumAccuracyM
  };
}

function englishNameExpression(fallback: string) {
  return [
    'coalesce',
    ['get', 'name:en'],
    ['get', 'name_en'],
    ['get', 'name:latin'],
    ['get', fallback],
    ['get', 'name']
  ];
}

export function preferEnglishMapLabel(
  value: unknown
): unknown {

  if (typeof value === 'string') {

    const token = value.match(/^\{([^{}]+)\}$/);

    if (token && MAP_NAME_FIELDS.has(token[1])) {
      return englishNameExpression(token[1]);
    }

    return value;
  }

  if (!Array.isArray(value)) {
    return value;
  }

  // Do not alter literal expression data.
  if (value[0] === 'literal') {
    return value;
  }

  if (
    value[0] === 'get' &&
    value.length === 2 &&
    typeof value[1] === 'string' &&
    MAP_NAME_FIELDS.has(value[1])
  ) {
    return englishNameExpression(value[1]);
  }

  return value.map(preferEnglishMapLabel);
}

export function describeSiteLookupFailure(
  error: unknown
): string {

  if (!error || typeof error !== 'object') {
    return 'Please try again.';
  }

  const issue = error as {
    name?: unknown;
    status?: unknown;
    message?: unknown;
  };

  if (
    issue.name === 'AbortError' ||
    issue.name === 'TimeoutError'
  ) {
    return 'The address lookup timed out. Please retry.';
  }

  if (typeof issue.status === 'number') {

    if (issue.status === 401 || issue.status === 403) {
      return 'Your management session could not be verified. Refresh and sign in again if necessary.';
    }

    if (issue.status === 429) {
      return 'Too many address requests. Wait briefly and retry.';
    }

    return 'The address service returned HTTP ' +
      issue.status + '. Please retry.';
  }

  if (
    issue.message === 'Invalid address lookup response' ||
    issue.message === 'Invalid reverse geocoding response' ||
    issue.message === 'Invalid address location' ||
    issue.message === 'Selected coordinates changed'
  ) {
    return 'The returned address could not be validated. Select the location manually or retry.';
  }

  if (
    issue.message === 'Management session unavailable' ||
    issue.message === 'Management session changed' ||
    issue.message === 'Management scope unavailable' ||
    issue.message === 'Account changed. Refresh this page.'
  ) {
    return 'Your management session changed. Refresh the page.';
  }

  return 'The address service is currently unavailable. Please retry.';
}
