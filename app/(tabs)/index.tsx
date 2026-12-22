import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { elevation, radius, space, tintKeys } from '../../src/theme/theme';
import { useTheme, type ThemePalette } from '../../src/theme/ThemeContext';
import { DisplayText } from '../../src/components/DisplayText';
import { useAuthStore } from '../../src/store/authStore';
import { useAddressStore, addressDisplayName } from '../../src/store/addressStore';
import { useOrderTracking } from '../../src/store/useOrderTracking';
import { OrderTrackingStack } from '../../src/components/OrderTrackingStack';
import { Avatar } from '../../src/components/ui/Avatar';
import { Chip } from '../../src/components/ui/Chip';
import { EmptyState } from '../../src/components/ui/EmptyState';
import { Icon } from '../../src/components/ui/Icon';
import { SectionHeader } from '../../src/components/ui/SectionHeader';
import { PressableScale } from '../../src/components/ui/PressableScale';
import { CategoryRail } from '../../src/components/home/CategoryRail';
import { DishCard } from '../../src/components/home/DishCard';
import { RestaurantCard } from '../../src/components/home/RestaurantCard';
import { FeaturedBanner } from '../../src/components/home/FeaturedBanner';
import { knownMerchants, merchantListing, publishedMerchants, restoreMerchants } from '../../src/lib/merchants';
import { refreshLiveMenu } from '../../src/lib/catalog';
import { serverCartEnabled } from '../../src/lib/serverCart';
import type { Restaurant } from '../../src/types';
import { reviewSummaries, type ReviewSummary } from '../../src/lib/reviews';
import {
  categoryTiles, quickPicks, searchDishes, searchRestaurants, sortRestaurants, underPrice, type DishPick,
} from '../../src/components/home/discovery';

/** Filters only earn their space once there is something to filter. */
const FILTERS_FROM = 4;
const VALUE_PRICE = 8;

export default function HomeScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [searchText, setSearchText] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [openOnly, setOpenOnly] = useState(false);
  const [quickOnly, setQuickOnly] = useState(false);
  const [freeOnly, setFreeOnly] = useState(false);
  const [ratings, setRatings] = useState<Record<string, ReviewSummary>>({});
  // Opens on the last known restaurants; the server's answer replaces them.
  const [directory, setDirectory] = useState<Restaurant[]>(() => knownMerchants().map(merchantListing));
  const [offline, setOffline] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [menuRevision, setMenuRevision] = useState(0);
  const user = useAuthStore((s) => s.currentUser);
  const defaultAddress = useAddressStore((s) => s.defaultAddress);
  const addressesReady = useAddressStore((s) => s.isHydrated);
  const { orders: activeOrders, dismiss } = useOrderTracking();

  const loadDirectory = useCallback(async () => {
    try {
      const profiles = await publishedMerchants();
      setDirectory(profiles.map(merchantListing));
      setOffline(false);
      if (serverCartEnabled) {
        await refreshLiveMenu().catch(() => {});
        setMenuRevision((value) => value + 1);
      }
    } catch {
      setOffline(true);
    }
    await reviewSummaries()
      .then((rows) => setRatings(Object.fromEntries(rows.map((row) => [row.merchant_id, row]))))
      .catch(() => {});
  }, []);

  useEffect(() => {
    void restoreMerchants().then((rows) => setDirectory(rows.map(merchantListing))).then(loadDirectory);
  }, [loadDirectory]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadDirectory();
    setRefreshing(false);
  };

  const listed = useMemo(() => directory.map((restaurant) => ({
    ...restaurant,
    rating: ratings[restaurant.id]?.average_rating ?? null,
    reviewCount: ratings[restaurant.id]?.review_count ?? 0,
  })), [directory, ratings, menuRevision]);

  const tiles = useMemo(() => categoryTiles(listed), [listed]);
  const spotlight = useMemo(() => sortRestaurants(listed.filter((r) => r.hasMenu), 'fastest')[0], [listed]);
  const picks = useMemo(() => quickPicks(10, listed), [listed]);
  const value = useMemo(() => underPrice(VALUE_PRICE, 10, listed, picks), [listed, picks]);
  const single = listed.length === 1 ? listed[0] : null;
  const showFilters = listed.length >= FILTERS_FROM;

  const query = searchText.trim() || category || '';
  const searching = query.length > 0 || openOnly || quickOnly || freeOnly;
  const filtered = useMemo(() => listed.filter((merchant) =>
    (!openOnly || merchant.isOpen) &&
    (!quickOnly || (merchant.deliveryEtaMinutes != null && merchant.deliveryEtaMinutes <= 30)) &&
    (!freeOnly || merchant.deliveryFeeCents === 0)), [listed, openOnly, quickOnly, freeOnly]);
  const restaurantResults = useMemo(() => searchRestaurants(query, filtered), [query, filtered]);
  const dishResults = useMemo(() => (query ? searchDishes(query, 24, filtered) : []), [query, filtered]);
  const clearDiscovery = () => {
    setSearchText(''); setCategory(null); setOpenOnly(false); setQuickOnly(false); setFreeOnly(false);
  };

  const openRestaurant = (id: string, params: { item?: string; category?: string } = {}) => {
    const listing = listed.find((merchant) => merchant.id === id);
    if (listing?.hasMenu) router.push({ pathname: '/restaurant/[id]', params: { id, ...params } });
    else router.push({ pathname: '/merchant/[id]', params: { id } });
  };
  const openDish = (pick: DishPick) => openRestaurant(pick.restaurant.id, { item: pick.item.id });
  const greeting = user?.firstName ? `Hungry, ${user.firstName}?` : 'What are you craving?';
  const needsAddress = addressesReady && !defaultAddress;

  const shelf = (title: string, subtitle: string, list: DishPick[]) => list.length > 0 ? (
    <Animated.View entering={FadeInDown.duration(260).delay(80)}>
      <SectionHeader title={title} subtitle={subtitle} style={styles.section} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelf}>
        {list.map((pick) => <DishCard key={pick.item.id} pick={pick} onPress={() => openDish(pick)} />)}
      </ScrollView>
    </Animated.View>
  ) : null;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={colors.orange} colors={[colors.orange]} />}
      >
        <View style={styles.topRow}>
          <PressableScale
            onPress={() => router.push('/address')}
            accessibilityRole="button"
            accessibilityLabel={defaultAddress
              ? `Delivering to ${addressDisplayName(defaultAddress)}. Change address`
              : 'Set your delivery address'}
            style={styles.addressBtn}
          >
            <Text style={styles.addressHint}>Deliver to</Text>
            <View style={styles.addressRow}>
              <Text style={styles.addressText} numberOfLines={1}>
                {defaultAddress ? addressDisplayName(defaultAddress) : 'Add your address'}
              </Text>
              <Icon name="chevron-down" size={18} color={colors.navy} />
            </View>
          </PressableScale>
          <PressableScale onPress={() => router.push('/(tabs)/settings')} hitSlop={8}
            accessibilityRole="button" accessibilityLabel="Account">
            <Avatar firstName={user?.firstName} lastName={user?.lastName} size={42} />
          </PressableScale>
        </View>

        <DisplayText size={40} weight="black" style={styles.greeting}>{greeting}</DisplayText>

        <View style={styles.searchBar}>
          <Icon name="search" size={19} color={colors.navy} />
          <TextInput
            placeholder={single ? `Search ${single.name}'s menu` : 'Search dishes or restaurants'}
            placeholderTextColor={colors.textLight}
            value={searchText}
            onChangeText={(t) => { setSearchText(t); if (t) setCategory(null); }}
            style={styles.searchInput}
            returnKeyType="search"
            autoCorrect={false}
            accessibilityLabel="Search dishes or restaurants"
          />
          {searchText ? (
            <Pressable onPress={() => setSearchText('')} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear search">
              <Icon name="close" size={18} color={colors.textLight} />
            </Pressable>
          ) : null}
        </View>

        {needsAddress && !searching ? (
          <Animated.View entering={FadeInDown.duration(260)} style={styles.locateCard}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.locateTitle}>Where should we deliver?</Text>
              <Text style={styles.locateBody}>We'll find your street address for you.</Text>
            </View>
            <PressableScale
              onPress={() => router.push({ pathname: '/address', params: { add: '1', locate: '1' } })}
              accessibilityRole="button"
              accessibilityLabel="Use my current location"
              style={styles.locateButton}
            >
              <Icon name="navigate" size={15} color={colors.offWhite} />
              <Text style={styles.locateButtonText}>Use my location</Text>
            </PressableScale>
          </Animated.View>
        ) : null}

        {offline && !searching ? (
          <Pressable onPress={() => void loadDirectory()} accessibilityRole="button" style={styles.offline}>
            <Text style={styles.offlineText}>Showing saved restaurants while we reconnect. Tap to retry.</Text>
          </Pressable>
        ) : null}

        {showFilters ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            <Chip label="Open now" active={openOnly} onPress={() => setOpenOnly((v) => !v)} />
            <Chip label="30 min or less" active={quickOnly} onPress={() => setQuickOnly((v) => !v)} />
            <Chip label="Free delivery" active={freeOnly} onPress={() => setFreeOnly((v) => !v)} />
          </ScrollView>
        ) : null}

        <View style={{ marginTop: space.xl }}>
          <CategoryRail
            tiles={tiles}
            active={category}
            onSelect={(label) => {
              // With one restaurant a category is a place in its menu, not a filter.
              if (single && label) { openRestaurant(single.id, { category: label }); return; }
              setCategory(label);
              setSearchText('');
            }}
          />
        </View>

        <OrderTrackingStack orders={activeOrders} onDismiss={dismiss} />

        {searching ? (
          <>
            <SectionHeader
              title={query ? `Results for \u201C${query}\u201D` : 'Filtered restaurants'}
              actionLabel="Clear"
              onAction={clearDiscovery}
              style={styles.section}
            />
            {dishResults.length === 0 && restaurantResults.length === 0 ? (
              <View style={{ paddingTop: space.xxl }}>
                <EmptyState icon="search" title="No matches"
                  body={query ? `Nothing matches \u201C${query}\u201D. Try a dish name, like shawarma.` : 'No restaurants match these filters right now.'}
                  actionLabel="Clear search" onAction={clearDiscovery} />
              </View>
            ) : null}
            <View style={styles.grid}>
              {dishResults.map((pick) => (
                <View key={pick.item.id} style={styles.gridCell}>
                  <DishCard pick={pick} onPress={() => openDish(pick)} width="100%" />
                </View>
              ))}
            </View>
          </>
        ) : (
          <>
            {spotlight ? (
              <Animated.View entering={FadeInDown.duration(260)} style={{ marginTop: space.xxl }}>
                <FeaturedBanner restaurant={spotlight} onPress={() => openRestaurant(spotlight.id)} />
              </Animated.View>
            ) : null}
            {shelf('Popular dishes', 'One from every part of the menu', picks)}
            {shelf(`Under $${VALUE_PRICE}`, 'Quick bites and sides', value)}
          </>
        )}

        {restaurantResults.length > 0 && !single ? (
          <>
            <SectionHeader title={searching ? 'Restaurants' : 'All restaurants'} style={styles.section} />
            <View style={styles.cardList}>
              {restaurantResults.map((r, i) => (
                <RestaurantCard key={r.id} restaurant={r} tint={tintKeys[i % tintKeys.length]} onPress={() => openRestaurant(r.id)} />
              ))}
            </View>
          </>
        ) : null}
      </ScrollView>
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
    addressBtn: { flexShrink: 1, gap: 1 },
    addressHint: { fontSize: 12, color: colors.textLight, fontWeight: '500' },
    addressRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    addressText: { color: colors.navy, fontSize: 16, fontWeight: '800', maxWidth: 260, flexShrink: 1 },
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
    chips: { paddingHorizontal: space.lg, gap: space.sm, paddingTop: space.md },
    locateCard: {
      flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md,
      marginHorizontal: space.lg, marginTop: space.lg, padding: space.lg,
      borderRadius: radius.xl, backgroundColor: colors.white, ...elevation('card', colors.shadow),
    },
    locateTitle: { fontSize: 16, fontWeight: '800', color: colors.navy },
    locateBody: { fontSize: 13, lineHeight: 18, color: colors.textLight },
    locateButton: {
      flexDirection: 'row', alignItems: 'center', gap: space.sm, height: 42, paddingHorizontal: space.lg,
      borderRadius: radius.pill, backgroundColor: colors.navy,
    },
    locateButtonText: { fontSize: 14, fontWeight: '700', color: colors.offWhite },
    offline: { marginHorizontal: space.lg, marginTop: space.md },
    offlineText: { fontSize: 13, color: colors.textLight },
    grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: space.sm + 2 },
    gridCell: { width: '50%', padding: 6, paddingBottom: space.md },
    cardList: { paddingHorizontal: space.lg, gap: space.lg },
  });
