import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { elevation, radius, space } from '../src/theme/theme';
import { useTheme, type ThemePalette } from '../src/theme/ThemeContext';
import { DisplayText } from '../src/components/DisplayText';
import { GradientButton } from '../src/components/GradientButton';
import { Icon } from '../src/components/ui/Icon';
import { IconButton } from '../src/components/ui/IconButton';
import { notificationStatus, registerForPushNotifications, type PushStatus } from '../src/lib/notifications';

const UPDATES = [
  'A driver accepted your order',
  'Your order was picked up',
  'Your driver is almost there',
  'Your driver is at the door',
  'New messages from your driver',
];

export default function NotificationsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [working, setWorking] = useState(false);
  const refresh = useCallback(() => { void notificationStatus().then(setStatus); }, []);

  // Re-check after a trip to the phone's Settings.
  useEffect(() => {
    refresh();
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') refresh(); });
    return () => subscription.remove();
  }, [refresh]);

  const turnOn = async () => {
    if (status === 'blocked') { await Linking.openSettings(); return; }
    setWorking(true);
    await registerForPushNotifications();
    refresh();
    setWorking(false);
  };
  const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/settings'));

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <DisplayText size={32} weight="black" accessibilityRole="header">Notifications</DisplayText>
        <IconButton icon="close" accessibilityLabel="Close" onPress={close} />
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.lead}>
          {status === 'on' ? "Order updates are on. We'll let you know when:" : "Turn on order updates and we'll let you know when:"}
        </Text>
        <View style={styles.card}>
          {UPDATES.map((update, i) => (
            <View key={update} style={[styles.row, i > 0 && styles.divider]}>
              <Icon name="checkmark" size={18} color={status === 'on' ? colors.success : colors.gray400} />
              <Text style={styles.rowText}>{update}</Text>
            </View>
          ))}
        </View>
        {status === 'unsupported' ? (
          <Text style={styles.hint}>Alerts work in the LocalGO phone app. On the web, keep the order page open to follow your delivery.</Text>
        ) : status === 'on' ? (
          Platform.OS === 'web' ? null : <GradientButton title="Manage in Settings" onPress={() => void Linking.openSettings()} />
        ) : status ? (
          <GradientButton title={status === 'blocked' ? 'Turn on in Settings' : 'Turn on order updates'} loading={working} onPress={() => void turnOn()} />
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const makeStyles = (colors: ThemePalette) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.offWhite },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg, paddingVertical: space.md },
  body: { padding: space.lg, gap: space.lg },
  lead: { fontSize: 16, lineHeight: 23, color: colors.navy },
  card: { backgroundColor: colors.white, borderRadius: radius.xl, paddingHorizontal: space.lg, ...elevation('card', colors.shadow) },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.gray200 },
  rowText: { flex: 1, fontSize: 15, color: colors.navy },
  hint: { fontSize: 14, lineHeight: 20, color: colors.textLight },
});
