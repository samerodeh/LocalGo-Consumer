import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../src/theme/ThemeContext';
import { radius, space } from '../src/theme/theme';
import { listStaffCases, transitionSupportCase, type StaffCase } from '../src/lib/support';

export default function SupportDeskScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const [cases, setCases] = useState<StaffCase[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [working, setWorking] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try { setCases(await listStaffCases()); setError(null); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load cases.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const transition = async (entry: StaffCase, status: 'in_review' | 'resolved') => {
    const note = notes[entry.id]?.trim() ?? '';
    if (status === 'resolved' && note.length < 10) {
      setError('Add a resolution explanation of at least 10 characters.');
      return;
    }
    setWorking(entry.id);
    setError(null);
    try {
      const updated = await transitionSupportCase(entry.id, status, note);
      setCases((previous) => previous.map((item) => item.id === entry.id ? updated : item));
      setNotes((previous) => ({ ...previous, [entry.id]: '' }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update the case.');
    } finally { setWorking(null); }
  };

  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.offWhite }} edges={['top']}>
    <View style={[styles.header, { borderBottomColor: colors.gray200 }]}>
      <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back" style={styles.back}>
        <Ionicons name="arrow-back" size={24} color={colors.navy} />
      </Pressable>
      <Text style={[styles.heading, { color: colors.navy }]}>Support desk</Text>
    </View>
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={{ color: colors.textLight }}>Review customer requests and record a clear resolution. Refunds require a separate payment decision.</Text>
      {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
      {loading ? <ActivityIndicator color={colors.orange} /> : cases.length === 0 ?
        <Text style={{ color: colors.textLight }}>No cases to show.</Text> : cases.map((entry) =>
        <View key={entry.id} style={[styles.card, { backgroundColor: colors.white, borderColor: colors.gray200 }]}>
          <View style={styles.top}>
            <Text style={{ color: colors.navy, fontWeight: '800' }}>{entry.category.replace('_', ' ')}</Text>
            <Text style={{ color: colors.orange, fontWeight: '700' }}>{entry.status.replace('_', ' ')}</Text>
          </View>
          <Text style={{ color: colors.textLight }}>{new Date(entry.created_at).toLocaleDateString()}</Text>
          {entry.order_id ? <Text style={{ color: colors.textLight }}>Order {entry.order_id.slice(0, 8)}</Text> : null}
          <Text style={{ color: colors.navy }}>{entry.message}</Text>
          {entry.resolution_note ? <Text style={{ color: colors.navy }}>Resolution: {entry.resolution_note}</Text> : null}
          {entry.status !== 'resolved' ? <>
            <TextInput multiline maxLength={2000} value={notes[entry.id] ?? ''}
              onChangeText={(value) => setNotes((previous) => ({ ...previous, [entry.id]: value }))}
              accessibilityLabel={`Staff note for case ${entry.id.slice(0, 8)}`}
              placeholder="Resolution explanation (required to resolve)" placeholderTextColor={colors.textLight}
              style={[styles.input, { borderColor: colors.gray300, color: colors.navy }]} />
            <View style={styles.actions}>
              {entry.status === 'open' ? <Pressable disabled={working !== null}
                onPress={() => void transition(entry, 'in_review')} style={styles.action} accessibilityRole="button">
                <Text style={{ color: colors.navy, fontWeight: '700' }}>Start review</Text>
              </Pressable> : null}
              <Pressable disabled={working !== null} onPress={() => void transition(entry, 'resolved')}
                style={[styles.action, { backgroundColor: colors.orange }]} accessibilityRole="button">
                <Text style={{ color: colors.white, fontWeight: '700' }}>Resolve</Text>
              </Pressable>
            </View>
          </> : null}
        </View>)}
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, paddingHorizontal: space.lg, height: 58, gap: space.md },
  back: { minWidth: 44, minHeight: 44, justifyContent: 'center' },
  heading: { fontSize: 22, fontWeight: '800' },
  content: { padding: space.lg, gap: space.md, paddingBottom: space.xxl },
  card: { borderWidth: 1, borderRadius: radius.lg, padding: space.md, gap: space.sm },
  top: { flexDirection: 'row', justifyContent: 'space-between', gap: space.sm },
  input: { borderWidth: 1, borderRadius: radius.md, minHeight: 70, padding: space.md, textAlignVertical: 'top' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm },
  action: { minHeight: 44, borderRadius: radius.md, paddingHorizontal: space.md, justifyContent: 'center' },
});
