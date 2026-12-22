import { useEffect, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Icon } from '../../src/components/ui/Icon';
import { DisplayText } from '../../src/components/DisplayText';
import { EmptyState } from '../../src/components/ui/EmptyState';
import { useTheme } from '../../src/theme/ThemeContext';
import { radius, space } from '../../src/theme/theme';
import { publishedMerchants, type PublishedMerchant } from '../../src/lib/merchants';

export default function MerchantProfileScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const [merchant, setMerchant] = useState<PublishedMerchant | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void publishedMerchants().then((rows) => {
      if (active) setMerchant(rows.find((row) => row.id === id) ?? null);
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Could not load merchant.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id]);

  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.offWhite }} edges={['top']}>
    <View style={{ height: 58, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg }}>
      <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back"
        style={{ minWidth: 44, minHeight: 44, justifyContent: 'center' }}>
        <Icon name="arrow-back" size={24} color={colors.navy} />
      </Pressable>
      <Text style={{ color: colors.navy, fontSize: 19, fontWeight: '800' }}>Merchant</Text>
    </View>
    {loading ? <ActivityIndicator color={colors.orange} style={{ marginTop: space.xxl }} /> : error || !merchant ?
      <EmptyState icon="storefront-outline" title="Merchant unavailable"
        body={error ?? 'This merchant is not published on LocalGO.'}
        actionLabel="Back" onAction={() => router.back()} /> :
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg }}>
        <View style={{ backgroundColor: colors.white, borderRadius: radius.xl, padding: space.xl, gap: space.md }}>
          <DisplayText size={38} weight="black">{merchant.name}</DisplayText>
          <Text style={{ color: colors.textLight }}>{merchant.cuisine || merchant.merchant_type}</Text>
          <Text style={{ color: colors.navy }}>{merchant.address}</Text>
          {merchant.local_business_opt_in ? <Text style={{ color: colors.orange, fontWeight: '700' }}>
            Local business on LocalGO</Text> : null}
        </View>
        {merchant.opening_hours ? <View style={{ backgroundColor: colors.white, borderRadius: radius.xl,
          padding: space.xl, gap: space.sm }}>
          <Text style={{ color: colors.navy, fontWeight: '800', fontSize: 17 }}>Hours</Text>
          {Object.entries(merchant.opening_hours).map(([day, windows]) =>
            <Text key={day} style={{ color: colors.navy }}>
              {day.toUpperCase()}: {windows.length ? windows.map((window) => `${window.open}–${window.close}`).join(', ') : 'Closed'}
            </Text>)}
        </View> : null}
        <Text style={{ color: colors.textLight }}>Ordering from this merchant is coming soon.</Text>
      </ScrollView>}
  </SafeAreaView>;
}
