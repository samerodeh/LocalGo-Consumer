import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { elevation, radius, space } from '../src/theme/theme';
import { useTheme, type ThemePalette } from '../src/theme/ThemeContext';
import { DisplayText } from '../src/components/DisplayText';
import { GradientButton } from '../src/components/GradientButton';
import { Icon } from '../src/components/ui/Icon';
import { IconButton } from '../src/components/ui/IconButton';
import { useCartStore } from '../src/store/cartStore';
import type { IoniconName } from '../src/types';

const POINTS: { icon: IoniconName; title: string; body: string }[] = [
  { icon: 'card-outline', title: 'Pay by card at checkout', body: "You enter your card on Stripe's secure form when you place an order." },
  { icon: 'lock-closed-outline', title: 'We never see your card', body: "LocalGO doesn't receive or keep your card number." },
  { icon: 'document-text-outline', title: 'One clear total', body: 'Food, delivery and tip are shown before you pay. Every receipt stays under Orders.' },
];

/**
 * How paying works. There is deliberately no card form here: cards are only
 * ever typed into Stripe's own sheet, and a form that saved nothing usable
 * asked customers for card details for no reason.
 */
export default function PaymentScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const hasCart = useCartStore((s) => s.lines.length > 0);
  const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/settings'));

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <DisplayText size={32} weight="black" accessibilityRole="header">Payment</DisplayText>
        <IconButton icon="close" accessibilityLabel="Close" onPress={close} />
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.card}>
          {POINTS.map((point, i) => (
            <View key={point.title} style={[styles.row, i > 0 && styles.divider]}>
              <Icon name={point.icon} size={20} color={colors.navy} style={{ marginTop: 2 }} />
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={styles.title}>{point.title}</Text>
                <Text style={styles.text}>{point.body}</Text>
              </View>
            </View>
          ))}
        </View>
        <GradientButton title={hasCart ? 'Go to checkout' : 'Browse the menu'}
          onPress={() => router.dismissTo(hasCart ? '/(tabs)/cart' : '/(tabs)')} />
      </ScrollView>
    </SafeAreaView>
  );
}

const makeStyles = (colors: ThemePalette) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.offWhite },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg, paddingVertical: space.md },
  body: { padding: space.lg, gap: space.xl },
  card: { backgroundColor: colors.white, borderRadius: radius.xl, paddingHorizontal: space.lg, ...elevation('card', colors.shadow) },
  row: { flexDirection: 'row', gap: space.lg, paddingVertical: space.lg },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.gray200 },
  title: { fontSize: 16, fontWeight: '700', color: colors.navy },
  text: { fontSize: 14, lineHeight: 20, color: colors.textLight },
});
