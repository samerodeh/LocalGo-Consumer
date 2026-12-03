import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { space, tintKeys } from '../../theme/theme';
import { useTheme } from '../../theme/ThemeContext';
import { RemoteImage } from '../RemoteImage';
import { PressableScale } from '../ui/PressableScale';
import { photoFit } from '../ui/photoFit';
import type { CategoryTile } from './discovery';

interface Props {
  tiles: CategoryTile[];
  active: string | null;
  onSelect: (label: string | null) => void;
}

/** Uber Eats-style horizontal rail of round food photos. Tapping one filters Home; tapping it again clears. */
export function CategoryRail({ tiles, active, onSelect }: Props) {
  const { colors } = useTheme();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.rail}
    >
      {tiles.map((tile, i) => {
        const cutout = photoFit(tile.imageURL, tile.label) === 'contain';
        const selected = active?.toLowerCase() === tile.label.toLowerCase();
        return (
          <PressableScale
            key={tile.label}
            onPress={() => onSelect(selected ? null : tile.label)}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={`${tile.label} category`}
            pressedScale={0.94}
            style={styles.tile}
          >
            <View style={[styles.ring, { borderColor: selected ? colors.orange : 'transparent' }]}>
              <View
                style={[styles.plate, { backgroundColor: colors[tintKeys[i % tintKeys.length]] }]}
              >
                <RemoteImage
                  urlString={tile.imageURL}
                  fallbackIcon={tile.icon}
                  style={cutout ? styles.cutout : styles.photo}
                  borderRadius={cutout ? 0 : 32}
                  fit={cutout ? 'contain' : 'cover'}
                  inset={0}
                  bare={cutout}
                  iconSize={24}
                />
              </View>
            </View>
            <Text
              numberOfLines={2}
              style={[
                styles.label,
                { color: selected ? colors.navy : colors.textLight },
                selected && styles.labelActive,
              ]}
            >
              {tile.label}
            </Text>
          </PressableScale>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  rail: { paddingHorizontal: space.lg, gap: space.md },
  tile: { width: 76, alignItems: 'center', gap: 6 },
  ring: { padding: 3, borderRadius: 40, borderWidth: 2 },
  plate: {
    width: 66,
    height: 66,
    borderRadius: 33,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  photo: { width: 66, height: 66 },
  cutout: { width: 54, height: 54 },
  label: { fontSize: 12, fontWeight: '600', textAlign: 'center', lineHeight: 15 },
  labelActive: { fontWeight: '800' },
});
