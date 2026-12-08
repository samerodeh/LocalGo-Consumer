import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { elevation, radius, space, type tintKeys } from '../../theme/theme';
import { useTheme } from '../../theme/ThemeContext';
import type { IoniconName, Restaurant } from '../../types';
import { RemoteImage } from '../RemoteImage';
import { DisplayText } from '../DisplayText';
import { PressableScale } from '../ui/PressableScale';
import { photoFit } from '../ui/photoFit';

interface Props {
  restaurant: Restaurant;
  onPress: () => void;
  tint?: (typeof tintKeys)[number];
}

/**
 * Poster-style restaurant card. The hero image never gets stretched into a
 * wide banner: a transparent cut-out (Al Taib's pizza) floats large off the
 * right edge, and a real photo sits in a round frame. Name and essentials
 * stay on the left in the brand's condensed type.
 */
export function RestaurantCard({ restaurant, onPress, tint = 'tintPeach' }: Props) {
  const { colors } = useTheme();
  const cutout = photoFit(restaurant.heroImageURL) === 'contain';
  const fee = restaurant.deliveryFee.replace(/\s*delivery fee/i, '');

  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={restaurant.hasMenu && !restaurant.isOpen ? `${restaurant.name}, closed now. Open menu` : restaurant.hasMenu
        ? `${restaurant.name}, ${restaurant.cuisine}, ${restaurant.rating == null ? '' : `rated ${restaurant.rating.toFixed(1)}, `}${restaurant.deliveryTime}, ${fee} delivery`
        : `${restaurant.name}, ${restaurant.cuisine}, ordering coming soon`}
      style={[styles.card, { backgroundColor: colors[tint] }, elevation('card', colors.shadow)]}
    >
      {/* Soft halo behind the dish */}
      <View style={[styles.halo, { backgroundColor: colors.white }]} />

      {cutout ? (
        <RemoteImage
          urlString={restaurant.heroImageURL}
          fallbackIcon={restaurant.heroIcon}
          style={styles.cutout}
          fit="contain"
          inset={0}
          bare
          iconSize={56}
          priority="high"
        />
      ) : (
        <RemoteImage
          urlString={restaurant.heroImageURL}
          fallbackIcon={restaurant.heroIcon}
          style={[styles.framed, { borderColor: colors.white }]}
          borderRadius={FRAME / 2}
          iconSize={40}
          priority="high"
        />
      )}

      <View style={styles.content}>
        <View style={styles.topRow}>
          <RemoteImage
            urlString={restaurant.logoURL}
            fallbackIcon={restaurant.heroIcon}
            style={[styles.logo, { borderColor: colors.white }]}
            borderRadius={18}
            iconSize={16}
          />
          <View style={[styles.pill, { backgroundColor: colors.navy }]}>
            <Ionicons name="time" size={12} color={colors.offWhite} />
            <Text style={[styles.pillText, { color: colors.offWhite }]}>
              {restaurant.hasMenu ? restaurant.isOpen ? restaurant.deliveryTime : 'Closed' : 'Coming soon'}
            </Text>
          </View>
        </View>

        <View>
          <DisplayText size={30} weight="black" numberOfLines={2}>
            {restaurant.name}
          </DisplayText>
          <Text style={[styles.cuisine, { color: colors.navyMid }]} numberOfLines={1}>
            {restaurant.cuisine}
          </Text>
        </View>

        <View style={styles.metaRow}>
          {restaurant.rating != null ? (
            <Meta icon="star" iconColor={colors.star} text={restaurant.rating.toFixed(1)} />
          ) : null}
          {restaurant.hasMenu ? <Meta icon="bicycle" text={fee} /> : null}
        </View>
      </View>
    </PressableScale>
  );
}

function Meta({ icon, text, iconColor }: { icon: IoniconName; text: string; iconColor?: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.meta, { backgroundColor: colors.white }]}>
      <Ionicons name={icon} size={12} color={iconColor ?? colors.navy} />
      <Text style={[styles.metaText, { color: colors.navy }]} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

const CARD_H = 196;
const FRAME = 148;

const styles = StyleSheet.create({
  card: { height: CARD_H, borderRadius: radius.xxl, overflow: 'hidden' },
  halo: {
    position: 'absolute',
    width: 250,
    height: 250,
    borderRadius: 125,
    right: -70,
    top: -27,
    opacity: 0.55,
  },
  cutout: { position: 'absolute', width: 210, height: 210, right: -46, top: -7 },
  framed: {
    position: 'absolute',
    width: FRAME,
    height: FRAME,
    right: 18,
    top: (CARD_H - FRAME) / 2,
    borderWidth: 5,
  },
  content: {
    flex: 1,
    width: '60%',
    padding: space.lg,
    justifyContent: 'space-between',
  },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  logo: { width: 36, height: 36, borderWidth: 2 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    height: 24,
    borderRadius: radius.pill,
  },
  pillText: { fontSize: 12, fontWeight: '700' },
  cuisine: { fontSize: 14, fontWeight: '600', marginTop: 2 },
  metaRow: { flexDirection: 'row', gap: 6 },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    height: 24,
    borderRadius: radius.pill,
  },
  metaText: { fontSize: 12, fontWeight: '700' },
});
