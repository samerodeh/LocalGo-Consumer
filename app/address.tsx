import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Icon } from '../src/components/ui/Icon';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { elevation, radius, space } from '../src/theme/theme';
import { Chip } from '../src/components/ui/Chip';
import { IconButton } from '../src/components/ui/IconButton';
import { TextField } from '../src/components/ui/TextField';
import { useTheme, type ThemePalette } from '../src/theme/ThemeContext';
import { DisplayText } from '../src/components/DisplayText';
import { ConfirmModal } from '../src/components/ConfirmModal';
import { GradientButton } from '../src/components/GradientButton';
import { PressableScale } from '../src/components/ui/PressableScale';
import { useAddressStore, addressDisplayName } from '../src/store/addressStore';
import { findNearbyAddresses, LocationError } from '../src/lib/currentLocation';
import { successFeedback } from '../src/lib/haptics';
import { searchAddresses, type GeoResult } from '../src/lib/geocoding';
import { formatPostalCode, isPostalCode, postalCodeHint } from '../src/lib/postalCode';
import { DELIVERY_ZONE, isInDeliveryZone } from '../src/lib/deliveryZone';
import type { Address, DeliveryPreference, PersonalLabel } from '../src/types';

const LABELS: PersonalLabel[] = ['Home', 'Work', 'None'];
const PREFERENCES: DeliveryPreference[] = ['Leave at door', 'Meet at door'];

export default function AddressScreen() {
  const router = useRouter();
  const { add, locate, from } = useLocalSearchParams<{ add?: string; locate?: string; from?: string }>();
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
  const [nearby, setNearby] = useState<GeoResult[]>([]);
  const [blocked, setBlocked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<Address | null>(null);
  const [notice, setNotice] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const canSave = addressLine.trim().length > 0 && coords !== null && isPostalCode(postalCode);
  // Guide them while typing, or once an address is picked but its code is missing.
  const [postalFocused, setPostalFocused] = useState(false);
  const postalHint = postalFocused || postalCode || coords ? postalCodeHint(postalCode) : null;
  const postalUnfinished = !postalFocused && postalCode.length > 0 && !isPostalCode(postalCode);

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
    setNearby([]);
    setHasSearched(false);
    setNotice({ kind: 'success', text: 'Address found. Add your unit and door code so the driver can reach you.' });
  };

  const detectLocation = useCallback(async () => {
    setLocating(true);
    setNotice(null);
    setNearby([]);
    setBlocked(false);
    try {
      const { options, accuracy } = await findNearbyAddresses();
      // A sharp fix with one clear building needs no question.
      if (options.length === 1 || accuracy <= 12) applyResult(options[0]);
      else setNearby(options);
    } catch (error) {
      setBlocked(error instanceof LocationError && error.problem === 'denied' && Platform.OS !== 'web');
      setNotice({ kind: 'error', text: error instanceof LocationError ? error.message : "We couldn't get your location. Type your address below." });
    } finally {
      setLocating(false);
    }
  }, []);

  // Opened from "Use my current location" on Home: start right away, once.
  const autoLocated = useRef(false);
  useEffect(() => {
    if (locate !== '1' || autoLocated.current) return;
    autoLocated.current = true;
    void detectLocation();
  }, [locate, detectLocation]);

  const resetForm = () => {
    setAddressLine('');
    setPostalCode('');
    setApartmentSuite('');
    setEntryCode('');
    setInstructions('');
    setCoords(null);
    setSuggestions([]);
    setNearby([]);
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
      successFeedback();
      resetForm();
      setAdding(false);
      // Straight back to ordering: the cart if that's where they came from, otherwise Home.
      if (from === 'cart') handleClose();
      else router.dismissTo('/(tabs)');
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
                  <Icon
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
                  <Icon name="checkmark-circle" size={22} color={colors.orange} />
                ) : null}
                <Pressable
                  onPress={() => setDeleting(address)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Delete ${addressDisplayName(address)}`}
                >
                  <Icon name="trash-outline" size={20} color={colors.gray400} />
                </Pressable>
              </Pressable>
            );
          })}

          {adding ? (
            <View style={styles.form}>
              <PressableScale
                style={styles.locateButton}
                onPress={() => void detectLocation()}
                disabled={locating}
                accessibilityRole="button"
                accessibilityLabel={locating ? 'Finding your location' : 'Use my current location'}
              >
                {locating ? (
                  <ActivityIndicator size="small" color={colors.orange} />
                ) : (
                  <Icon name="navigate" size={18} color={colors.orange} />
                )}
                <Text style={styles.locateText}>
                  {locating ? 'Finding you…' : 'Use my current location'}
                </Text>
              </PressableScale>

              {nearby.length > 0 ? (
                <Animated.View entering={FadeInDown.duration(220)} style={styles.nearby}>
                  <Text style={styles.nearbyTitle}>Which building are you in?</Text>
                  {nearby.map((option, i) => (
                    <PressableScale
                      key={option.label}
                      haptic
                      style={[styles.suggestionRow, i > 0 && styles.suggestionDivider]}
                      onPress={() => applyResult(option)}
                      accessibilityRole="button"
                      accessibilityLabel={`Deliver to ${option.label}`}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={styles.nearbyLine}>{option.addressLine}</Text>
                        <Text style={styles.nearbyMeta}>{[option.city, option.postalCode].filter(Boolean).join(', ')}</Text>
                      </View>
                      <Icon name="chevron-forward" size={18} color={colors.gray400} />
                    </PressableScale>
                  ))}
                </Animated.View>
              ) : null}

              {notice ? (
                <Text
                  style={[styles.notice, notice.kind === 'error' ? styles.noticeError : styles.noticeSuccess]}
                  accessibilityLiveRegion="polite"
                >
                  {notice.text}
                </Text>
              ) : null}
              {blocked ? (
                <PressableScale onPress={() => void Linking.openSettings()} accessibilityRole="button" style={styles.settingsLink}>
                  <Text style={styles.settingsLinkText}>Open Settings</Text>
                </PressableScale>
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
                      setNearby([]);
                      setBlocked(false);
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
                        <Icon name="location-outline" size={16} color={colors.textLight} />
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

              <View>
                <TextField
                  placeholder="Postal code (H3G 1M8)"
                  accessibilityLabel="Postal code"
                  value={postalCode}
                  onChangeText={(text) => setPostalCode(formatPostalCode(text))}
                  onFocus={() => setPostalFocused(true)}
                  onBlur={() => setPostalFocused(false)}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  spellCheck={false}
                  autoComplete="postal-code"
                  textContentType="postalCode"
                  invalid={postalUnfinished}
                />
                {postalHint ? (
                  <Text style={[styles.searchHint, postalUnfinished && { color: colors.danger }]} accessibilityLiveRegion="polite">
                    {postalUnfinished ? 'Finish your postal code, like H3G 1M8.' : postalHint}
                  </Text>
                ) : null}
              </View>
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
                <Icon name="add" size={20} color={colors.orange} />
              </View>
              <Text style={styles.addButtonText}>Add a new address</Text>
            </Pressable>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      <ConfirmModal
        visible={deleting !== null}
        title="Delete this address?"
        message={deleting ? `Are you sure you want to delete ${deleting.addressLine}?` : undefined}
        confirmLabel="Delete address"
        cancelLabel="Keep it"
        destructive
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting) void remove(deleting.id);
          setDeleting(null);
        }}
      />
    </SafeAreaView>
  );
}

const makeStyles = (colors: ThemePalette) =>
  StyleSheet.create({
    nearby: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.gray200, paddingHorizontal: space.md, paddingTop: space.md },
    nearbyTitle: { fontSize: 15, fontWeight: '700', color: colors.navy, marginBottom: space.xs },
    nearbyLine: { fontSize: 15, fontWeight: '600', color: colors.navy },
    nearbyMeta: { fontSize: 13, color: colors.textLight, marginTop: 1 },
    settingsLink: { alignSelf: 'flex-start', paddingVertical: space.xs },
    settingsLinkText: { color: colors.orangeDark, fontWeight: '700', fontSize: 14 },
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
