import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../src/theme/ThemeContext';
import { radius, space } from '../src/theme/theme';
import { adminMerchants, saveAdminMerchant, type ManagedMerchant } from '../src/lib/merchants';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function MerchantAdminScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const [merchants, setMerchants] = useState<ManagedMerchant[]>([]);
  const [owners, setOwners] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const rows = await adminMerchants();
      setMerchants(rows);
      setOwners(Object.fromEntries(rows.map((row) => [row.id, row.owner_id ?? ''])));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load merchants.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const save = async (merchant: ManagedMerchant, status: 'draft' | 'published') => {
    const owner = owners[merchant.id]?.trim() ?? '';
    if (owner && !UUID.test(owner)) { setError('Enter a valid account UUID.'); return; }
    if (status === 'published' && !owner) { setError('Assign an owner before publishing.'); return; }
    setBusy(merchant.id); setError(null); setNotice(null);
    try {
      const saved = await saveAdminMerchant(merchant.id, { owner_id: owner || null, publication_status: status });
      setMerchants((old) => old.map((row) => row.id === saved.id ? saved : row));
      setNotice(`${saved.name}: ${saved.publication_status}.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save merchant.'); }
    finally { setBusy(null); }
  };

  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.offWhite }} edges={['top']}>
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg, paddingBottom: space.xxl }}>
      <Pressable onPress={() => router.back()} accessibilityRole="button"><Text style={{ color: colors.orange }}>← Back</Text></Pressable>
      <Text style={{ fontSize: 28, fontWeight: '800', color: colors.navy }}>Merchant directory</Text>
      <Text style={{ color: colors.textLight }}>Assign the merchant account UUID and publish only after confirming the business listing with its owner.</Text>
      {loading ? <ActivityIndicator color={colors.orange} /> : null}
      {merchants.map((merchant) => <View key={merchant.id}
        style={{ padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.white, gap: space.md }}>
        <Text style={{ fontSize: 20, fontWeight: '800', color: colors.navy }}>{merchant.name}</Text>
        <Text style={{ color: colors.textLight }}>{merchant.address} · {merchant.publication_status}</Text>
        <Text style={{ color: colors.navy }}>Owner account UUID</Text>
        <TextInput value={owners[merchant.id] ?? ''} accessibilityLabel={`${merchant.name} owner account UUID`}
          onChangeText={(value) => setOwners((old) => ({ ...old, [merchant.id]: value }))}
          autoCapitalize="none" placeholder="Account UUID" placeholderTextColor={colors.textLight}
          style={{ borderWidth: 1, borderColor: colors.gray300, borderRadius: radius.md,
            paddingHorizontal: space.md, minHeight: 44, color: colors.navy }} />
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <Pressable disabled={busy !== null} accessibilityRole="button"
            onPress={() => void save(merchant, 'draft')}
            style={{ flex: 1, borderRadius: radius.md, padding: space.md, borderWidth: 1, borderColor: colors.orange, alignItems: 'center' }}>
            <Text style={{ color: colors.orange }}>Save as draft</Text>
          </Pressable>
          <Pressable disabled={busy !== null} accessibilityRole="button"
            onPress={() => void save(merchant, 'published')}
            style={{ flex: 1, borderRadius: radius.md, padding: space.md, backgroundColor: colors.orange, alignItems: 'center' }}>
            <Text style={{ color: colors.white, fontWeight: '700' }}>Publish</Text>
          </Pressable>
        </View>
      </View>)}
      {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
      {notice ? <Text style={{ color: colors.navy }}>{notice}</Text> : null}
    </ScrollView>
  </SafeAreaView>;
}
