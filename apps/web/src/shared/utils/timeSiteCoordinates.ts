export interface SiteCoordinates {
  lat: number;
  lng: number;
}

export function parseSiteCoordinates(
  latitude: string,
  longitude: string
): SiteCoordinates | null {
  if (!latitude.trim() || !longitude.trim()) {
    return null;
  }

  const lat = Number(latitude);
  const lng = Number(longitude);

  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }

  return { lat, lng };
}

export function siteCoordinatePair(
  point: SiteCoordinates
): [number, number] {
  return [point.lng, point.lat];
}

export function parseSiteRadius(
  value: string
): number | null {
  if (!value.trim()) return null;

  const radius = Number(value);

  return Number.isFinite(radius) &&
    radius >= 50 &&
    radius <= 1000
      ? radius
      : null;
}
