import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuthStore } from '../src/store/authStore';
import { useTheme } from '../src/theme/ThemeContext';
import { DisplayText } from '../src/components/DisplayText';

export default function AuthCallbackScreen() {
  const router = useRouter();
  // The app is already open when Google sends the customer back, so the link
  // event fires before this screen exists and Linking never replays it. The
  // router puts the link's query in the route params, cold start or warm.
  const params = useLocalSearchParams<{ code?: string; error?: string }>();
  const code = Platform.OS === 'web' ? null : params.code ?? null;
  const denied = Platform.OS !== 'web' && Boolean(params.error);
  const completeSocialSignIn = useAuthStore((s) => s.completeSocialSignIn);
  const { colors } = useTheme();
  const handled = useRef<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const link = Platform.OS === 'web'
      ? window.location.href
      : code ? `localgo://auth-callback?code=${encodeURIComponent(code)}` : null;
    if (denied) setFailed(true);
    if (!link || handled.current) return;
    handled.current = link;
    if (Platform.OS === 'web') window.history.replaceState(null, '', '/auth-callback');
    void completeSocialSignIn(link).then((ok) => {
      if (ok) router.replace('/(tabs)');
      else setFailed(true);
    });
  }, [code, denied, completeSocialSignIn, router]);

  // Never leave the customer on a spinner with no way out.
  useEffect(() => {
    const timer = setTimeout(() => setFailed(true), 20000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.offWhite, justifyContent: 'center', alignItems: 'center', padding: 28 }}>
      <View style={{ alignItems: 'center', gap: 18 }}>
        {failed ? null : <ActivityIndicator size="large" color={colors.orange} />}
        <DisplayText size={34} weight="heavy">{failed ? 'Sign-in failed' : 'Signing you in'}</DisplayText>
        <Text style={{ color: colors.textLight, textAlign: 'center' }}>
          {failed ? 'The link could not be completed. Please try again.' : 'Finishing your secure LocalGO sign-in…'}
        </Text>
        {failed ? (
          <Pressable onPress={() => router.replace('/(auth)/login')} accessibilityRole="button">
            <Text style={{ color: colors.orange, fontWeight: '700' }}>Back to sign in</Text>
          </Pressable>
        ) : null}
      </View>
    </SafeAreaView>
  );
}
