import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { radius, space, tintKeys } from '../../src/theme/theme';
import { useTheme, type ThemePalette } from '../../src/theme/ThemeContext';
import { DisplayText } from '../../src/components/DisplayText';
import { useAuthStore } from '../../src/store/authStore';
import { useAddressStore, addressDisplayName } from '../../src/store/addressStore';
import { useOrderTracking } from '../../src/store/useOrderTracking';
import { OrderTrackingStack } from '../../src/components/OrderTrackingStack';
import { Avatar } from '../../src/components/ui/Avatar';
import { Chip } from '../../src/components/ui/Chip';
import { EmptyState } from '../../src/components/ui/EmptyState';
import { SectionHeader } from '../../src/components/ui/SectionHeader';
import { PressableScale } from '../../src/components/ui/PressableScale';
import { CategoryRail } from '../../src/components/home/CategoryRail';
import { DishCard } from '../../src/components/home/DishCard';
import { RestaurantCard } from '../../src/components/home/RestaurantCard';
import { FeaturedBanner } from '../../src/components/home/FeaturedBanner';
import { merchantListing, publishedMerchants } from '../../src/lib/merchants';
import { refreshLiveMenu } from '../../src/lib/catalog';
import { serverCartEnabled } from '../../src/lib/serverCart';
import type { Restaurant } from '../../src/types';
import { reviewSummaries, type ReviewSummary } from '../../src/lib/reviews';
import {
  categoryTiles,
  quickPicks,
  searchDishes,
  searchRestaurants,
  sortRestaurants,
  type SortKey,
} from '../../src/components/home/discovery';
// Goer chatbot disabled for now.
// import { GoerFab } from '../../src/components/goer/GoerFab';

const SORTS: { key: SortKey; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'recommended', label: 'Recommended', icon: 'sparkles-outline' },
  { key: 'fastest', label: 'Fastest', icon: 'flash-outline' },
  { key: 'rating', label: 'Top rated', icon: 'star-outline' },
];

export default function HomeScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [searchText, setSearchText] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>('recommended');
  const [openOnly, setOpenOnly] = useState(false);
  const [localOnly, setLocalOnly] = useState(false);
  const [merchantType, setMerchantType] = useState<'all' | 'restaurant' | 'grocery' | 'retail'>('all');
  const [maxEta, setMaxEta] = useState<30 | 45 | null>(null);
  const [maxFee, setMaxFee] = useState<0 | 300 | 500 | null>(null);
  const [ratings, setRatings] = useState<Record<string, ReviewSummary>>({});
  const [directory, setDirectory] = useState<Restaurant[]>([]);
  const [directoryLoading, setDirectoryLoading] = useState(true);
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const [menuRevision, setMenuRevision] = useState(0);
  const user = useAuthStore((s) => s.currentUser);
  const defaultAddress = useAddressStore((s) => s.defaultAddress);
  const { orders: activeOrders, dismiss } = useOrderTracking();

  const loadDirectory = useCallback(async () => {
    setDirectoryLoading(true);
    try {
      const profiles = await publishedMerchants();
      if (serverCartEnabled) await refreshLiveMenu();
      setDirectory(profiles.map(merchantListing));
      setMenuRevision((value) => value + 1);
      setDirectoryError(null);
    } catch (cause) {
      setDirectory([]);
      setDirectoryError(cause instanceof Error ? cause.message : 'Could not load merchants.');
    } finally { setDirectoryLoading(false); }
  }, []);

  useEffect(() => { void loadDirectory(); }, [loadDirectory]);

  useEffect(() => {
    let active = true;
    void reviewSummaries().then((rows) => {
      if (active) setRatings(Object.fromEntries(rows.map((row) => [row.merchant_id, row])));
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  const listedRestaurants = useMemo(() => directory.map((restaurant) => ({
    ...restaurant,
    rating: ratings[restaurant.id]?.average_rating ?? null,
    reviewCount: ratings[restaurant.id]?.review_count ?? 0,
  })), [directory, ratings, menuRevision]);

  const tiles = useMemo(() => categoryTiles(listedRestaurants), [listedRestaurants]);
  // Spotlight the quickest kitchen that's taking orders.
  const spotlight = useMemo(
    () =>
      sortRestaurants(
        listedRestaurants.filter((r) => r.hasMenu),
        'fastest',
      )[0],
    [listedRestaurants],
  );
  const picks = useMemo(() => quickPicks(10, listedRestaurants), [listedRestaurants]);

  // A typed search wins over a selected category; either one switches Home into results mode.
  const query = searchText.trim() || category || '';
  const searching = query.length > 0 || openOnly || localOnly || merchantType !== 'all'
    || maxEta !== null || maxFee !== null;
  const filteredDirectory = useMemo(() => listedRestaurants.filter((merchant) =>
    (!openOnly || merchant.isOpen) &&
    (!localOnly || merchant.localBusinessOptIn) &&
    (merchantType === 'all' || merchant.merchantType === merchantType) &&
    (maxEta === null || (merchant.deliveryEtaMinutes != null && merchant.deliveryEtaMinutes <= maxEta)) &&
    (maxFee === null || (merchant.deliveryFeeCents != null && merchant.deliveryFeeCents <= maxFee))
  ), [listedRestaurants, openOnly, localOnly, merchantType, maxEta, maxFee]);
  const restaurantResults = useMemo(
    () => sortRestaurants(searchRestaurants(query, filteredDirectory), sort),
    [query, sort, filteredDirectory],
  );
  const dishResults = useMemo(() => query ? searchDishes(query, 12, filteredDirectory) : [], [query, filteredDirectory]);
  const clearDiscovery = () => {
    setSearchText(''); setCategory(null); setOpenOnly(false); setLocalOnly(false);
    setMerchantType('all'); setMaxEta(null); setMaxFee(null);
  };

  const openRestaurant = (id: string) => {
    const listing = listedRestaurants.find((merchant) => merchant.id === id);
    if (listing?.hasMenu) router.push(`/restaurant/${id}`);
    else router.push(`/merchant/${id}`);
  };
  const greeting = user?.firstName ? `Hungry, ${user.firstName}?` : 'What are you craving?';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Address + account */}
        <View style={styles.topRow}>
          <PressableScale
            onPress={() => router.push('/address')}
            accessibilityRole="button"
            accessibilityLabel={
              defaultAddress
                ? `Delivering to ${addressDisplayName(defaultAddress)}. Change address`
                : 'Set your delivery address'
            }
            style={styles.addressBtn}
          >
            <View style={[styles.pinBadge, { backgroundColor: colors.orangeTint }]}>
              <Ionicons name="location" size={16} color={colors.orange} />
            </View>
            <View style={{ flexShrink: 1 }}>
              <Text style={styles.addressHint}>
                {defaultAddress ? 'Delivering to' : 'Where should we deliver?'}
              </Text>
              <View style={styles.addressRow}>
                <Text style={styles.addressText} numberOfLines={1}>
                  {defaultAddress ? addressDisplayName(defaultAddress) : 'Add an address'}
                </Text>
                <Ionicons name="chevron-down" size={15} color={colors.navy} />
              </View>
            </View>
          </PressableScale>
          <Pressable
            onPress={() => router.push('/(tabs)/settings')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Account"
          >
            <Avatar firstName={user?.firstName} lastName={user?.lastName} size={42} />
          </Pressable>
        </View>

        <DisplayText size={40} weight="black" style={styles.greeting}>
          {greeting}
        </DisplayText>

        {directoryLoading ? <ActivityIndicator color={colors.orange} style={{ marginTop: space.lg }} /> : null}
        {directoryError ? <View style={{ paddingHorizontal: space.lg, gap: space.sm }}>
          <Text style={{ color: colors.danger }}>{directoryError}</Text>
          <Pressable accessibilityRole="button" onPress={() => void loadDirectory()}>
            <Text style={{ color: colors.orange, fontWeight: '700' }}>Retry directory</Text>
          </Pressable>
        </View> : null}

        {/* Search */}
        <View style={styles.searchBar}>
          <Ionicons name="search" size={19} color={colors.navy} />
          <TextInput
            placeholder="Search dishes or restaurants"
            placeholderTextColor={colors.textLight}
            value={searchText}
            onChangeText={(t) => {
              setSearchText(t);
              if (t) setCategory(null);
            }}
            style={styles.searchInput}
            returnKeyType="search"
            autoCorrect={false}
            accessibilityLabel="Search dishes or restaurants"
          />
          {searchText ? (
            <Pressable
              onPress={() => setSearchText('')}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={19} color={colors.gray400} />
            </Pressable>
          ) : null}
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          <Chip label="Open now" icon="time-outline" active={openOnly} onPress={() => setOpenOnly((value) => !value)} />
          <Chip label="Support local" icon="heart-outline" active={localOnly} onPress={() => setLocalOnly((value) => !value)} />
          {(['all', 'restaurant', 'grocery', 'retail'] as const).map((type) =>
            <Chip key={type} label={{ all: 'All types', restaurant: 'Restaurants', grocery: 'Groceries', retail: 'Shops' }[type]}
              active={merchantType === type} onPress={() => setMerchantType(type)} />)}
          <Chip label="30 min or less" icon="flash-outline" active={maxEta === 30}
            onPress={() => setMaxEta((value) => value === 30 ? null : 30)} />
          <Chip label="45 min or less" icon="time-outline" active={maxEta === 45}
            onPress={() => setMaxEta((value) => value === 45 ? null : 45)} />
          <Chip label="Free delivery" icon="pricetag-outline" active={maxFee === 0}
            onPress={() => setMaxFee((value) => value === 0 ? null : 0)} />
          <Chip label="$3 delivery or less" icon="pricetag-outline" active={maxFee === 300}
            onPress={() => setMaxFee((value) => value === 300 ? null : 300)} />
        </ScrollView>

        {/* Categories */}
        <View style={{ marginTop: space.xl }}>
          <CategoryRail
            tiles={tiles}
            active={category}
            onSelect={(label) => {
              setCategory(label);
              setSearchText('');
            }}
          />
        </View>

        {!searching && spotlight ? (
          <View style={{ marginTop: space.xxl }}>
            <FeaturedBanner restaurant={spotlight} onPress={() => openRestaurant(spotlight.id)} />
          </View>
        ) : null}

        {/* Live tracking for every in-flight order — each with its own driver chat. */}
        <OrderTrackingStack orders={activeOrders} onDismiss={dismiss} />

        {!directoryLoading && !directoryError && listedRestaurants.length === 0 ? (
          <EmptyState icon="storefront-outline" title="No merchants are available"
            body="Check back soon for LocalGO merchants in Montreal." />
        ) : null}

        {searching ? (
          <>
            <SectionHeader
              title={query ? `Results for “${query}”` : 'Filtered businesses'}
              subtitle={`${dishResults.length} dish${dishResults.length === 1 ? '' : 'es'} and ${restaurantResults.length} business${restaurantResults.length === 1 ? '' : 'es'}`}
              actionLabel="Clear"
              onAction={clearDiscovery}
              style={styles.section}
            />
            {dishResults.length === 0 && restaurantResults.length === 0 ? (
              <View style={{ paddingTop: space.xxl }}>
                <EmptyState
                  icon="search"
                  title="No matches"
                  body={query ? `Nothing on LocalGO matches “${query}”. Try another dish or change the filters.` : 'No businesses match these filters right now.'}
                  actionLabel="Clear search"
                  onAction={clearDiscovery}
                />
              </View>
            ) : null}
            {dishResults.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.shelf}
              >
                {dishResults.map((pick) => (
                  <DishCard
                    key={pick.item.id}
                    pick={pick}
                    onPress={() => openRestaurant(pick.restaurant.id)}
                  />
                ))}
              </ScrollView>
            ) : null}
          </>
        ) : picks.length > 0 ? (
          <>
            <SectionHeader
              title="Quick picks"
              subtitle="A taste of every menu"
              style={styles.section}
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.shelf}
            >
              {picks.map((pick) => (
                <DishCard
                  key={pick.item.id}
                  pick={pick}
                  onPress={() => openRestaurant(pick.restaurant.id)}
                />
              ))}
            </ScrollView>
          </>
        ) : null}

        {!searching && listedRestaurants.some((merchant) => merchant.localBusinessOptIn) ? (
          <>
            <SectionHeader title="Support local businesses" style={styles.section} />
            <View style={styles.cardList}>
              {listedRestaurants.filter((merchant) => merchant.localBusinessOptIn).map((merchant, index) => (
                <RestaurantCard key={merchant.id} restaurant={merchant}
                  tint={tintKeys[index % tintKeys.length]} onPress={() => openRestaurant(merchant.id)} />
              ))}
            </View>
          </>
        ) : null}

        {restaurantResults.length > 0 ? (
          <>
            <SectionHeader
              title={searching ? 'Businesses' : 'All businesses'}
              style={styles.section}
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chips}
            >
              {SORTS.filter((s) => s.key !== 'rating' || listedRestaurants.some((r) => r.rating != null)).map((s) => (
                <Chip
                  key={s.key}
                  label={s.label}
                  icon={s.icon}
                  active={sort === s.key}
                  onPress={() => setSort(s.key)}
                />
              ))}
            </ScrollView>
            <View style={styles.cardList}>
              {restaurantResults.map((r, i) => (
                <RestaurantCard
                  key={r.id}
                  restaurant={r}
                  tint={tintKeys[i % tintKeys.length]}
                  onPress={() => openRestaurant(r.id)}
                />
              ))}
            </View>
          </>
        ) : null}
      </ScrollView>
      {/* <GoerFab /> */}
    </SafeAreaView>
  );
}

const makeStyles = (colors: ThemePalette) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.offWhite },
    scroll: { paddingBottom: space.xxxl + space.lg },
    topRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: space.lg,
      paddingTop: space.sm,
      gap: space.md,
    },
    addressBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
    pinBadge: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
    },
    addressHint: { fontSize: 12, color: colors.textLight, fontWeight: '500' },
    addressRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    addressText: { color: colors.navy, fontSize: 16, fontWeight: '800', maxWidth: 230 },
    greeting: { paddingHorizontal: space.lg, marginTop: space.xl },
    searchBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      backgroundColor: colors.gray100,
      borderRadius: radius.pill,
      paddingHorizontal: space.lg,
      height: 50,
      marginHorizontal: space.lg,
      marginTop: space.lg,
    },
    searchInput: {
      flex: 1,
      fontSize: 15,
      color: colors.navy,
      height: '100%',
      // The pill already reads as the field; skip the browser's rectangle on web.
      ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null),
    },
    section: { marginTop: space.xxxl, marginBottom: space.md },
    shelf: { paddingHorizontal: space.lg, gap: space.md },
    chips: { paddingHorizontal: space.lg, gap: space.sm, paddingBottom: space.lg },
    cardList: { paddingHorizontal: space.lg, gap: space.lg },
  });
