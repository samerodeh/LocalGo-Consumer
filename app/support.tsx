import { useCallback, useEffect, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon } from '../src/components/ui/Icon';
import { GradientButton } from '../src/components/GradientButton';
import { useOrdersStore } from '../src/store/ordersStore';
import { useTheme } from '../src/theme/ThemeContext';
import { radius, space } from '../src/theme/theme';
import { createSupportCase, listSupportCases, type CaseCategory, type SupportCase } from '../src/lib/support';

const CATEGORIES: { key: CaseCategory; label: string }[] = [
  { key: 'delivery', label: 'Delivery problem' },
  { key: 'missing_item', label: 'Missing or wrong item' },
  { key: 'payment', label: 'Payment or refund' },
  { key: 'other', label: 'Something else' },
];

export default function SupportScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ orderId?: string }>();
  const orderId = typeof params.orderId === 'string' ? params.orderId : null;
  const orderNumber = useOrdersStore((s) => s.orders.find((o) => o.id === orderId)?.orderNumber);
  const { colors } = useTheme();
  const [cases, setCases] = useState<SupportCase[]>([]);
  const [category, setCategory] = useState<CaseCategory>('delivery');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const refresh = useCallback(async () => {
    try { setCases(await listSupportCases()); setError(null); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load support cases.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const submit = async () => {
    if (saving || message.trim().length < 10) return;
    setSaving(true);
    setError(null);
    try {
      const created = await createSupportCase({ order_id: orderId, category, message: message.trim() });
      setCases((previous) => [created, ...previous]);
      setMessage('');
      setSuccess(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not send this request.');
    } finally { setSaving(false); }
  };

  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.offWhite }} edges={['top']}>
    <View style={[styles.header, { borderBottomColor: colors.gray200 }]}>
      <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back" style={styles.back}>
        <Icon name="arrow-back" size={24} color={colors.navy} />
      </Pressable>
      <Text style={[styles.heading, { color: colors.navy }]}>Help & support</Text>
    </View>
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={{ color: colors.textLight }}>Tell us what happened. You can check the status of your request here.</Text>
      {orderId ? <Text style={{ color: colors.navy }}>About order {orderNumber ?? orderId.slice(0, 8)}</Text> : null}
      <Text style={[styles.label, { color: colors.navy }]}>What can we help with?</Text>
      <View style={styles.categories}>{CATEGORIES.map((item) => <Pressable key={item.key}
        onPress={() => setCategory(item.key)} accessibilityRole="radio" accessibilityState={{ checked: category === item.key }}
        style={[styles.category, { borderColor: category === item.key ? colors.orange : colors.gray300,
          backgroundColor: colors.white }]}>
        <Text style={{ color: colors.navy, fontWeight: category === item.key ? '700' : '400' }}>{item.label}</Text>
      </Pressable>)}</View>
      <Text style={[styles.label, { color: colors.navy }]}>Describe the problem</Text>
      <TextInput multiline maxLength={2000} value={message} onChangeText={(value) => { setMessage(value); setSuccess(false); }}
        accessibilityLabel="Describe the problem" placeholder="What happened? Include any details that can help us investigate."
        placeholderTextColor={colors.textLight} style={[styles.input, { color: colors.navy,
          borderColor: colors.gray300, backgroundColor: colors.white }]} />
      <GradientButton title="Send request" onPress={() => void submit()} loading={saving}
        disabled={saving || message.trim().length < 10} />
      {success ? <Text style={{ color: colors.navy }}>Request sent. Its status appears below.</Text> : null}
      {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
      <View style={styles.caseTop}>
        <Text style={[styles.heading, { color: colors.navy, marginTop: space.xl }]}>Your requests</Text>
        <Pressable onPress={() => void refresh()} accessibilityRole="button" accessibilityLabel="Refresh requests"
          style={styles.refresh}>
          <Text style={{ color: colors.orange, fontWeight: '700' }}>Refresh</Text>
        </Pressable>
      </View>
      {loading ? <ActivityIndicator color={colors.orange} /> : cases.length === 0 ?
        <Text style={{ color: colors.textLight }}>No support requests yet.</Text> :
        cases.map((entry) => <View key={entry.id} style={[styles.caseCard, { backgroundColor: colors.white,
          borderColor: colors.gray200 }]}>
          <View style={styles.caseTop}><Text style={{ color: colors.navy, fontWeight: '700' }}>
            {CATEGORIES.find((item) => item.key === entry.category)?.label ?? 'Request'}</Text>
            <Text style={{ color: colors.orange, fontWeight: '700' }}>
              {entry.status === 'in_review' ? 'In review' : entry.status === 'resolved' ? 'Resolved' : 'Open'}</Text></View>
          <Text style={{ color: colors.textLight }}>{new Date(entry.created_at).toLocaleDateString()}</Text>
          <Text style={{ color: colors.navy }}>{entry.message}</Text>
          {entry.resolution_note ? <Text style={{ color: colors.navy }}>Update: {entry.resolution_note}</Text> : null}
          {entry.refund ? <Text style={{ color: colors.navy }}>
            Refund: {entry.refund.status === 'succeeded' ? 'issued' : entry.refund.status === 'failed' ? 'needs review' : 'processing'}
            {' · '}C${(entry.refund.amount_cents / 100).toFixed(2)}
          </Text> : null}
        </View>)}
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, paddingHorizontal: space.lg, height: 58, gap: space.md },
  back: { minWidth: 44, minHeight: 44, justifyContent: 'center' },
  heading: { fontSize: 22, fontWeight: '800' },
  content: { padding: space.lg, gap: space.md, paddingBottom: space.xxl },
  label: { fontSize: 16, fontWeight: '700', marginTop: space.sm },
  categories: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  category: { borderWidth: 1, borderRadius: radius.lg, minHeight: 44, paddingHorizontal: space.md, justifyContent: 'center' },
  input: { borderWidth: 1, borderRadius: radius.lg, minHeight: 120, padding: space.md, textAlignVertical: 'top' },
  caseCard: { borderWidth: 1, borderRadius: radius.lg, padding: space.md, gap: space.sm },
  caseTop: { flexDirection: 'row', justifyContent: 'space-between', gap: space.sm },
  refresh: { minHeight: 44, paddingHorizontal: space.sm, justifyContent: 'center' },
});
