// "Use my current location": permission, a quick fix, a sharper one if needed,
// then the closest real street addresses. A phone is often 20 to 60 m off, so
// the customer confirms the building instead of being told it failed.
import { formatPostalCode } from './postalCode';
import { Platform } from 'react-native';
import * as Location from 'expo-location';
import { DELIVERY_ZONE, distanceKm, isInDeliveryZone } from './deliveryZone';
import { nearbyAddresses, type GeoResult } from './geocoding';

const GOOD_FIX_METERS = 40;
const QUICK_MS = 5000;
const PRECISE_MS = 10000;

interface Fix { latitude: number; longitude: number; accuracy: number }

export type LocationProblem = 'denied' | 'off' | 'unavailable' | 'outside' | 'no-address';

export class LocationError extends Error {
  constructor(readonly problem: LocationProblem, message: string) { super(message); }
}

function within<T>(work: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    work.then((value) => { clearTimeout(timer); resolve(value); },
      () => { clearTimeout(timer); resolve(null); });
  });
}

const better = (a: Fix | null, b: Fix | null): Fix | null =>
  !a ? b : !b ? a : b.accuracy <= a.accuracy ? b : a;

function webFix(options: PositionOptions): Promise<Fix> {
  return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(
    ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude, accuracy: coords.accuracy }),
    reject, options,
  ));
}

async function webPosition(): Promise<Fix> {
  if (!navigator.geolocation || !window.isSecureContext) {
    throw new LocationError('unavailable', "This browser can't share your location here. Type your address below.");
  }
  let denied = false;
  const attempt = (options: PositionOptions) => webFix(options).catch((error: GeolocationPositionError) => {
    if (error.code === 1) denied = true;
    return null;
  });
  let fix = await attempt({ enableHighAccuracy: false, maximumAge: 60000, timeout: QUICK_MS });
  if (!denied && (!fix || fix.accuracy > GOOD_FIX_METERS)) {
    fix = better(fix, await attempt({ enableHighAccuracy: true, maximumAge: 0, timeout: PRECISE_MS }));
  }
  if (denied) throw new LocationError('denied', 'Location is blocked for this site. Allow it in your browser, or type your address below.');
  if (!fix) throw new LocationError('unavailable', "We couldn't get your location. Type your address below.");
  return fix;
}

const toFix = (position: Location.LocationObject | null): Fix | null => position && {
  latitude: position.coords.latitude,
  longitude: position.coords.longitude,
  accuracy: position.coords.accuracy ?? 100,
};

async function nativePosition(): Promise<Fix> {
  const permission = await Location.requestForegroundPermissionsAsync();
  if (!permission.granted) {
    throw new LocationError('denied', 'LocalGO needs location access to find your address. Turn it on in Settings, or type your address below.');
  }
  if (!(await Location.hasServicesEnabledAsync())) {
    if (Platform.OS === 'android') await Location.enableNetworkProviderAsync().catch(() => {});
    if (!(await Location.hasServicesEnabledAsync())) {
      throw new LocationError('off', "Your phone's location is off. Turn it on, or type your address below.");
    }
  }
  const recent = toFix(await Location.getLastKnownPositionAsync({ maxAge: 60000, requiredAccuracy: GOOD_FIX_METERS }).catch(() => null));
  if (recent) return recent;
  let fix = toFix(await within(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), QUICK_MS));
  if (!fix || fix.accuracy > GOOD_FIX_METERS) {
    fix = better(fix, toFix(await within(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), PRECISE_MS)));
  }
  fix ??= toFix(await Location.getLastKnownPositionAsync({ maxAge: 600000 }).catch(() => null));
  if (!fix) throw new LocationError('unavailable', "We couldn't get your location. Step near a window, or type your address below.");
  return fix;
}

/** The phone's own address lookup, for when the map service has no answer. */
async function deviceAddress(fix: Fix): Promise<GeoResult[]> {
  if (Platform.OS === 'web') return [];
  const found = await within(Location.reverseGeocodeAsync(fix), 5000);
  return (found ?? []).flatMap((place) => {
    const city = place.city ?? '';
    if (!place.streetNumber || !place.street || !/^montr[eé]al$/i.test(city)) return [];
    const addressLine = `${place.streetNumber} ${place.street}`;
    return [{ addressLine, city, postalCode: formatPostalCode(place.postalCode ?? ''), latitude: fix.latitude, longitude: fix.longitude,
      label: [addressLine, city, place.postalCode].filter(Boolean).join(', ') }];
  });
}

/** Closest deliverable addresses first, up to four. Throws LocationError with a usable next step. */
export async function findNearbyAddresses(): Promise<{ options: GeoResult[]; accuracy: number }> {
  const fix = Platform.OS === 'web' ? await webPosition() : await nativePosition();
  // Allow for the fix's own error at the edge of the area; each address is checked below.
  const edge = DELIVERY_ZONE.radiusKm + Math.min(fix.accuracy, 500) / 1000;
  if (distanceKm(fix.latitude, fix.longitude, DELIVERY_ZONE.latitude, DELIVERY_ZONE.longitude) > edge) {
    throw new LocationError('outside', `You're outside our ${DELIVERY_ZONE.radiusKm} km downtown Montreal area. Type an address inside it to order there.`);
  }
  let options = await nearbyAddresses(fix.latitude, fix.longitude);
  if (options.length === 0) options = await deviceAddress(fix);
  options = options
    .filter((option) => isInDeliveryZone(option.latitude, option.longitude))
    .sort((a, b) => distanceKm(fix.latitude, fix.longitude, a.latitude, a.longitude)
      - distanceKm(fix.latitude, fix.longitude, b.latitude, b.longitude))
    .slice(0, 4);
  if (options.length === 0) {
    throw new LocationError('no-address', "We found you, but not a street address nearby. Type your address below.");
  }
  return { options, accuracy: fix.accuracy };
}
