import { formatPostalCode } from './postalCode';
// Montreal street-address search and reverse geocoding via Photon (OpenStreetMap).
// The public endpoint is used sparingly: the UI debounces and cancels searches.

const PHOTON = 'https://photon.komoot.io';
const MONTREAL_LAT = 45.5019;
const MONTREAL_LON = -73.5674;
// Broad island-area bound; the city check below removes neighbouring municipalities.
const MONTREAL_BBOX = '-73.98,45.40,-73.45,45.73';
const REQUEST_TIMEOUT_MS = 8000;

export interface GeoResult {
  /** Full human-readable Montreal street address for the suggestion list. */
  label: string;
  /** Street line to store as the address (house number + street, or place name). */
  addressLine: string;
  postalCode: string;
  city: string;
  latitude: number;
  longitude: number;
}

interface PhotonProps {
  name?: string;
  housenumber?: string;
  street?: string;
  postcode?: string;
  city?: string;
  district?: string;
  state?: string;
  country?: string;
}

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: PhotonProps;
}

function toResult(f: PhotonFeature): GeoResult | null {
  const p = f.properties;
  // A POI or street centroid is not a verified delivery address.
  if (!p.housenumber?.trim() || !p.street?.trim()) return null;
  const city = p.city ?? '';
  if (city.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() !== 'montreal') return null;
  const addressLine = `${p.housenumber.trim()} ${p.street.trim()}`;
  const label = [addressLine, city, [p.state, p.postcode].filter(Boolean).join(' ')]
    .filter((part) => part && part.trim().length > 0)
    .join(', ');
  const [longitude, latitude] = f.geometry.coordinates;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return {
    label,
    addressLine,
    postalCode: formatPostalCode(p.postcode ?? ''),
    city,
    latitude,
    longitude,
  };
}

async function photonResults(path: string, signal?: AbortSignal): Promise<GeoResult[]> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, REQUEST_TIMEOUT_MS);
  try {
    if (signal?.aborted) return [];
    const response = await fetch(`${PHOTON}${path}`, { signal: controller.signal });
    if (!response.ok) return [];
    const data = (await response.json()) as { features?: PhotonFeature[] };
    return (data.features ?? []).map(toResult).filter((r): r is GeoResult => r !== null);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

/** Autocomplete: returns up to 6 address suggestions for a free-text query. */
export async function searchAddresses(query: string, signal?: AbortSignal): Promise<GeoResult[]> {
  const q = query.trim();
  if (q.length < 3) return [];
  const params = new URLSearchParams({
    q,
    limit: '15',
    lang: 'en',
    lat: String(MONTREAL_LAT),
    lon: String(MONTREAL_LON),
    bbox: MONTREAL_BBOX,
    countrycode: 'CA',
  });
  const results = await photonResults(`/api/?${params.toString()}`, signal);
  // OSM can contain duplicate building/address features for the same location.
  const seen = new Set<string>();
  return results.filter((result) => {
    const key = `${result.addressLine}|${result.postalCode}`.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 6);
}

/** Distinct street addresses around a point: within 100 m, or 300 m if none are that close. */
export async function nearbyAddresses(latitude: number, longitude: number): Promise<GeoResult[]> {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return [];
  for (const radius of ['0.1', '0.3']) {
    const params = new URLSearchParams({
      lat: String(latitude), lon: String(longitude), lang: 'en', layer: 'house', radius, limit: '15',
    });
    const seen = new Set<string>();
    const found = (await photonResults(`/reverse?${params.toString()}`)).filter((result) => {
      const key = result.addressLine.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (found.length > 0) return found;
  }
  return [];
}

/** Reverse geocode a lat/lon (from the device GPS) into a usable address. */
export async function reverseGeocode(
  latitude: number,
  longitude: number,
): Promise<GeoResult | null> {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  // Restrict nearby results to address points. Otherwise a POI or street can
  // occupy the limited result set and hide the nearest numbered address.
  const params = new URLSearchParams({
    lat: String(latitude),
    lon: String(longitude),
    lang: 'en',
    layer: 'house',
    radius: '0.1',
    limit: '10',
  });
  return (await photonResults(`/reverse?${params.toString()}`))[0] ?? null;
}
