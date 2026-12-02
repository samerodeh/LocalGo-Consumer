import { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { accentGradient, elevation, radius, space } from '../src/theme/theme';
import { IconButton } from '../src/components/ui/IconButton';
import { TextField } from '../src/components/ui/TextField';
import { useTheme, type ThemePalette } from '../src/theme/ThemeContext';
import { DisplayText } from '../src/components/DisplayText';
import { GradientButton } from '../src/components/GradientButton';
import { usePaymentStore } from '../src/store/paymentStore';
import {
  detectBrand,
  formatCardNumber,
  formatExpiry,
  validateCard,
  type CardBrand,
} from '../src/lib/cardBrand';

export default function PaymentScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const cards = usePaymentStore((s) => s.cards);
  const addCard = usePaymentStore((s) => s.addCard);
  const setDefault = usePaymentStore((s) => s.setDefault);
  const remove = usePaymentStore((s) => s.remove);

  const [adding, setAdding] = useState(cards.length === 0);
  const [cardholder, setCardholder] = useState('');
  const [number, setNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvv, setCvv] = useState('');
  const [error, setError] = useState<string | null>(null);

  const brand: CardBrand = detectBrand(number.replace(/\D/g, ''));

  const onSave = async () => {
    const check = validateCard({ number, expiry, cvv, cardholder });
    if (!check.valid) {
      setError(check.error ?? 'Please check your card details.');
      return;
    }
    await addCard({ number, expiry, cardholder });
    setCardholder('');
    setNumber('');
    setExpiry('');
    setCvv('');
    setError(null);
    setAdding(false);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <DisplayText size={32} weight="black" accessibilityRole="header">
          Payment methods
        </DisplayText>
        <IconButton icon="close" accessibilityLabel="Close" onPress={() => router.back()} />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: space.xxxl }}
          keyboardShouldPersistTaps="handled"
        >
          {cards.map((card) => (
            <Pressable
              key={card.id}
              style={[styles.cardRow, card.isDefault && styles.cardRowActive]}
              onPress={() => setDefault(card.id)}
              accessibilityRole="radio"
              accessibilityState={{ checked: card.isDefault }}
            >
              <View style={styles.brandChip}>
                <Ionicons name="card" size={18} color={colors.navy} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardBrand}>
                  {card.brand} •••• {card.last4}
                </Text>
                <Text style={styles.cardMeta}>
                  {card.cardholder}, expires {card.expMonth}/{card.expYear}
                </Text>
              </View>
              {card.isDefault ? (
                <View style={styles.defaultPill}>
                  <Text style={styles.defaultPillText}>Default</Text>
                </View>
              ) : null}
              <Pressable
                onPress={() => remove(card.id)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`Delete ${card.brand} ending ${card.last4}`}
              >
                <Ionicons name="trash-outline" size={20} color={colors.gray400} />
              </Pressable>
            </Pressable>
          ))}

          {adding ? (
            <View style={styles.form}>
              {/* Card preview */}
              <LinearGradient
                colors={accentGradient as unknown as [string, string]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.preview}
              >
                <View style={styles.previewTop}>
                  <Ionicons name="card" size={26} color={colors.onAccent} />
                  <Text style={styles.previewBrand}>{brand}</Text>
                </View>
                <Text style={styles.previewNumber}>
                  {formatCardNumber(number) || '•••• •••• •••• ••••'}
                </Text>
                <View style={styles.previewBottom}>
                  <Text style={styles.previewName}>
                    {cardholder.toUpperCase() || 'CARDHOLDER NAME'}
                  </Text>
                  <Text style={styles.previewExp}>{expiry || 'MM/YY'}</Text>
                </View>
              </LinearGradient>

              <TextField
                icon="person-outline"
                placeholder="Cardholder name"
                value={cardholder}
                onChangeText={(t) => {
                  setCardholder(t);
                  if (error) setError(null);
                }}
                autoCapitalize="words"
              />
              <TextField
                icon="card-outline"
                placeholder="Card number"
                value={formatCardNumber(number)}
                onChangeText={(t) => {
                  setNumber(t);
                  if (error) setError(null);
                }}
                keyboardType="number-pad"
              />
              <View style={styles.inlineRow}>
                <View style={{ flex: 1 }}>
                  <TextField
                    placeholder="MM/YY"
                    value={expiry}
                    onChangeText={(t) => {
                      setExpiry(formatExpiry(t));
                      if (error) setError(null);
                    }}
                    keyboardType="number-pad"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <TextField
                    placeholder="CVV"
                    value={cvv}
                    onChangeText={(t) => {
                      setCvv(t.replace(/\D/g, '').slice(0, 4));
                      if (error) setError(null);
                    }}
                    keyboardType="number-pad"
                    secureTextEntry
                  />
                </View>
              </View>

              {error ? <Text style={styles.error}>{error}</Text> : null}

              <View style={styles.secureNote}>
                <Ionicons name="lock-closed" size={13} color={colors.textLight} />
                <Text style={styles.secureText}>
                  Demo only — we store just the brand and last 4 digits on your device.
                </Text>
              </View>

              <GradientButton title="Save Card" onPress={onSave} style={{ marginTop: 4 }} />
            </View>
          ) : (
            <Pressable
              style={styles.addButton}
              onPress={() => setAdding(true)}
              accessibilityRole="button"
            >
              <View style={styles.addIcon}>
                <Ionicons name="add" size={20} color={colors.orange} />
              </View>
              <Text style={styles.addButtonText}>Add a new card</Text>
            </Pressable>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const makeStyles = (colors: ThemePalette) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.offWhite },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: space.lg,
      paddingVertical: space.md,
    },
    cardRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.md,
      backgroundColor: colors.white,
      borderRadius: radius.xl,
      borderWidth: 2,
      borderColor: 'transparent',
      padding: space.md,
      ...elevation('card', colors.shadow),
    },
    cardRowActive: { borderColor: colors.orange },
    brandChip: {
      width: 44,
      height: 32,
      borderRadius: radius.sm,
      backgroundColor: colors.gray100,
      alignItems: 'center',
      justifyContent: 'center',
    },
    cardBrand: { fontSize: 15, fontWeight: '700', color: colors.navy },
    cardMeta: { fontSize: 13, color: colors.textLight, marginTop: 2 },
    defaultPill: {
      backgroundColor: colors.orangeTint,
      paddingHorizontal: 10,
      height: 24,
      justifyContent: 'center',
      borderRadius: radius.pill,
    },
    defaultPillText: { color: colors.orangeDark, fontSize: 12, fontWeight: '700' },
    form: {
      backgroundColor: colors.white,
      borderRadius: radius.xl,
      padding: space.lg,
      gap: space.md,
      marginTop: space.xs,
      ...elevation('card', colors.shadow),
    },
    preview: {
      borderRadius: radius.xl,
      padding: space.xl,
      gap: space.lg,
      justifyContent: 'space-between',
      minHeight: 170,
      marginBottom: space.xs,
    },
    previewTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    previewBrand: { color: colors.onAccent, fontSize: 16, fontWeight: '800' },
    previewNumber: { color: colors.onAccent, fontSize: 21, letterSpacing: 2, fontWeight: '700' },
    previewBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    previewName: { color: colors.onAccent, opacity: 0.85, fontSize: 13, fontWeight: '600' },
    previewExp: { color: colors.onAccent, opacity: 0.85, fontSize: 13, fontWeight: '600' },
    inlineRow: { flexDirection: 'row', gap: space.md },
    error: { color: colors.danger, fontSize: 14, fontWeight: '600' },
    secureNote: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    secureText: { flex: 1, fontSize: 12.5, color: colors.textLight, lineHeight: 17 },
    addButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.md,
      backgroundColor: colors.white,
      borderRadius: radius.xl,
      padding: space.md,
      ...elevation('card', colors.shadow),
    },
    addIcon: {
      width: 40,
      height: 40,
      borderRadius: radius.md,
      backgroundColor: colors.orangeTint,
      alignItems: 'center',
      justifyContent: 'center',
    },
    addButtonText: { fontSize: 15, fontWeight: '700', color: colors.navy },
  });
