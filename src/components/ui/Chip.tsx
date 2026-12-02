import { StyleSheet, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { radius } from '../../theme/theme';
import { useTheme } from '../../theme/ThemeContext';
import type { IoniconName } from '../../types';
import { PressableScale } from './PressableScale';

interface Props {
  label: string;
  active?: boolean;
  icon?: IoniconName;
  /** Secondary line under the label (e.g. the dollar amount on a tip chip). */
  sublabel?: string;
  /** Force the two-line height so a row mixing chips with and without sublabels lines up. */
  tall?: boolean;
  onPress: () => void;
}

/** Filter / choice pill. Active state inverts to solid ink, like Uber Eats' filter row. */
export function Chip({ label, active = false, icon, sublabel, tall, onPress }: Props) {
  const { colors } = useTheme();
  const fg = active ? colors.offWhite : colors.navy;
  return (
    <PressableScale
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      pressedScale={0.95}
      style={[
        styles.chip,
        sublabel || tall ? styles.tall : null,
        {
          backgroundColor: active ? colors.navy : colors.gray100,
        },
      ]}
    >
      {icon ? <Ionicons name={icon} size={15} color={fg} /> : null}
      <Text style={[styles.label, { color: fg }]}>{label}</Text>
      {sublabel ? (
        <Text style={[styles.sub, { color: active ? colors.gray300 : colors.textLight }]}>
          {sublabel}
        </Text>
      ) : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    height: 36,
    borderRadius: radius.pill,
  },
  tall: {
    flexDirection: 'column',
    height: 54,
    gap: 1,
    justifyContent: 'center',
    borderRadius: radius.lg,
    minWidth: 64,
  },
  label: { fontSize: 14, fontWeight: '600' },
  sub: { fontSize: 12, fontWeight: '500' },
});
