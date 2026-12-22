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
import { Icon } from '../../src/components/ui/Icon';
import { SafeAreaView } from 'react-native-safe-area-context';
import { radius, space } from '../../src/theme/theme';
import { useTheme, type ThemePalette } from '../../src/theme/ThemeContext';
import { DisplayText } from '../../src/components/DisplayText';
import { GradientButton } from '../../src/components/GradientButton';
import { IconButton } from '../../src/components/ui/IconButton';
import { TextField } from '../../src/components/ui/TextField';
import { useAuthStore } from '../../src/store/authStore';

export default function SignUpScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const { signUp, isLoading, errorMessage, clearError } = useAuthStore();

  const onChange = (setter: (v: string) => void) => (t: string) => {
    setter(t);
    if (errorMessage) clearError();
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <IconButton icon="chevron-back" accessibilityLabel="Back" onPress={() => router.back()} />
      </View>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <DisplayText size={44} weight="heavy" accessibilityRole="header">
              Create your account
            </DisplayText>
            <Text style={styles.subtitle}>Order from local restaurants in a few taps.</Text>
          </View>

          <View style={styles.fields}>
            <View style={styles.nameRow}>
              <View style={{ flex: 1 }}>
                <TextField
                  placeholder="First Name"
                  value={firstName}
                  onChangeText={onChange(setFirstName)}
                  autoComplete="name-given"
                />
              </View>
              <View style={{ flex: 1 }}>
                <TextField
                  placeholder="Last Name"
                  value={lastName}
                  onChangeText={onChange(setLastName)}
                  autoComplete="name-family"
                />
              </View>
            </View>
            <TextField
              icon="mail-outline"
              placeholder="Email"
              value={email}
              onChangeText={onChange(setEmail)}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
            />
            <TextField
              icon="lock-closed-outline"
              placeholder="Password"
              password
              value={password}
              onChangeText={onChange(setPassword)}
              autoComplete="new-password"
            />
            <TextField
              icon="lock-closed-outline"
              placeholder="Confirm Password"
              password
              value={confirmPassword}
              onChangeText={onChange(setConfirmPassword)}
              autoComplete="new-password"
            />
            {!errorMessage ? <Text style={styles.hint}>At least 8 characters, with a capital letter and a number.</Text> : null}
            {errorMessage ? (
              <View style={styles.errorBanner}>
                <Icon name="alert-circle" size={18} color={colors.danger} />
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            ) : null}
          </View>

          <GradientButton
            title="Create Account"
            loading={isLoading}
            onPress={async () => {
              const created = await signUp({
                firstName,
                lastName,
                email,
                password,
                confirmPassword,
              });
              // Signed in already: the auth gate opens Home by itself.
              if (created && !useAuthStore.getState().isLoggedIn) {
                router.replace({ pathname: '/(auth)/login', params: { email: email.trim() } });
              }
            }}
            style={styles.cta}
          />

          <View style={{ flex: 1 }} />

          <Pressable
            style={styles.signinLink}
            onPress={() => router.back()}
            accessibilityRole="link"
          >
            <Text style={styles.mutedText}>Already have an account? </Text>
            <Text style={styles.accentText}>Sign In</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const makeStyles = (colors: ThemePalette) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.offWhite },
    topBar: { paddingHorizontal: space.lg, paddingTop: space.xs },
    scroll: { flexGrow: 1, paddingHorizontal: space.xxl, paddingBottom: space.xxl },
    header: { paddingTop: space.xl, paddingBottom: space.xxl },
    subtitle: { color: colors.textLight, fontSize: 16, marginTop: space.sm },
    fields: { gap: space.md },
    hint: { fontSize: 13, color: colors.textLight },
    nameRow: { flexDirection: 'row', gap: space.md },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm,
      borderRadius: radius.md,
      paddingHorizontal: space.md,
      paddingVertical: 10,
      backgroundColor: colors.dangerTint,
    },
    errorText: { flex: 1, color: colors.danger, fontSize: 14, fontWeight: '600' },
    cta: { marginTop: space.xl },
    signinLink: {
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      paddingTop: space.xxl,
    },
    mutedText: { color: colors.textLight, fontSize: 15 },
    accentText: { color: colors.orange, fontSize: 15, fontWeight: '700' },
  });
