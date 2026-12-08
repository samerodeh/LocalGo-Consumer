import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { radius, space } from '../../theme/theme';
import { useTheme } from '../../theme/ThemeContext';
import type { Restaurant } from '../../types';
import { DisplayText } from '../DisplayText';
import { RemoteImage } from '../RemoteImage';
import { PressableScale } from '../ui/PressableScale';
import { photoFit } from '../ui/photoFit';

interface Props {
  restaurant: Restaurant;
  onPress: () => void;
}

/**
 * Deep-ink banner that spotlights one kitchen, built from its real data
 * (name, delivery time, cuisine) rather than a promotion the backend can't
 * honour. The dish floats off the right edge over an orange glow.
 */
export function FeaturedBanner({ restaurant, onPress }: Props) {
  const { colors } = useTheme();
  const cutout = photoFit(restaurant.heroImageURL) === 'contain';
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={restaurant.isOpen
        ? `${restaurant.name}, delivered in about ${restaurant.deliveryTime}. Open menu`
        : `${restaurant.name}, closed now. Open menu`}
      style={styles.wrap}
    >
      <LinearGradient
        colors={[colors.heroInk, colors.heroInk2]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.card}
      >
        <View style={[styles.glow, { backgroundColor: colors.orange }]} />
        <View style={[styles.glowInner, { backgroundColor: colors.orangeLight }]} />
        <RemoteImage
          urlString={restaurant.heroImageURL}
          fallbackIcon={restaurant.heroIcon}
          style={cutout ? styles.cutout : styles.framed}
          borderRadius={cutout ? 0 : FRAME / 2}
          fit={cutout ? 'contain' : 'cover'}
          inset={0}
          bare={cutout}
          iconSize={56}
          priority="high"
        />
        <View style={styles.content}>
          <View style={styles.etaRow}>
            <Ionicons name="flash" size={13} color={colors.orangeLight} />
            <Text style={[styles.eta, { color: colors.orangeLight }]}>
              {restaurant.isOpen ? `About ${restaurant.deliveryTime} to your door` : 'Closed right now'}
            </Text>
          </View>
          <DisplayText size={40} weight="black" color={colors.heroText} numberOfLines={1}>
            {restaurant.name}
          </DisplayText>
          <Text style={[styles.sub, { color: colors.heroMuted }]} numberOfLines={1}>
            {restaurant.cuisine}
          </Text>
          <View style={[styles.cta, { backgroundColor: colors.orange }]}>
            <Text style={[styles.ctaText, { color: colors.onAccent }]}>See the menu</Text>
            <Ionicons name="arrow-forward" size={15} color={colors.onAccent} />
          </View>
        </View>
      </LinearGradient>
    </PressableScale>
  );
}

const H = 188;
const FRAME = 136;

const styles = StyleSheet.create({
  wrap: { marginHorizontal: space.lg },
  card: { height: H, borderRadius: radius.xxl, overflow: 'hidden' },
  glow: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
    right: -64,
    top: -16,
    opacity: 0.16,
  },
  glowInner: {
    position: 'absolute',
    width: 150,
    height: 150,
    borderRadius: 75,
    right: -28,
    top: 19,
    opacity: 0.18,
  },
  cutout: { position: 'absolute', width: 172, height: 172, right: -42, top: 8 },
  framed: {
    position: 'absolute',
    width: FRAME,
    height: FRAME,
    right: 20,
    top: (H - FRAME) / 2,
  },
  content: { flex: 1, width: '64%', padding: space.xl, justifyContent: 'center', gap: 4 },
  etaRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  eta: { fontSize: 13, fontWeight: '700' },
  sub: { fontSize: 13, lineHeight: 18 },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    paddingHorizontal: 14,
    height: 34,
    borderRadius: radius.pill,
    marginTop: 6,
  },
  ctaText: { fontSize: 14, fontWeight: '700' },
});
