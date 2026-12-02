import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { radius, space } from '../../theme/theme';
import { useTheme } from '../../theme/ThemeContext';
import type { IoniconName } from '../../types';
import { DisplayText } from '../DisplayText';
import { PressableScale } from './PressableScale';

interface Props {
  icon: IoniconName;
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
}

/** Empty screens point at the next thing to do rather than just saying "nothing here". */
export function EmptyState({ icon, title, body, actionLabel, onAction }: Props) {
  const { colors } = useTheme();
  return (
    <View style={styles.wrap}>
      <View style={[styles.badge, { backgroundColor: colors.orangeTint }]}>
        <Ionicons name={icon} size={40} color={colors.orange} />
      </View>
      <DisplayText size={28} weight="bold" style={{ textAlign: 'center' }}>
        {title}
      </DisplayText>
      <Text style={[styles.body, { color: colors.textLight }]}>{body}</Text>
      {actionLabel && onAction ? (
        <PressableScale
          onPress={onAction}
          accessibilityRole="button"
          style={[styles.cta, { backgroundColor: colors.navy }]}
        >
          <Text style={[styles.ctaText, { color: colors.offWhite }]}>{actionLabel}</Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingHorizontal: space.xxxl, gap: space.md },
  badge: {
    width: 96,
    height: 96,
    borderRadius: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: space.sm,
  },
  body: { fontSize: 15, lineHeight: 21, textAlign: 'center', maxWidth: 300 },
  cta: {
    marginTop: space.sm,
    paddingHorizontal: space.xxl,
    height: 48,
    borderRadius: radius.pill,
    justifyContent: 'center',
  },
  ctaText: { fontSize: 15, fontWeight: '700' },
});
