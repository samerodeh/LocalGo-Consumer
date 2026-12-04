import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { SafeAreaView } from 'react-native-safe-area-context';
import { elevation, radius, space } from '../src/theme/theme';
import { Chip } from '../src/components/ui/Chip';
import { IconButton } from '../src/components/ui/IconButton';
import { TextField } from '../src/components/ui/TextField';
import { useTheme, type ThemePalette } from '../src/theme/ThemeContext';
import { DisplayText } from '../src/components/DisplayText';
import { GradientButton } from '../src/components/GradientButton';
import { PressableScale } from '../src/components/ui/PressableScale';
import { useAddressStore, addressDisplayName } from '../src/store/addressStore';
import { searchAddresses, reverseGeocode, type GeoResult } from '../src/lib/geocoding';
import { DELIVERY_ZONE, isInDeliveryZone } from '../src/lib/deliveryZone';
import type { DeliveryPreference, PersonalLabel } from '../src/types';

const LABELS: PersonalLabel[] = ['Home', 'Work', 'None'];
const PREFERENCES: DeliveryPreference[] = ['Leave at door', 'Meet at door'];
const LOCATION_TIMEOUT_MS = 12000;
const MAX_ADDRESS_ACCURACY_METERS = 100;
type DevicePosition = { lat: number; lng: number; accuracy: number };

function browserFix(options: PositionOptions): Promise<DevicePosition> {
  return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(
    (position) => resolve({
      lat: position.coords.latitude,
      lng: position.coords.longitude,
      accuracy: position.coords.accuracy,
    }),
    (error) => reject(error),
    options,
  ));
}

async function browserPosition(): Promise<DevicePosition> {
  if (!navigator.geolocation || !window.isSecureContext) {
    throw new Error('Browser location needs a secure page and location support. Use localhost or HTTPS.');
  }
  let firstError: GeolocationPositionError | undefined;
  try {
    // Wi-Fi positioning is often available on laptops even when a fresh GPS fix is not.
    const quick = await browserFix({ enableHighAccuracy: false, maximumAge: 60000, timeout: 6000 });
    if (quick.accuracy <= MAX_ADDRESS_ACCURACY_METERS) return quick;
  } catch (error) {
    firstError = error as GeolocationPositionError;
    if (firstError.code === 1) {
      throw new Error('Location access is blocked in this browser. Allow location for localhost, then try again.');
    }
  }
  try {
    const precise = await browserFix({ enableHighAccuracy: true, maximumAge: 0, timeout: LOCATION_TIMEOUT_MS });
    if (precise.accuracy <= MAX_ADDRESS_ACCURACY_METERS) return precise;
    throw new Error('Your browser location is too approximate to identify a street address. Search for your address instead.');
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Your browser location')) throw error;
    const code = (error as GeolocationPositionError).code;
    if (code === 1) throw new Error('Location access is blocked in this browser. Allow location for localhost, then try again.');
    if (code === 3 || firstError?.code === 3) throw new Error('Location timed out. Turn on device location services or search for your address.');
    throw new Error('This browser could not provide a location. Check device location services or search for your address.');
  }
}

async function nativePosition(): Promise<DevicePosition> {
  const enabled = await Location.hasServicesEnabledAsync();
  if (!enabled) throw new Error('Turn on Location in your phone settings, then try again.');
  const permission = await Location.requestForegroundPermissionsAsync();
  if (!permission.granted) throw new Error('Allow LocalGO to use your location in Android settings, or search for your address.');
  if (Platform.OS === 'android' && permission.android?.accuracy === 'coarse') {
    throw new Error('Allow Precise location for LocalGO in Android settings to identify your street address.');
  }
  const lastKnown = await Location.getLastKnownPositionAsync({ maxAge: 120000, requiredAccuracy: 100 }).catch(() => null);
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const current = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error('Location is taking too long. Try again outdoors or search for your address.')), LOCATION_TIMEOUT_MS);
      }),
    ]);
    if (current.coords.accuracy !== null && current.coords.accuracy <= MAX_ADDRESS_ACCURACY_METERS) {
      return { lat: current.coords.latitude, lng: current.coords.longitude, accuracy: current.coords.accuracy };
    }
    throw new Error('Your location is too approximate to identify a street address. Try again outdoors or search for your address.');
  } catch (error) {
    if (lastKnown) return { lat: lastKnown.coords.latitude, lng: lastKnown.coords.longitude, accuracy: lastKnown.coords.accuracy ?? 100 };
    throw error;
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

export default function AddressScreen() {
  const router = useRouter();
  const { add } = useLocalSearchParams<{ add?: string }>();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const addresses = useAddressStore((s) => s.allAddresses);
  const defaultAddress = useAddressStore((s) => s.defaultAddress);
  const setDefault = useAddressStore((s) => s.setDefault);
  const save = useAddressStore((s) => s.save);
  const remove = useAddressStore((s) => s.remove);

  const [adding, setAdding] = useState(add === '1' || addresses.length === 0);
  const [addressLine, setAddressLine] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [apartmentSuite, setApartmentSuite] = useState('');
  const [entryCode, setEntryCode] = useState('');
  const [instructions, setInstructions] = useState('');
  const [label, setLabel] = useState<PersonalLabel>('Home');
  const [preference, setPreference] = useState<DeliveryPreference>('Leave at door');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);

  // Address autocomplete state.
  const [suggestions, setSuggestions] = useState<GeoResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const canSave = addressLine.trim().length > 0 && coords !== null;

  // Debounced address search as the user types.
  useEffect(() => {
    if (coords) {
      setSearching(false);
      return;
    }
    const q = addressLine.trim();
    if (q.length < 3) {
      setSuggestions([]);
      setSearching(false);
      setHasSearched(false);
      return;
    }
    const controller = new AbortController();
    setSearching(true);
    const handle = setTimeout(async () => {
      const results = await searchAddresses(q, controller.signal);
      if (!controller.signal.aborted) {
        setSuggestions(results);
        setSearching(false);
        setHasSearched(true);
      }
    }, 320);
    return () => {
      clearTimeout(handle);
      controller.abort();
    };
  }, [addressLine, coords]);

  const applyResult = (r: GeoResult) => {
    setAddressLine(r.addressLine);
    setPostalCode(r.postalCode);
    setCoords({ lat: r.latitude, lng: r.longitude });
    setSuggestions([]);
    setHasSearched(false);
    setNotice({ kind: 'success', text: 'Montreal address selected. Check the street number and unit before saving.' });
  };

  const useCurrentLocation = async () => {
    setLocating(true);
    setNotice(null);
    setCoords(null);
    try {
      const position = Platform.OS === 'web' ? await browserPosition() : await nativePosition();
      if (!isInDeliveryZone(position.lat, position.lng)) {
        throw new Error(`Your current location is outside our ${DELIVERY_ZONE.radiusKm} km Montreal delivery area. Search for a delivery address within it.`);
      }
      const geo = await reverseGeocode(position.lat, position.lng);
      if (geo) {
        applyResult(geo);
        setNotice({ kind: 'success', text: 'Location found. Double-check the street number and unit before saving.' });
      } else {
        throw new Error('We found your location but could not identify a Montreal street address. Search for your address below.');
      }
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Could not get location. Search for your address below.' });
    } finally {
      setLocating(false);
    }
  };

  const resetForm = () => {
    setAddressLine('');
    setPostalCode('');
    setApartmentSuite('');
    setEntryCode('');
    setInstructions('');
    setCoords(null);
    setSuggestions([]);
    setHasSearched(false);
    setNotice(null);
  };

  const onSave = async () => {
    if (!canSave || saving) return;
    setSaving(true);
    try {
      // A verified suggestion or reverse-geocoded location is required. Never
      // silently bind the first search hit to a different street line.
      if (!coords) return;
      // Refuse addresses outside the deliverable service area.
      if (!isInDeliveryZone(coords.lat, coords.lng)) {
        setNotice({ kind: 'error', text: `This address is outside our ${DELIVERY_ZONE.radiusKm} km Montreal delivery area. Choose another Montreal address.` });
        Alert.alert(
          'Outside our delivery area',
          `We only deliver within ${DELIVERY_ZONE.radiusKm} km of ${DELIVERY_ZONE.label}. Please enter a delivery address inside that area.`,
        );
        return;
      }
      // Don't let the user add the same place twice — an address is a duplicate
      // when its street line, postal code and apartment/suite all match one they
      // already have.
      const key = (line: string, postal: string, suite: string) =>
        `${line.trim().toLowerCase()}|${postal.trim().toLowerCase()}|${suite.trim().toLowerCase()}`;
      const newKey = key(addressLine, postalCode, apartmentSuite);
      const isDuplicate = addresses.some(
        (a) => key(a.addressLine, a.postalCode, a.apartmentSuite) === newKey,
      );
      if (isDuplicate) {
        setNotice({ kind: 'error', text: 'You already have this address in your list.' });
        Alert.alert('Address already saved', 'You already have this address in your list.');
        return;
      }
      await save({
        addressLine: addressLine.trim(),
        postalCode: postalCode.trim(),
        apartmentSuite: apartmentSuite.trim(),
        entryCode: entryCode.trim(),
        instructions: instructions.trim(),
        latitude: coords.lat,
        longitude: coords.lng,
        personalLabel: label,
        deliveryPreference: preference,
        makeDefault: true,
      });
      resetForm();
      setAdding(false);
    } finally {
      setSaving(false);
    }
  };

  // Close the screen. router.back() is a no-op when this screen was opened
  // without navigation history (e.g. a direct/deep link), so fall back to the
  // home tab in that case.
  const handleClose = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <DisplayText size={32} weight="black" accessibilityRole="header">
          Delivery address
        </DisplayText>
        <IconButton icon="close" accessibilityLabel="Close" onPress={handleClose} />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: space.xxxl }}
          keyboardShouldPersistTaps="handled"
        >
          {addresses.map((address) => {
            const isDefault = address.id === defaultAddress?.id;
            return (
              <Pressable
                key={address.id}
                style={[styles.addressCard, isDefault && styles.addressCardActive]}
                onPress={() => setDefault(address.id)}
                accessibilityRole="radio"
                accessibilityState={{ checked: isDefault }}
              >
                <View
                  style={[
                    styles.addressIcon,
                    { backgroundColor: isDefault ? colors.orangeTint : colors.gray100 },
                  ]}
                >
                  <Ionicons
                    name={
                      address.personalLabel === 'Home'
                        ? 'home'
                        : address.personalLabel === 'Work'
                          ? 'briefcase'
                          : 'location'
                    }
                    size={18}
                    color={isDefault ? colors.orange : colors.navy}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.addressName}>{addressDisplayName(address)}</Text>
                  <Text style={styles.addressLine} numberOfLines={1}>
                    {[address.addressLine, address.postalCode, address.apartmentSuite]
                      .filter(Boolean)
                      .join(', ')}
                  </Text>
                </View>
                {isDefault ? (
                  <Ionicons name="checkmark-circle" size={22} color={colors.orange} />
                ) : null}
                <Pressable
                  onPress={() => remove(address.id)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Delete ${addressDisplayName(address)}`}
                >
                  <Ionicons name="trash-outline" size={20} color={colors.gray400} />
                </Pressable>
              </Pressable>
            );
          })}

          {adding ? (
            <View style={styles.form}>
              <PressableScale
                style={styles.locateButton}
                onPress={useCurrentLocation}
                disabled={locating}
                accessibilityRole="button"
                accessibilityLabel={locating ? 'Detecting your location' : 'Use my current location'}
              >
                {locating ? (
                  <ActivityIndicator size="small" color={colors.orange} />
                ) : (
                  <Ionicons name="navigate" size={18} color={colors.orange} />
                )}
                <Text style={styles.locateText}>
                  {locating ? 'Detecting your location…' : 'Use my current location'}
                </Text>
              </PressableScale>

              {notice ? (
                <Text
                  style={[styles.notice, notice.kind === 'error' ? styles.noticeError : styles.noticeSuccess]}
                  accessibilityLiveRegion="polite"
                >
                  {notice.text}
                </Text>
              ) : null}

              <View>
                <View>
                  <TextField
                    icon="search"
                    placeholder="Search a Montreal street address"
                    value={addressLine}
                    onChangeText={(text) => {
                      setAddressLine(text);
                      setPostalCode('');
                      setCoords(null);
                      setSuggestions([]);
                      setHasSearched(false);
                      setNotice(null);
                    }}
                    autoCorrect={false}
                  />
                  {searching ? (
                    <ActivityIndicator
                      size="small"
                      color={colors.gray400}
                      style={styles.searchSpinner}
                    />
                  ) : null}
                </View>

                {suggestions.length > 0 ? (
                  <View style={styles.suggestions}>
                    {suggestions.map((s, i) => (
                      <PressableScale
                        key={`${s.label}-${i}`}
                        style={[styles.suggestionRow, i > 0 && styles.suggestionDivider]}
                        onPress={() => applyResult(s)}
                        accessibilityRole="button"
                        accessibilityLabel={`Select ${s.label}`}
                      >
                        <Ionicons name="location-outline" size={16} color={colors.textLight} />
                        <Text style={styles.suggestionText} numberOfLines={2}>
                          {s.label}
                        </Text>
                      </PressableScale>
                    ))}
                  </View>
                ) : null}
                {hasSearched && !searching && !coords && suggestions.length === 0 ? (
                  <Text style={styles.searchHint} accessibilityLiveRegion="polite">
                    No Montreal street address found. Include the building number and try a shorter street name.
                  </Text>
                ) : null}
                {!coords ? (
                  <Text style={styles.searchHint}>Choose a suggestion to verify the address before saving.</Text>
                ) : null}
              </View>

              <TextField
                placeholder="Postal code"
                value={postalCode}
                onChangeText={setPostalCode}
                autoCapitalize="characters"
              />
              <TextField
                placeholder="Apartment / suite (optional)"
                value={apartmentSuite}
                onChangeText={setApartmentSuite}
              />
              <TextField
                placeholder="Building / buzzer entry code (optional)"
                value={entryCode}
                onChangeText={setEntryCode}
              />
              <TextField
                placeholder="Delivery instructions (optional)"
                value={instructions}
                onChangeText={setInstructions}
              />

              <Text style={styles.fieldLabel}>Label</Text>
              <View style={styles.chipRow}>
                {LABELS.map((option) => (
                  <Chip
                    key={option}
                    active={label === option}
                    label={option}
                    onPress={() => setLabel(option)}
                  />
                ))}
              </View>

              <Text style={styles.fieldLabel}>Delivery preference</Text>
              <View style={styles.chipRow}>
                {PREFERENCES.map((option) => (
                  <Chip
                    key={option}
                    active={preference === option}
                    label={option}
                    onPress={() => setPreference(option)}
                  />
                ))}
              </View>

              <GradientButton
                title="Save Address"
                onPress={onSave}
                disabled={!canSave}
                loading={saving}
                style={{ marginTop: 8 }}
              />
            </View>
          ) : (
            <Pressable
              style={styles.addButton}
              onPress={() => setAdding(true)}
              accessibilityRole="button"
            >
              <View style={styles.addIcon}>
                <Ionicons name="add" size={20} color={colors.orange} />
              </View>
              <Text style={styles.addButtonText}>Add a new address</Text>
            </Pressable>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const makeStyles = (colors: ThemePalette) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.offWhite },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: space.lg,
      paddingVertical: space.md,
    },
    addressCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.md,
      backgroundColor: colors.white,
      borderRadius: radius.xl,
      borderWidth: 2,
      borderColor: 'transparent',
      padding: space.md,
      ...elevation('card', colors.shadow),
    },
    addressCardActive: { borderColor: colors.orange },
    addressIcon: {
      width: 40,
      height: 40,
      borderRadius: radius.md,
      alignItems: 'center',
      justifyContent: 'center',
    },
    addressName: { fontSize: 15, fontWeight: '700', color: colors.navy },
    addressLine: { fontSize: 13, color: colors.textLight, marginTop: 2 },
    form: {
      backgroundColor: colors.white,
      borderRadius: radius.xl,
      padding: space.lg,
      gap: space.md,
      marginTop: space.xs,
      ...elevation('card', colors.shadow),
    },
    locateButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: space.sm,
      backgroundColor: colors.orangeTint,
      borderRadius: radius.pill,
      height: 50,
    },
    locateText: { fontSize: 15, fontWeight: '700', color: colors.orangeDark },
    searchSpinner: { position: 'absolute', right: space.lg, top: 18 },
    suggestions: {
      marginTop: 6,
      backgroundColor: colors.white,
      borderRadius: radius.lg,
      overflow: 'hidden',
      ...elevation('float', colors.shadow),
    },
    suggestionRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: space.md, minHeight: 48 },
    suggestionDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.gray200 },
    suggestionText: { flex: 1, fontSize: 14, color: colors.navy },
    searchHint: { fontSize: 13, lineHeight: 18, color: colors.textLight, marginTop: space.sm },
    notice: { fontSize: 14, lineHeight: 20, borderRadius: radius.md, padding: space.md },
    noticeError: { color: colors.danger, backgroundColor: colors.dangerTint },
    noticeSuccess: { color: colors.navy, backgroundColor: colors.successTint },
    fieldLabel: { fontSize: 15, fontWeight: '800', color: colors.navy, marginTop: space.sm },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
    addButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.md,
      backgroundColor: colors.white,
      borderRadius: radius.xl,
      padding: space.md,
      ...elevation('card', colors.shadow),
    },
    addIcon: {
      width: 40,
      height: 40,
      borderRadius: radius.md,
      backgroundColor: colors.orangeTint,
      alignItems: 'center',
      justifyContent: 'center',
    },
    addButtonText: { fontSize: 15, fontWeight: '700', color: colors.navy },
  });
