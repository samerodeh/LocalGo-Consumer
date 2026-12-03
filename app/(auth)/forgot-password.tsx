import { useEffect, useMemo, useState } from 'react';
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
import { radius, space } from '../../src/theme/theme';
import { useTheme, type ThemePalette } from '../../src/theme/ThemeContext';
import { IconButton } from '../../src/components/ui/IconButton';
import { TextField } from '../../src/components/ui/TextField';
import { DisplayText } from '../../src/components/DisplayText';
import { GradientButton } from '../../src/components/GradientButton';
import { useAuthStore } from '../../src/store/authStore';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const { requestPasswordReset, isLoading, errorMessage, clearError } = useAuthStore();

  useEffect(() => { clearError(); }, [clearError]);

  const handleSubmit = async () => {
    const ok = await requestPasswordReset(email);
    if (ok) setSent(true);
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
          {sent ? (
            <View style={styles.confirmation}>
              <View style={styles.confirmIcon}>
                <Ionicons name="mail-open" size={40} color={colors.orange} />
              </View>
              <DisplayText size={36} weight="heavy" style={{ marginTop: space.lg, textAlign: 'center' }}>
                Check your email
              </DisplayText>
              <Text style={styles.confirmBody}>
                If a LocalGO account uses{' '}
                <Text style={{ fontWeight: '700', color: colors.navy }}>{email.trim()}</Text>,
                a reset link is on its way.
                {'\n\n'}The link opens a secure LocalGO page, works once, and expires in 20 minutes.
              </Text>
              <Pressable style={styles.resendLink} onPress={handleSubmit} disabled={isLoading} accessibilityRole="button">
                <Text style={styles.mutedText}>Didn't get it? </Text>
                <Text style={styles.accentText}>{isLoading ? 'Sending…' : 'Resend link'}</Text>
              </Pressable>
              {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}
            </View>
          ) : (
            <>
              <View style={styles.header}>
                <DisplayText size={44} weight="heavy" accessibilityRole="header">
                  Reset your password
                </DisplayText>
                <Text style={styles.subtitle}>
                  Enter your account email. We'll send a secure LocalGO link if an account matches.
                </Text>
              </View>

              <View style={styles.fields}>
                <TextField
                  icon="mail-outline"
                  placeholder="Email"
                  value={email}
                  onChangeText={(t) => {
                    setEmail(t);
                    if (errorMessage) clearError();
                  }}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="email"
                  returnKeyType="send"
                  onSubmitEditing={handleSubmit}
                  invalid={Boolean(errorMessage)}
                />
                {errorMessage ? (
                  <View style={styles.errorBanner}>
                    <Ionicons name="alert-circle" size={18} color={colors.danger} />
                    <Text style={styles.errorText}>{errorMessage}</Text>
                  </View>
                ) : null}
              </View>

              <GradientButton
                title="Send Reset Link"
                loading={isLoading}
                onPress={handleSubmit}
                style={styles.cta}
              />
            </>
          )}

          <View style={{ flex: 1 }} />

          <Pressable style={styles.backLink} onPress={() => router.back()}>
            <Text style={styles.mutedText}>Remembered it? </Text>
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
    subtitle: { color: colors.textLight, fontSize: 16, marginTop: space.sm, lineHeight: 22 },
    fields: { gap: space.md },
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
    confirmation: { alignItems: 'center', paddingTop: space.xxxl + space.lg },
    confirmIcon: {
      width: 96,
      height: 96,
      borderRadius: 48,
      backgroundColor: colors.orangeTint,
      alignItems: 'center',
      justifyContent: 'center',
    },
    confirmBody: {
      color: colors.textLight,
      fontSize: 15,
      lineHeight: 22,
      textAlign: 'center',
      marginTop: space.md,
    },
    resendLink: { flexDirection: 'row', alignItems: 'center', marginTop: space.xxl },
    backLink: {
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      paddingTop: space.xxl,
    },
    mutedText: { color: colors.textLight, fontSize: 15 },
    accentText: { color: colors.orange, fontSize: 15, fontWeight: '700' },
  });
