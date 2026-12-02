import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { radius, space } from '../../theme/theme';
import { useTheme } from '../../theme/ThemeContext';
import type { IoniconName, Restaurant } from '../../types';
import { RemoteImage } from '../RemoteImage';
import { PressableScale } from '../ui/PressableScale';

interface Props {
  restaurant: Restaurant;
  onPress: () => void;
}

/** Photo-led restaurant card: big hero, delivery time pinned on the photo, essentials underneath. */
export function RestaurantCard({ restaurant, onPress }: Props) {
  const { colors } = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${restaurant.name}, ${restaurant.cuisine}, rated ${restaurant.rating}, ${restaurant.deliveryTime}`}
    >
      <View>
        <RemoteImage
          urlString={restaurant.heroImageURL}
          fallbackIcon={restaurant.heroIcon}
          style={styles.hero}
          borderRadius={radius.xl}
          iconSize={44}
          priority="high"
        />
        <View style={[styles.etaPill, { backgroundColor: colors.white }]}>
          <Ionicons name="time" size={13} color={colors.navy} />
          <Text style={[styles.etaText, { color: colors.navy }]}>{restaurant.deliveryTime}</Text>
        </View>
        <RemoteImage
          urlString={restaurant.logoURL}
          fallbackIcon={restaurant.heroIcon}
          style={[styles.logo, { borderColor: colors.white }]}
          iconSize={18}
          borderRadius={24}
        />
      </View>

      <View style={styles.body}>
        <View style={styles.titleRow}>
          <Text style={[styles.name, { color: colors.navy }]} numberOfLines={1}>
            {restaurant.name}
          </Text>
          <View style={[styles.rating, { backgroundColor: colors.gray100 }]}>
            <Ionicons name="star" size={12} color={colors.star} />
            <Text style={[styles.ratingText, { color: colors.navy }]}>{restaurant.rating}</Text>
          </View>
        </View>
        <Text style={[styles.cuisine, { color: colors.textLight }]} numberOfLines={1}>
          {restaurant.cuisine}
        </Text>
        <View style={styles.metaRow}>
          <Meta icon="location-outline" text={restaurant.distance} />
          <Meta icon="bicycle-outline" text={restaurant.deliveryFee} />
          <Meta icon="chatbubble-ellipses-outline" text={`${restaurant.reviewCount} ratings`} />
        </View>
      </View>
    </PressableScale>
  );
}

function Meta({ icon, text }: { icon: IoniconName; text: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.meta}>
      <Ionicons name={icon} size={13} color={colors.textLight} />
      <Text style={[styles.metaText, { color: colors.textLight }]} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { height: 176, width: '100%' },
  etaPill: {
    position: 'absolute',
    right: 12,
    bottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    height: 28,
    borderRadius: radius.pill,
  },
  etaText: { fontSize: 13, fontWeight: '700' },
  logo: {
    position: 'absolute',
    left: 12,
    bottom: -18,
    width: 48,
    height: 48,
    borderWidth: 3,
  },
  body: { paddingTop: 24, paddingHorizontal: space.xs, gap: 3 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  name: { flex: 1, fontSize: 18, fontWeight: '800' },
  rating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    height: 24,
    borderRadius: radius.pill,
  },
  ratingText: { fontSize: 13, fontWeight: '700' },
  cuisine: { fontSize: 14 },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4, marginTop: 4 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaText: { fontSize: 13 },
});
