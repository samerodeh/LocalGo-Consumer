import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { space } from '../../theme/theme';
import { useTheme } from '../../theme/ThemeContext';
import { RemoteImage } from '../RemoteImage';
import { PressableScale } from '../ui/PressableScale';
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
      {tiles.map((tile) => {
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
            <View
              style={[
                styles.ring,
                { borderColor: selected ? colors.orange : 'transparent' },
              ]}
            >
              <RemoteImage
                urlString={tile.imageURL}
                fallbackIcon={tile.icon}
                style={styles.photo}
                borderRadius={32}
                iconSize={24}
              />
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
  photo: { width: 64, height: 64 },
  label: { fontSize: 12, fontWeight: '600', textAlign: 'center', lineHeight: 15 },
  labelActive: { fontWeight: '800' },
});
