import type { SiteCoordinates } from './timeSiteCoordinates';

export type SiteAddressRequest =
  | {
      action: 'search';
      query: string;
    }
  | {
      action: 'reverse';
      lat: number;
      lng: number;
    };

export interface SiteAddressResult extends SiteCoordinates {
  address: string;
}

function object(value: unknown): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value)
  ) {
    throw new Error('Invalid address lookup response');
  }

  return value as Record<string, unknown>;
}

export function parseSiteGeocodingResponse(
  value: unknown,
  request: SiteAddressRequest
): SiteAddressResult[] {
  const outer = object(value);

  let payload = outer;

  if ('success' in outer) {
    if (outer.success !== true) {
      throw new Error('Address lookup failed');
    }

    payload = object(outer.data);
  }

  if (
    !Array.isArray(payload.results) ||
    payload.results.length > 5 ||
    payload.estimated !== (request.action === 'reverse')
  ) {
    throw new Error('Invalid address lookup response');
  }

  if (
    request.action === 'reverse' &&
    payload.results.length > 1
  ) {
    throw new Error('Invalid reverse geocoding response');
  }

  return payload.results.map(value => {
    const result = object(value);

    if (
      typeof result.address !== 'string' ||
      !result.address.trim() ||
      result.address.length > 500 ||
      typeof result.lat !== 'number' ||
      typeof result.lng !== 'number' ||
      !Number.isFinite(result.lat) ||
      !Number.isFinite(result.lng) ||
      result.lat < -90 ||
      result.lat > 90 ||
      result.lng < -180 ||
      result.lng > 180
    ) {
      throw new Error('Invalid address location');
    }

    if (
      request.action === 'reverse' &&
      (
        result.lat !== request.lat ||
        result.lng !== request.lng
      )
    ) {
      throw new Error('Selected coordinates changed');
    }

    return {
      address: result.address.trim(),
      lat: result.lat,
      lng: result.lng,
    };
  });
}
