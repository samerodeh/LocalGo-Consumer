import { useCallback, useEffect, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { radius, space } from '../../src/theme/theme';
import { useTheme } from '../../src/theme/ThemeContext';
import { myMerchantProducts, saveMerchantProduct, type ManagedProduct, type ProductEdit } from '../../src/lib/merchants';

type Draft = { name: string; category: string; description: string; dollars: string;
  available: boolean; image_url: string };
const draftOf = (product?: ManagedProduct): Draft => ({ name: product?.name ?? '',
  category: product?.category ?? '', description: product?.description ?? '',
  dollars: product ? (product.price_cents / 100).toFixed(2) : '',
  available: product?.available ?? true, image_url: product?.image_url ?? '' });

export default function MerchantMenuScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const [products, setProducts] = useState<ManagedProduct[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true); setError(null);
    try {
      const rows = await myMerchantProducts(id);
      setProducts(rows);
      setDrafts(Object.fromEntries(rows.map((row) => [row.id, draftOf(row)])));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load menu.'); }
    finally { setLoading(false); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);
  const update = (key: string, change: Partial<Draft>) =>
    setDrafts((old) => ({ ...old, [key]: { ...(old[key] ?? draftOf()), ...change } }));
  const save = async (key: string) => {
    const draft = drafts[key];
    if (!draft || !id || busy) return;
    if (!/^\d{1,4}(\.\d{1,2})?$/.test(draft.dollars.trim())) {
      setError('Enter a price in dollars, for example 12.50.'); return;
    }
    const [whole, fraction = ''] = draft.dollars.trim().split('.');
    const price_cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
    if (!draft.name.trim() || !draft.category.trim() || price_cents < 1 || price_cents > 100000) {
      setError('Enter a name, category, and price from $0.01 to $1,000.'); return;
    }
    const edit: ProductEdit = { name: draft.name.trim(), category: draft.category.trim(),
      description: draft.description.trim(), price_cents, available: draft.available,
      image_url: draft.image_url.trim() || null };
    setBusy(key); setError(null); setNotice(null);
    try {
      const saved = await saveMerchantProduct(id, edit, key === 'new' ? undefined : key);
      setProducts((old) => key === 'new' ? [...old, saved] : old.map((row) => row.id === key ? saved : row));
      setDrafts((old) => ({ ...old, [saved.id]: draftOf(saved) }));
      if (key === 'new') setCreating(false);
      setNotice(`${saved.name} saved. Customers will see the current menu on refresh.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save product.'); }
    finally { setBusy(null); }
  };
  const input = { borderWidth: 1, borderColor: colors.gray300, borderRadius: radius.md,
    color: colors.navy, backgroundColor: colors.white, minHeight: 44, paddingHorizontal: space.md };
  const renderDraft = (key: string, label: string) => {
    const draft = drafts[key] ?? draftOf();
    return <View key={key} style={{ padding: space.md, borderRadius: radius.md,
      backgroundColor: colors.white, gap: space.sm }}>
      <Text style={{ color: colors.navy, fontWeight: '700', fontSize: 17 }}>{label}</Text>
      <TextInput accessibilityLabel={`${label} name`} placeholder="Product name" value={draft.name}
        onChangeText={(name) => update(key, { name })} style={input} maxLength={120} />
      <TextInput accessibilityLabel={`${label} category`} placeholder="Category" value={draft.category}
        onChangeText={(category) => update(key, { category })} style={input} maxLength={80} />
      <TextInput accessibilityLabel={`${label} description`} placeholder="Description" value={draft.description}
        onChangeText={(description) => update(key, { description })} style={input} maxLength={1000} />
      <TextInput accessibilityLabel={`${label} price in dollars`} placeholder="Price in CAD, e.g. 12.50"
        keyboardType="decimal-pad" value={draft.dollars} onChangeText={(dollars) => update(key, { dollars })} style={input} />
      <TextInput accessibilityLabel={`${label} photo URL`} placeholder="HTTPS photo URL (optional)"
        value={draft.image_url} onChangeText={(image_url) => update(key, { image_url })} style={input} maxLength={1000} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ color: colors.navy }}>Available for ordering</Text>
        <Switch value={draft.available} onValueChange={(available) => update(key, { available })} />
      </View>
      <Pressable accessibilityRole="button" disabled={busy !== null} onPress={() => void save(key)}
        style={{ backgroundColor: colors.orange, borderRadius: radius.md, padding: space.md, alignItems: 'center' }}>
        <Text style={{ color: colors.white, fontWeight: '700' }}>{busy === key ? 'Saving…' : 'Save product'}</Text>
      </Pressable>
    </View>;
  };
  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.offWhite }} edges={['top']}>
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: space.xxl }}>
      <Pressable onPress={() => router.back()} accessibilityRole="button"><Text style={{ color: colors.orange }}>← Back</Text></Pressable>
      <Text style={{ color: colors.navy, fontSize: 28, fontWeight: '800' }}>Menu and prices</Text>
      <Text style={{ color: colors.textLight }}>Update prices, descriptions and availability. An unavailable item cannot enter checkout.</Text>
      {loading ? <ActivityIndicator color={colors.orange} /> : null}
      {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
      {notice ? <Text style={{ color: colors.navy }}>{notice}</Text> : null}
      {!loading && products.map((product) => renderDraft(product.id, product.name))}
      {!loading && creating ? renderDraft('new', 'New product') : null}
      {!loading && !creating ? <Pressable onPress={() => { setCreating(true); update('new', draftOf()); }}
        accessibilityRole="button" style={{ padding: space.md, alignItems: 'center' }}>
        <Text style={{ color: colors.orange, fontWeight: '700' }}>+ Add product</Text>
      </Pressable> : null}
    </ScrollView>
  </SafeAreaView>;
}
