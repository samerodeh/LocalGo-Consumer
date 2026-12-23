import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Icon } from '../../src/components/ui/Icon';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radius, space } from '../../src/theme/theme';
import { useTheme, type ThemePalette } from '../../src/theme/ThemeContext';
import { CartNotice } from '../../src/components/CartNotice';
import { DisplayText } from '../../src/components/DisplayText';
import { RemoteImage } from '../../src/components/RemoteImage';
import { IconButton } from '../../src/components/ui/IconButton';
import { ConfirmModal } from '../../src/components/ConfirmModal';
import { restaurantById } from '../../src/data/restaurants';
import { Chip } from '../../src/components/ui/Chip';
import { EmptyState } from '../../src/components/ui/EmptyState';
import { MenuItemRow } from '../../src/components/menu/MenuItemRow';
import { FeaturedItemCard } from '../../src/components/menu/FeaturedItemCard';
import { ItemDetailSheet } from '../../src/components/menu/ItemDetailSheet';
import { FloatingCartBar } from '../../src/components/menu/FloatingCartBar';
import { knownMerchants, merchantListing, publishedMerchants, type PublishedMerchant } from '../../src/lib/merchants';
import { API_URL } from '../../src/lib/api';
import { merchantReviews, type PublicReview } from '../../src/lib/reviews';
import { menuCategoriesForRestaurant, menuItemsForRestaurant } from '../../src/data/menu';
import { refreshLiveMenu } from '../../src/lib/catalog';
import { serverCartEnabled } from '../../src/lib/serverCart';
import { needsChoices, requestText, type ItemRequest } from '../../src/data/itemOptions';
import type { MenuItem } from '../../src/types';
import { useCartStore } from '../../src/store/cartStore';
import { photoFit } from '../../src/components/ui/photoFit';

const HERO = 280;
const HERO_FRAME = 176;

export default function RestaurantMenuScreen() {
  const { id, item: openItem, category: openCategory } =
    useLocalSearchParams<{ id: string; item?: string; category?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'));
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [profile, setProfile] = useState<PublishedMerchant | null | undefined>(
    () => knownMerchants().find((row) => row.id === id));
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const [menuRevision, setMenuRevision] = useState(0);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [menuLoading, setMenuLoading] = useState(false);
  useEffect(() => {
    if (!serverCartEnabled) return;
    let active = true;
    setMenuLoading(menuItemsForRestaurant(id).length === 0);
    void refreshLiveMenu().then(() => {
      if (active) { setMenuRevision((value) => value + 1); setMenuError(null); }
    }).catch(() => { if (active) setMenuError(null); })
      .finally(() => { if (active) setMenuLoading(false); });
    return () => { active = false; };
  }, [id]);
  useEffect(() => {
    let active = true;
    setProfile(knownMerchants().find((row) => row.id === id));
    void publishedMerchants().then((rows) => {
      if (active) {
        setDirectoryError(null);
        setProfile(rows.find((row) => row.id === id) ?? null);
      }
    }).catch((cause) => {
      if (active) {
        // Keep showing the last known listing; checkout has its own checks.
        const known = knownMerchants().find((row) => row.id === id);
        if (known) return;
        setDirectoryError(cause instanceof Error ? cause.message : 'Could not load merchant.');
        setProfile(null);
      }
    });
    return () => { active = false; };
  }, [id]);
  const restaurant = useMemo(() => profile ? merchantListing(profile) : undefined, [profile]);
  const [reviewData, setReviewData] = useState<{
    average_rating: number | null; review_count: number; reviews: PublicReview[];
  } | null>(null);

  useEffect(() => {
    setReviewData(null);
    if (!restaurant) return;
    let active = true;
    void merchantReviews(restaurant.id).then((data) => {
      if (active) setReviewData(data);
    }).catch(() => { if (active) setReviewData(null); });
    return () => { active = false; };
  }, [restaurant?.id]);

  const lines = useCartStore((s) => s.lines);
  const add = useCartStore((s) => s.add);
  const decrement = useCartStore((s) => s.decrement);
  const requests = useCartStore((s) => s.requests);
  const setRequest = useCartStore((s) => s.setRequest);
  const itemCount = useCartStore((s) => s.itemCount());
  const subtotal = useCartStore((s) => s.subtotal());

  // Sold-out items and a paused kitchen, set from the restaurant's tablet.
  const [availability, setAvailability] = useState<{ pausedUntil: string | null; soldOut: string[] }>(
    { pausedUntil: null, soldOut: [] });
  useEffect(() => {
    let active = true;
    setAvailability({ pausedUntil: null, soldOut: [] });
    if (!API_URL) return;
    void fetch(`${API_URL}/v1/merchants/${encodeURIComponent(id)}/availability`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (active && Array.isArray(data?.soldOut)) setAvailability(data); })
      .catch(() => {});
    return () => { active = false; };
  }, [id]);
  const restaurantMenuItems = useMemo(
    () => (restaurant ? menuItemsForRestaurant(restaurant.id)
      .filter((item) => !availability.soldOut.includes(item.id)) : []),
    [restaurant, menuRevision, availability],
  );
  const categories = useMemo(() => (restaurant?.hasMenu ? menuCategoriesForRestaurant(restaurant.id) : []),
    [restaurant, menuRevision]);
  const itemsByCategory = useMemo(() => {
    const map: Record<string, MenuItem[]> = {};
    for (const item of restaurantMenuItems) {
      (map[item.category] ??= []).push(item);
    }
    return map;
  }, [restaurantMenuItems]);
  // The first pictured item of each category: a quick visual tour of the menu.
  const featured = useMemo(
    () =>
      categories
        .map((c) => itemsByCategory[c]?.find((i) => i.imageURL))
        .filter((i): i is MenuItem => Boolean(i))
        .slice(0, 8),
    [categories, itemsByCategory],
  );

  // Sticky category tabs: remember where each section starts so a tab can jump
  // there, and highlight whichever section is under the tabs while scrolling.
  const scrollRef = useRef<ScrollView>(null);
  const tabsRef = useRef<ScrollView>(null);
  const tabsY = useRef(0);
  const sectionY = useRef<Record<string, number>>({});
  const tabX = useRef<Record<string, number>>({});
  // Section onLayout y is relative to the menu container; this holds the
  // container's own offset in the scroll content so the two can be added.
  const menuY = useRef(0);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [stuck, setStuck] = useState(false);
  const [selectedItem, setSelectedItem] = useState<MenuItem | null>(null);
  const [closedNotice, setClosedNotice] = useState(false);
  const TAB_BAR_H = 56 + insets.top + 44;

  const heroCutout = photoFit(restaurant?.heroImageURL ?? null) === 'contain';
  const quantityOf = (itemId: string) => lines.find((l) => l.item.id === itemId)?.quantity ?? 0;
  const isOpen = restaurant?.isOpen ?? false;
  // One order comes from one restaurant, so ask before replacing another's cart.
  const [switching, setSwitching] = useState<{ item: MenuItem; quantity: number; request?: ItemRequest } | null>(null);
  const holdsOtherOrder = useCallback(() => {
    const cart = useCartStore.getState();
    return cart.lines.length > 0 && cart.restaurantID !== null && cart.restaurantID !== id;
  }, [id]);
  const quickAdd = useCallback((item: MenuItem) => {
    if (!isOpen) { setClosedNotice(true); return; }
    // An item with required choices can't be added blind.
    if (needsChoices(item, useCartStore.getState().requests[item.id])) { setSelectedItem(item); return; }
    if (holdsOtherOrder()) { setSwitching({ item, quantity: 1 }); return; }
    add(item, id);
  }, [isOpen, add, id, holdsOtherOrder]);
  const removeOne = useCallback((item: MenuItem) => decrement(item), [decrement]);
  const openDetails = useCallback((item: MenuItem) => setSelectedItem(item), []);
  const saveItem = (item: MenuItem, quantity: number, request: ItemRequest) => {
    if (!isOpen) { setClosedNotice(true); return; }
    if (quantity > 0 && holdsOtherOrder()) {
      // Let the item sheet close before the question opens.
      setTimeout(() => setSwitching({ item, quantity, request }), 350);
      return;
    }
    setRequest(item.id, request);
    if (quantity > 0) add(item, id, quantity);
  };

  // Arrived from a dish or category on Home: go straight to it, once.
  const arrived = useRef(false);
  useEffect(() => {
    if (arrived.current || restaurantMenuItems.length === 0) return;
    arrived.current = true;
    if (openItem) {
      const target = restaurantMenuItems.find((entry) => entry.id === openItem);
      if (target) setSelectedItem(target);
    } else if (openCategory) {
      const timer = setTimeout(() => jumpRef.current(openCategory), 350);
      return () => clearTimeout(timer);
    }
  }, [openItem, openCategory, restaurantMenuItems]);
  const jumpRef = useRef<(category: string) => void>(() => {});
  // Photos download a section or two ahead of the reader, not all at once.
  const [photosThrough, setPhotosThrough] = useState(2);
  const revealPhotos = (index: number) => setPhotosThrough((current) => Math.max(current, index + 2));

  if (profile === undefined) {
    return <View style={[styles.container, styles.centered]}><ActivityIndicator color={colors.orange} /></View>;
  }

  if (!restaurant?.hasMenu) {
    return (
      <View style={[styles.container, styles.centered]}>
        <EmptyState
          icon="storefront-outline"
          title="Restaurant unavailable"
          body={directoryError ?? "This restaurant isn't taking LocalGO orders."}
          actionLabel="Back to Home"
          onAction={goBack}
        />
      </View>
    );
  }

  const goToCart = () => {
    router.dismissTo('/(tabs)/cart');
  };

  const jumpTo = (category: string) => {
    const y = sectionY.current[category];
    if (y === undefined) return;
    setActiveCategory(category);
    revealPhotos(categories.indexOf(category));
    scrollRef.current?.scrollTo({ y: Math.max(0, y - TAB_BAR_H + 8), animated: true });
  };

  jumpRef.current = jumpTo;

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    const nowStuck = y >= tabsY.current - 1;
    if (nowStuck !== stuck) setStuck(nowStuck);
    let current: string | null = null;
    for (const c of categories) {
      const top = sectionY.current[c];
      if (top !== undefined && y + TAB_BAR_H >= top) current = c;
    }
    if (current !== activeCategory) {
      setActiveCategory(current);
      if (current) revealPhotos(categories.indexOf(current));
      if (current && tabX.current[current] !== undefined) {
        tabsRef.current?.scrollTo({
          x: Math.max(0, tabX.current[current] - space.lg),
          animated: true,
        });
      }
    }
  };

  const feeAmount = restaurant.deliveryFee.replace(/\s*delivery fee/i, '');

  return (
    <View style={styles.container}>
      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        stickyHeaderIndices={restaurant.hasMenu ? [2] : undefined}
        onScroll={onScroll}
        scrollEventThrottle={32}
        contentContainerStyle={{ paddingBottom: itemCount > 0 ? 120 : space.xxxl }}
      >
        {/* 0 — Hero: deep brand header with the dish framed, never stretched */}
        <LinearGradient
          colors={[colors.heroInk, colors.heroInk2]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.hero, { height: HERO + insets.top, paddingTop: insets.top }]}
        >
          <View style={[styles.glow, { backgroundColor: colors.orange }]} />
          <View style={[styles.glowInner, { backgroundColor: colors.orangeLight }]} />
          {heroCutout ? (
            <RemoteImage
              urlString={restaurant.heroImageURL}
              fallbackIcon={restaurant.heroIcon}
              style={styles.heroCutout}
              fit="contain"
              inset={0}
              bare
              iconSize={64}
              priority="high"
            />
          ) : (
            <RemoteImage
              urlString={restaurant.heroImageURL}
              fallbackIcon={restaurant.heroIcon}
              style={[styles.heroFramed, { borderColor: colors.heroInk2 }]}
              borderRadius={HERO_FRAME / 2}
              iconSize={56}
              priority="high"
            />
          )}
          <View style={styles.heroText}>
            <RemoteImage
              urlString={restaurant.logoURL}
              fallbackIcon={restaurant.heroIcon}
              style={styles.logo}
              iconSize={20}
              borderRadius={26}
            />
            <DisplayText
              size={44}
              weight="black"
              color={colors.heroText}
              numberOfLines={2}
              accessibilityRole="header"
            >
              {restaurant.name}
            </DisplayText>
            <Text style={[styles.cuisine, { color: colors.heroMuted }]}>{restaurant.cuisine}</Text>
          </View>
        </LinearGradient>

        {/* 1 — Header sheet */}
        <View style={styles.sheet}>
          <View style={styles.addressRow}>
            <Icon name="location-outline" size={14} color={colors.textLight} />
            <Text style={styles.address} numberOfLines={1}>
              {restaurant.address}
            </Text>
          </View>

          {/* Info strip, DoorDash style */}
          <View style={styles.infoStrip}>
            {reviewData?.average_rating != null ? (
              <>
                <InfoCell
                  top={
                    <View style={styles.inline}>
                      <Icon name="star" size={14} color={colors.star} />
                      <Text style={styles.infoTop}>{reviewData.average_rating.toFixed(1)}</Text>
                    </View>
                  }
                  bottom={`${reviewData.review_count} ratings`}
                  styles={styles}
                />
                <View style={styles.infoDivider} />
              </>
            ) : null}
            <InfoCell
              top={<Text style={styles.infoTop}>{restaurant.deliveryTime}</Text>}
              bottom="Delivery time"
              styles={styles}
            />
            <View style={styles.infoDivider} />
            <InfoCell
              top={<Text style={styles.infoTop}>{feeAmount}</Text>}
              bottom="Delivery fee"
              styles={styles}
            />
          </View>
          <CartNotice />
          {!restaurant.isOpen ? <Text style={{ color: colors.navy, marginTop: space.md, fontWeight: '700' }}>
            Closed right now. You can browse the menu and return during opening hours.
          </Text> : null}
          {availability.pausedUntil ? <Text style={{ color: colors.navy, marginTop: space.md, fontWeight: '700' }}>
            This restaurant has paused orders for now. You can browse and order a little later.
          </Text> : null}
          {closedNotice ? <Text style={{ color: colors.navy, marginTop: space.sm }}>
            Ordering is unavailable while this restaurant is closed.
          </Text> : null}

          {menuLoading ? <ActivityIndicator color={colors.orange} /> : null}
          {menuError ? <Text style={{ color: colors.danger }}>{menuError}</Text> : null}
          {!menuLoading && !menuError && categories.length === 0 ? <Text style={{ color: colors.textLight }}>No items are available right now.</Text> : null}
          {restaurant.hasMenu && featured.length > 0 ? (
            <View style={{ marginTop: space.xxl }}>
              <DisplayText size={24} weight="bold" style={{ marginBottom: space.md }}>
                Featured
              </DisplayText>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginHorizontal: -space.lg }}
                contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.md }}
              >
                {featured.map((item) => (
                  <FeaturedItemCard
                    key={item.id}
                    item={item}
                    quantity={quantityOf(item.id)}
                    onAdd={() => quickAdd(item)}
                    onRemove={() => decrement(item)}
                    onOpen={() => setSelectedItem(item)}
                  />
                ))}
              </ScrollView>
            </View>
          ) : null}
        </View>

        {/* 2 — Sticky category tabs (+ compact title once stuck) */}
        {restaurant.hasMenu ? (
          <View
            onLayout={(e: LayoutChangeEvent) => {
              tabsY.current = e.nativeEvent.layout.y;
            }}
            style={[
              styles.tabsWrap,
              stuck && { paddingTop: insets.top, borderBottomColor: colors.gray200 },
            ]}
          >
            {stuck ? (
              <View style={styles.compactHeader}>
                <IconButton
                  icon="chevron-back"
                  variant="plain"
                  accessibilityLabel="Back"
                  onPress={goBack}
                  size={36}
                />
                <Text style={styles.compactTitle} numberOfLines={1}>
                  {restaurant.name}
                </Text>
                <View style={{ width: 36 }} />
              </View>
            ) : null}
            <ScrollView
              ref={tabsRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.tabs}
            >
              {categories.map((category) => (
                <View
                  key={category}
                  onLayout={(e) => {
                    tabX.current[category] = e.nativeEvent.layout.x;
                  }}
                >
                  <Chip
                    label={category}
                    active={activeCategory === category}
                    onPress={() => jumpTo(category)}
                  />
                </View>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {/* 3 — Menu */}
        {restaurant.hasMenu ? (
          <View
            style={styles.menu}
            onLayout={(e) => {
              // Re-base every section once the container settles.
              const delta = e.nativeEvent.layout.y - menuY.current;
              menuY.current = e.nativeEvent.layout.y;
              for (const k of Object.keys(sectionY.current)) sectionY.current[k] += delta;
            }}
          >
            {categories.map((category, sectionIndex) => (
              <View
                key={category}
                onLayout={(e) => {
                  sectionY.current[category] = e.nativeEvent.layout.y + menuY.current;
                }}
                style={styles.section}
              >
                <DisplayText size={26} weight="bold">
                  {category}
                </DisplayText>
                <Text style={styles.sectionCount}>
                  {itemsByCategory[category]?.length ?? 0} items
                </Text>
                {itemsByCategory[category]?.map((item, i) => (
                  <View
                    key={item.id}
                    style={
                      i > 0
                        ? {
                            borderTopWidth: StyleSheet.hairlineWidth,
                            borderTopColor: colors.gray200,
                          }
                        : null
                    }
                  >
                    <MenuItemRow
                      item={item}
                      quantity={quantityOf(item.id)}
                      request={quantityOf(item.id) > 0 ? requestText(requests[item.id]) : undefined}
                      loadPhoto={sectionIndex <= photosThrough}
                      onAdd={quickAdd}
                      onRemove={removeOne}
                      onOpen={openDetails}
                    />
                  </View>
                ))}
              </View>
            ))}
          </View>
        ) : (
          <View style={{ paddingTop: space.xxxl }}>
            <EmptyState
              icon="restaurant-outline"
              title="Menu coming soon"
              body={`${restaurant.name} isn't taking orders on LocalGO yet. Check back soon.`}
            />
          </View>
        )}
        {API_URL && reviewData ? (
          <View style={{ paddingHorizontal: space.lg, paddingTop: space.xxl, gap: space.md }}>
            <DisplayText size={26} weight="bold">Customer reviews</DisplayText>
            {reviewData.reviews.length === 0 ? (
              <Text style={{ color: colors.textLight }}>No completed-order reviews yet.</Text>
            ) : reviewData.reviews.map((review, index) => (
              <View key={`${review.created_at}-${index}`} style={{
                backgroundColor: colors.white, borderRadius: radius.lg, padding: space.lg, gap: space.sm,
              }}>
                <Text style={{ color: colors.navy, fontWeight: '700' }}>
                  {`${review.rating} out of 5`} · {new Date(review.created_at).toLocaleDateString()}
                </Text>
                {review.comment ? <Text style={{ color: colors.navy }}>{review.comment}</Text> : null}
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>

      {/* Floating back button over the hero (the sticky header takes over once scrolled) */}
      {!stuck ? (
        <View style={[styles.floatingBack, { top: insets.top + space.sm }]}>
          <IconButton
            icon="chevron-back"
            variant="glass"
            accessibilityLabel="Back"
            onPress={goBack}
          />
        </View>
      ) : null}

      {restaurant.hasMenu && itemCount > 0 ? (
        <FloatingCartBar itemCount={itemCount} subtotal={subtotal} onPress={goToCart} />
      ) : null}
      <ItemDetailSheet
        item={selectedItem}
        request={selectedItem ? requests[selectedItem.id] : undefined}
        inCart={selectedItem ? quantityOf(selectedItem.id) : 0}
        onClose={() => setSelectedItem(null)}
        onSave={saveItem}
      />
      <ConfirmModal
        visible={switching !== null}
        title="Start a new order?"
        message={`Your cart has food from ${restaurantById(useCartStore.getState().restaurantID ?? '')?.name ?? 'another restaurant'}. Each order comes from one restaurant, so adding this will empty your cart.`}
        confirmLabel="Start new order"
        cancelLabel="Keep my cart"
        onCancel={() => setSwitching(null)}
        onConfirm={() => {
          if (!switching) return;
          const cart = useCartStore.getState();
          cart.clearRequests();
          cart.clear();
          if (switching.request) setRequest(switching.item.id, switching.request);
          add(switching.item, id, switching.quantity);
          setSwitching(null);
        }}
      />
    </View>
  );
}

function InfoCell({
  top,
  bottom,
  styles,
}: {
  top: React.ReactNode;
  bottom: string;
  styles: ReturnType<typeof makeStyles>;
}) {
  return (
    <View style={styles.infoCell}>
      {top}
      <Text style={styles.infoBottom}>{bottom}</Text>
    </View>
  );
}

const makeStyles = (colors: ThemePalette) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.offWhite },
    centered: { alignItems: 'center', justifyContent: 'center' },
    hero: { overflow: 'hidden' },
    glow: {
      position: 'absolute',
      width: 300,
      height: 300,
      borderRadius: 150,
      right: -90,
      bottom: -40,
      opacity: 0.16,
    },
    glowInner: {
      position: 'absolute',
      width: 200,
      height: 200,
      borderRadius: 100,
      right: -40,
      bottom: 10,
      opacity: 0.2,
    },
    heroCutout: { position: 'absolute', width: 230, height: 230, right: -58, bottom: 34 },
    heroFramed: {
      position: 'absolute',
      width: HERO_FRAME,
      height: HERO_FRAME,
      right: 20,
      bottom: 48,
      borderWidth: 6,
    },
    heroText: {
      position: 'absolute',
      left: space.lg,
      bottom: 48,
      width: '56%',
      gap: 4,
    },
    floatingBack: { position: 'absolute', left: space.lg },
    sheet: {
      marginTop: -28,
      backgroundColor: colors.offWhite,
      borderTopLeftRadius: radius.xxl,
      borderTopRightRadius: radius.xxl,
      paddingHorizontal: space.lg,
      paddingTop: space.xl,
      paddingBottom: space.lg,
    },
    logo: {
      width: 52,
      height: 52,
      borderWidth: 3,
      borderColor: colors.heroText,
      marginBottom: space.sm,
    },
    cuisine: { fontSize: 15, fontWeight: '600' },
    addressRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    address: { fontSize: 13, color: colors.textLight, flexShrink: 1 },
    infoStrip: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: space.lg,
      borderWidth: 1,
      borderColor: colors.gray200,
      borderRadius: radius.lg,
      paddingVertical: space.md,
      backgroundColor: colors.white,
    },
    infoCell: { flex: 1, alignItems: 'center', gap: 2 },
    infoDivider: { width: 1, alignSelf: 'stretch', backgroundColor: colors.gray200 },
    inline: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    infoTop: { fontSize: 16, fontWeight: '800', color: colors.navy },
    infoBottom: { fontSize: 12, color: colors.textLight },
    tabsWrap: {
      backgroundColor: colors.offWhite,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: 'transparent',
    },
    compactHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: space.sm,
      height: 44,
    },
    compactTitle: {
      flex: 1,
      textAlign: 'center',
      fontSize: 16,
      fontWeight: '800',
      color: colors.navy,
    },
    tabs: { paddingHorizontal: space.lg, paddingVertical: 10, gap: space.sm },
    menu: { paddingHorizontal: space.lg, paddingTop: space.sm },
    section: { paddingTop: space.xxl },
    sectionCount: { fontSize: 13, color: colors.textLight, marginTop: 2, marginBottom: space.xs },
  });
