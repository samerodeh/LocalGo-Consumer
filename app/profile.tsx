import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { space } from '../src/theme/theme';
import { useTheme, type ThemePalette } from '../src/theme/ThemeContext';
import { DisplayText } from '../src/components/DisplayText';
import { GradientButton } from '../src/components/GradientButton';
import { IconButton } from '../src/components/ui/IconButton';
import { TextField } from '../src/components/ui/TextField';
import { useAuthStore } from '../src/store/authStore';
import { successFeedback } from '../src/lib/haptics';

/** The name shown on the account, and to the driver on new orders. */
export default function ProfileScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const user = useAuthStore((s) => s.currentUser);
  const updateName = useAuthStore((s) => s.updateName);
  const [firstName, setFirstName] = useState(user?.firstName ?? '');
  const [lastName, setLastName] = useState(user?.lastName ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/settings'));
  const unchanged = firstName.trim() === user?.firstName && lastName.trim() === user?.lastName;

  const save = async () => {
    setSaving(true);
    setError(null);
    const problem = await updateName(firstName, lastName).catch(() => "Couldn't save. Check your connection and try again.");
    setSaving(false);
    if (problem) { setError(problem); return; }
    successFeedback();
    close();
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <DisplayText size={32} weight="black" accessibilityRole="header">Your details</DisplayText>
        <IconButton icon="close" accessibilityLabel="Close" onPress={close} />
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Text style={styles.label}>First name</Text>
          <TextField placeholder="First name" value={firstName} onChangeText={setFirstName} autoComplete="given-name" autoCapitalize="words" />
          <Text style={styles.label}>Last name</Text>
          <TextField placeholder="Last name" value={lastName} onChangeText={setLastName} autoComplete="family-name" autoCapitalize="words" />
          <Text style={styles.label}>Email</Text>
          <Text style={styles.email}>{user?.email}</Text>
          <Text style={styles.hint}>Your driver sees your name when they deliver your order.</Text>
          {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
          <GradientButton title="Save" onPress={() => void save()} loading={saving} disabled={unchanged} style={{ marginTop: space.md }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const makeStyles = (colors: ThemePalette) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.offWhite },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.lg, paddingVertical: space.md },
  body: { padding: space.lg, gap: space.sm },
  label: { fontSize: 14, fontWeight: '700', color: colors.navy, marginTop: space.sm },
  email: { fontSize: 16, color: colors.textLight, paddingVertical: space.xs },
  hint: { fontSize: 13, lineHeight: 18, color: colors.textLight, marginTop: space.sm },
  error: { fontSize: 14, color: colors.danger },
});
