import { useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type TextInput,
} from 'react-native';
import { useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { accentGradient, radius, space } from '../../src/theme/theme';
import { useTheme, type ThemePalette } from '../../src/theme/ThemeContext';
import { DisplayText } from '../../src/components/DisplayText';
import { GradientButton } from '../../src/components/GradientButton';
import { TextField } from '../../src/components/ui/TextField';
import { useAuthStore } from '../../src/store/authStore';
import { isSupabaseConfigured } from '../../src/lib/supabase';

export default function LoginScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const passwordRef = useRef<TextInput>(null);
  const { login, signInWithProvider, isLoading, errorMessage, clearError, signUpNotice, clearSignUpNotice } =
    useAuthStore();

  const submit = () => {
    clearSignUpNotice();
    login(email, password);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Brand */}
          <View style={styles.brand}>
            <LinearGradient
              colors={accentGradient as unknown as [string, string]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.mark}
            >
              <Ionicons name="bag-handle" size={30} color={colors.onAccent} />
            </LinearGradient>
            <DisplayText
              size={60}
              weight="heavy"
              style={styles.wordmark}
              accessibilityRole="header"
            >
              <Text style={{ color: colors.navy }}>Local</Text>
              <Text style={{ color: colors.orange }}>GO</Text>
            </DisplayText>
            <Text style={styles.tagline}>Local restaurants, delivered fast.</Text>
            {!isSupabaseConfigured && (
              <View style={styles.demoPill}>
                <Ionicons name="flask-outline" size={13} color={colors.orangeDark} />
                <Text style={styles.demoPillText}>Demo mode with sample data</Text>
              </View>
            )}
          </View>

          <DisplayText size={30} weight="bold" style={styles.formTitle}>
            Sign in
          </DisplayText>

          <View style={styles.fields}>
            {signUpNotice ? (
              <View style={[styles.banner, { backgroundColor: colors.successTint }]}>
                <Ionicons name="checkmark-circle" size={18} color={colors.success} />
                <Text style={[styles.bannerText, { color: colors.success }]}>{signUpNotice}</Text>
              </View>
            ) : null}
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
              returnKeyType="next"
              onSubmitEditing={() => passwordRef.current?.focus()}
              invalid={Boolean(errorMessage)}
            />
            <TextField
              ref={passwordRef}
              icon="lock-closed-outline"
              placeholder="Password"
              password
              value={password}
              onChangeText={(t) => {
                setPassword(t);
                if (errorMessage) clearError();
              }}
              autoComplete="password"
              returnKeyType="go"
              onSubmitEditing={submit}
              invalid={Boolean(errorMessage)}
            />
            {errorMessage ? (
              <View style={[styles.banner, { backgroundColor: colors.dangerTint }]}>
                <Ionicons name="alert-circle" size={18} color={colors.danger} />
                <Text style={[styles.bannerText, { color: colors.danger }]}>{errorMessage}</Text>
              </View>
            ) : null}
            <Pressable
              style={styles.forgotLink}
              onPress={() => router.push('/(auth)/forgot-password')}
              hitSlop={8}
              accessibilityRole="link"
            >
              <Text style={styles.forgotText}>Forgot password?</Text>
            </Pressable>
          </View>

          <GradientButton title="Sign In" loading={isLoading} onPress={submit} style={styles.cta} />

          <View style={styles.socialSection}>
            <Text style={styles.socialDivider}>or continue with</Text>
            <Pressable
              style={styles.socialButton}
              onPress={() => void signInWithProvider('google')}
              disabled={isLoading}
              accessibilityRole="button"
              accessibilityLabel="Continue with Google"
            >
              <Ionicons name="logo-google" size={22} color={colors.navy} />
              <Text style={styles.socialText}>Continue with Google</Text>
            </Pressable>
            <Pressable
              style={styles.socialButton}
              onPress={() => void signInWithProvider('apple')}
              disabled={isLoading}
              accessibilityRole="button"
              accessibilityLabel="Continue with Apple"
            >
              <Ionicons name="logo-apple" size={24} color={colors.navy} />
              <Text style={styles.socialText}>Continue with Apple</Text>
            </Pressable>
          </View>

          <View style={{ flex: 1 }} />

          <Pressable
            style={styles.signupLink}
            onPress={() => router.push('/(auth)/signup')}
            accessibilityRole="link"
          >
            <Text style={styles.signupMuted}>New to LocalGO? </Text>
            <Text style={styles.signupAccent}>Sign Up</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const makeStyles = (colors: ThemePalette) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.offWhite },
    scroll: { flexGrow: 1, paddingHorizontal: space.xxl, paddingBottom: space.xxl },
    brand: { paddingTop: space.xxxl + space.lg, paddingBottom: space.xxxl },
    mark: {
      width: 60,
      height: 60,
      borderRadius: radius.xl,
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: colors.orange,
      shadowOpacity: 0.35,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 8 },
      elevation: 6,
    },
    wordmark: { marginTop: space.xl },
    tagline: { color: colors.textLight, fontSize: 17, marginTop: space.xs },
    demoPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      alignSelf: 'flex-start',
      marginTop: space.lg,
      backgroundColor: colors.orangeTint,
      paddingHorizontal: 12,
      height: 28,
      borderRadius: radius.pill,
    },
    demoPillText: { color: colors.orangeDark, fontSize: 13, fontWeight: '600' },
    formTitle: { marginBottom: space.lg },
    fields: { gap: space.md },
    banner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm,
      borderRadius: radius.md,
      paddingHorizontal: space.md,
      paddingVertical: 10,
    },
    bannerText: { flex: 1, fontSize: 14, fontWeight: '600' },
    forgotLink: { alignSelf: 'flex-end', paddingVertical: space.xs },
    forgotText: { color: colors.navy, fontSize: 14, fontWeight: '700' },
    cta: { marginTop: space.xl },
    socialSection: { gap: space.sm, marginTop: space.xl },
    socialDivider: { color: colors.textLight, textAlign: 'center', fontSize: 13, marginBottom: space.xs },
    socialButton: {
      height: 52,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.gray200,
      backgroundColor: colors.white,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: space.sm,
    },
    socialText: { color: colors.navy, fontSize: 15, fontWeight: '700' },
    signupLink: {
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      paddingTop: space.xxl,
    },
    signupMuted: { color: colors.textLight, fontSize: 15 },
    signupAccent: { color: colors.orange, fontSize: 15, fontWeight: '700' },
  });
