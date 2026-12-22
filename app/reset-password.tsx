import { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Icon } from '../src/components/ui/Icon';
import { SafeAreaView } from 'react-native-safe-area-context';
import { radius, space } from '../src/theme/theme';
import { useTheme, type ThemePalette } from '../src/theme/ThemeContext';
import { IconButton } from '../src/components/ui/IconButton';
import { TextField } from '../src/components/ui/TextField';
import { DisplayText } from '../src/components/DisplayText';
import { GradientButton } from '../src/components/GradientButton';
import { successFeedback } from '../src/lib/haptics';
import { useAuthStore } from '../src/store/authStore';

/**
 * Reached only via the deep link a password-reset email opens
 * (localgo://reset-password#access_token=...). By the time this screen
 * mounts, the root layout's deep-link handler has already exchanged those
 * tokens for a live recovery session via beginPasswordRecovery(), so all this
 * screen does is collect + submit the new password against that session.
 */
export default function ResetPasswordScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [done, setDone] = useState(false);
  const { resetPassword, isLoggedIn, isLoading, errorMessage, clearError } = useAuthStore();

  const handleSubmit = async () => {
    const success = await resetPassword(newPassword, confirmPassword);
    if (success) {
      successFeedback();
      setDone(true);
      setTimeout(() => router.replace(isLoggedIn ? '/(tabs)/settings' : '/(auth)/login'), 1200);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <IconButton icon="chevron-back" accessibilityLabel="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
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
              Set a new password
            </DisplayText>
            <Text style={styles.subtitle}>Choose a new password for your account.</Text>
          </View>

          <View style={styles.fields}>
            <TextField
              icon="lock-closed-outline"
              password
              placeholder="New password"
              value={newPassword}
              onChangeText={(t) => {
                setNewPassword(t);
                if (errorMessage) clearError();
              }}
              autoComplete="new-password"
            />
            <TextField
              icon="lock-closed-outline"
              password
              placeholder="Confirm new password"
              value={confirmPassword}
              onChangeText={(t) => {
                setConfirmPassword(t);
                if (errorMessage) clearError();
              }}
              autoComplete="new-password"
            />
            {done ? <Text style={[styles.subtitle, { color: colors.success, fontWeight: '700' }]} accessibilityLiveRegion="polite">Password updated.</Text> : null}
            {errorMessage ? (
              <View style={styles.errorBanner}>
                <Icon name="alert-circle" size={18} color={colors.danger} />
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            ) : null}
          </View>

          <GradientButton
            title="Save password"
            loading={isLoading}
            onPress={handleSubmit}
            style={styles.cta}
          />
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
  });
