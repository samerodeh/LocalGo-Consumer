import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { space } from '../../theme/theme';
import { useTheme } from '../../theme/ThemeContext';
import { DisplayText } from '../DisplayText';

interface Props {
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
}

/** Condensed section title with an optional trailing text action ("See all"). */
export function SectionHeader({ title, subtitle, actionLabel, onAction, style }: Props) {
  const { colors } = useTheme();
  return (
    <View style={[styles.row, style]}>
      <View style={{ flex: 1 }}>
        <DisplayText size={24} weight="bold" accessibilityRole="header">
          {title}
        </DisplayText>
        {subtitle ? (
          <Text style={[styles.sub, { color: colors.textLight }]}>{subtitle}</Text>
        ) : null}
      </View>
      {actionLabel && onAction ? (
        <Pressable onPress={onAction} hitSlop={8} accessibilityRole="button">
          <Text style={[styles.action, { color: colors.orange }]}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: space.lg,
    gap: space.md,
  },
  sub: { fontSize: 13, marginTop: 2 },
  action: { fontSize: 14, fontWeight: '700', paddingBottom: 2 },
});
