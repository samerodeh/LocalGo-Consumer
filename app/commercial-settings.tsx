import { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { GradientButton } from '../src/components/GradientButton';
import { useTheme } from '../src/theme/ThemeContext';
import { radius, space } from '../src/theme/theme';
import { getDraftCommercialSettings, saveDraftCommercialSettings, type DraftCommercialSettings } from '../src/lib/commercial';

type EditableKey = Exclude<keyof DraftCommercialSettings, 'publication_status' | 'updated_at'>;
const FIELDS: { key: EditableKey; label: string; help: string }[] = [
  { key: 'points_per_cad', label: 'Points earned per CAD', help: 'Future reward accrual rate' },
  { key: 'point_value_cents', label: 'Value of one point (cents)', help: 'Future redemption value' },
  { key: 'referral_inviter_points', label: 'Inviter points', help: 'Future referral reward' },
  { key: 'referral_invitee_points', label: 'Invitee points', help: 'Future referral reward' },
  { key: 'plus_monthly_cents', label: 'Plus monthly price (cents)', help: 'Draft subscription price' },
  { key: 'plus_delivery_discount_cents', label: 'Plus delivery discount (cents)', help: 'Draft benefit per eligible order' },
];

export default function CommercialSettingsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const [values, setValues] = useState<Record<EditableKey, string> | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    void getDraftCommercialSettings().then((data) => {
      if (active) setValues(Object.fromEntries(FIELDS.map(({ key }) => [key, String(data[key])])) as Record<EditableKey, string>);
    }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Could not load settings.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const save = async () => {
    if (!values || saving) return;
    const parsed = Object.fromEntries(FIELDS.map(({ key }) => [key, Number(values[key])])) as Record<EditableKey, number>;
    if (Object.values(parsed).some((number) => !Number.isFinite(number) || number < 0) ||
        FIELDS.some(({ key }) => key !== 'points_per_cad' && !Number.isInteger(parsed[key]))) {
      setError('Enter nonnegative numbers; cent and point values must be whole numbers.');
      return;
    }
    setSaving(true);
    setError(null);
    try { await saveDraftCommercialSettings(parsed); setSaved(true); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not save settings.'); }
    finally { setSaving(false); }
  };

  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.offWhite }} edges={['top']}>
    <View style={[styles.header, { borderBottomColor: colors.gray200 }]}>
      <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back" style={styles.back}>
        <Ionicons name="arrow-back" size={24} color={colors.navy} />
      </Pressable>
      <Text style={[styles.heading, { color: colors.navy }]}>Business settings</Text>
    </View>
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={{ color: colors.textLight }}>Draft only. Saving these values does not start rewards, referrals, or Plus billing.</Text>
      {loading ? <ActivityIndicator color={colors.orange} /> : values ? <>
        {FIELDS.map(({ key, label, help }) => <View key={key} style={styles.field}>
          <Text style={{ color: colors.navy, fontWeight: '700' }}>{label}</Text>
          <Text style={{ color: colors.textLight }}>{help}</Text>
          <TextInput value={values[key]} onChangeText={(value) => { setValues((old) => old ? { ...old, [key]: value } : old); setSaved(false); }}
            keyboardType="decimal-pad" accessibilityLabel={label}
            style={[styles.input, { color: colors.navy, backgroundColor: colors.white, borderColor: colors.gray300 }]} />
        </View>)}
        <GradientButton title="Save draft values" onPress={() => void save()} loading={saving} disabled={saving} />
        {saved ? <Text style={{ color: colors.navy }}>Draft values saved.</Text> : null}
      </> : null}
      {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, paddingHorizontal: space.lg, height: 58, gap: space.md },
  back: { minWidth: 44, minHeight: 44, justifyContent: 'center' },
  heading: { fontSize: 22, fontWeight: '800' },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl },
  field: { gap: space.xs },
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space.md },
});
