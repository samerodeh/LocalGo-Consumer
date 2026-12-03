import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native';
import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuthStore } from '../src/store/authStore';
import { useTheme } from '../src/theme/ThemeContext';
import { DisplayText } from '../src/components/DisplayText';

export default function AuthCallbackScreen() {
  const router = useRouter();
  const url = Linking.useURL();
  const completeSocialSignIn = useAuthStore((s) => s.completeSocialSignIn);
  const { colors } = useTheme();
  const handled = useRef<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const callback = url ?? (Platform.OS === 'web' ? window.location.href : null);
    const finish = (link: string | null) => {
      if (!link || handled.current === link) return;
      handled.current = link;
      if (Platform.OS === 'web') window.history.replaceState(null, '', '/auth-callback');
      void completeSocialSignIn(link).then((ok) => {
        if (ok) router.replace('/(tabs)');
        else setFailed(true);
      });
    };
    if (callback) finish(callback);
    else void Linking.getInitialURL().then(finish);
  }, [url, completeSocialSignIn, router]);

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
