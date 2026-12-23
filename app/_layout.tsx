import { useEffect } from 'react';
import { AppState, View } from 'react-native';
import { useCartStore } from '../src/store/cartStore';
import { serverCartEnabled } from '../src/lib/serverCart';
import { useGoerStore } from '../src/goer/goerStore';
import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as Linking from 'expo-linking';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { ThemeProvider, useTheme } from '../src/theme/ThemeContext';
import { useAuthStore } from '../src/store/authStore';
import { useOrdersStore } from '../src/store/ordersStore';
import { supabase } from '../src/lib/supabase';
import { resendUnsent } from '../src/lib/unsentOrders';
import { useOrderTracking } from '../src/store/useOrderTracking';
import { useAddressStore } from '../src/store/addressStore';
import { usePaymentStore } from '../src/store/paymentStore';
// Goer chatbot disabled for now.
// import { useGoerStore } from '../src/goer/goerStore';
import { parseAuthLink } from '../src/lib/authDeepLink';
import { onNotificationTapped, registerForPushNotifications } from '../src/lib/notifications';
import { ORDER_PROGRESS_KINDS, type NotifyKind } from '../src/lib/notifyPush';
import { iconFonts } from '../src/components/ui/Icon';
import { LaunchOverlay } from '../src/components/LaunchOverlay';
import { colors as brand } from '../src/theme/theme';
import { warmImageCache } from '../src/lib/imagePrefetch';

function RootNavigator() {
  const { colors, isDark } = useTheme();
  const router = useRouter();
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn);
  const bootstrapped = useAuthStore((s) => s.bootstrapped);
  const currentEmail = useAuthStore((s) => s.currentUser?.email ?? null);
  const restoreSession = useAuthStore((s) => s.restoreSession);
  const beginPasswordRecovery = useAuthStore((s) => s.beginPasswordRecovery);
  const configureOrders = useOrdersStore((s) => s.configure);
  const syncDeliveryStatus = useOrdersStore((s) => s.syncDeliveryStatus);
  // Keep order history and the open detail screen in sync on every tab.
  useOrderTracking();
  const configureAddresses = useAddressStore((s) => s.configure);
  const configureCards = usePaymentStore((s) => s.configure);
  const configureCart = useCartStore((s) => s.configure);
  const configureGoerSession = useGoerStore((s) => s.configure);
  // const configureGoer = useGoerStore((s) => s.configure);

  useEffect(() => {
    restoreSession();
  }, [restoreSession]);

  // Re-scope per-user stores whenever the signed-in account changes.
  useEffect(() => {
    configureOrders(currentEmail);
    configureAddresses(currentEmail);
    configureCards(currentEmail);
    void configureCart(currentEmail);
    if (serverCartEnabled) void configureGoerSession(currentEmail);
  }, [currentEmail, configureOrders, configureAddresses, configureCards, configureCart, configureGoerSession]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active' && serverCartEnabled && currentEmail) {
        void useCartStore.getState().refresh().catch(() => {});
      }
    });
    return () => subscription.remove();
  }, [currentEmail]);

  // Send any paid order the server never confirmed: at launch, on return to the
  // app, and every 15 seconds while it is open.
  useEffect(() => {
    if (!isLoggedIn || !currentEmail || !supabase || serverCartEnabled) return;
    const sb = supabase;
    const resend = async (paidOnly: boolean) => {
      const { data } = await sb.auth.getSession();
      if (!data.session) return;
      await resendUnsent(currentEmail, data.session.user.id, data.session.access_token, (sent, result) => {
        const store = useOrdersStore.getState();
        if (store.ownerEmail !== currentEmail) return;
        if (result.orderNumber) store.updateFromServer(sent.input.orderId, { orderNumber: result.orderNumber });
        void store.syncCloudHistory().then(() => store.syncDeliveryStatus());
        // The app closed before checkout finished, so its cart is still there.
        const cart = useCartStore.getState();
        const same = (lines: { item: { id: string }; quantity: number }[]) =>
          lines.map((l) => `${l.item.id}:${l.quantity}`).sort().join();
        if (!sent.paid && same(cart.lines) === same(sent.input.lines)) { cart.clearRequests(); cart.clear(); }
      }, { paidOnly });
    };
    const run = (paidOnly: boolean) => void resend(paidOnly).catch(() => {});
    run(false);
    const timer = setInterval(() => run(true), 15000);
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') run(false); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, [isLoggedIn, currentEmail]);

  // Register this device for push (new-order-accepted / chat-message alerts)
  // once signed in; re-runs harmlessly if the account changes.
  useEffect(() => {
    if (isLoggedIn) void registerForPushNotifications();
  }, [isLoggedIn, currentEmail]);

  // Warm the image cache at launch, while the customer is still signing in or
  // reading the first screen. One-shot per app session.
  useEffect(() => { warmImageCache(); }, []);

  // Tapping a push opens what it was about: a delivery update opens that
  // order, a chat message opens that thread. Before the progress kinds were
  // named, every order push landed in the chat screen.
  useEffect(() => {
    return onNotificationTapped((data) => {
      if (data.kind === 'support_update' && typeof data.supportCaseId === 'string') {
        router.push('/support');
        return;
      }
      const orderId = typeof data.orderId === 'string' ? data.orderId : null;
      if (!orderId) return;
      const kind = data.kind as NotifyKind | undefined;
      if ((kind && ORDER_PROGRESS_KINDS.includes(kind)) || data.kind === 'restaurant_update') {
        // Refresh first: the push is the notice that something changed, and the
        // screen it opens should already show it.
        void syncDeliveryStatus();
        router.push({ pathname: '/order/[id]', params: { id: orderId } });
        return;
      }
      router.push({ pathname: '/chat', params: { orderId } });
    });
  }, [router, syncDeliveryStatus]);

  // Catches the deep link a password-reset email opens (localgo://reset-password#access_token=...),
  // exchanges the tokens for a live session, then routes to the set-new-password screen.
  useEffect(() => {
    async function handleUrl(url: string | null) {
      if (!url) return;
      const { accessToken, refreshToken, type } = parseAuthLink(url);
      if (type === 'recovery' && accessToken && refreshToken) {
        const ok = await beginPasswordRecovery(accessToken, refreshToken);
        if (ok) router.push('/reset-password');
      }
    }
    Linking.getInitialURL().then(handleUrl);
    const sub = Linking.addEventListener('url', ({ url }) => handleUrl(url));
    return () => sub.remove();
  }, [beginPasswordRecovery, router]);

  if (!bootstrapped) {
    return <View style={{ flex: 1, backgroundColor: brand.orange }}><LaunchOverlay ready={false} /></View>;
  }

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.offWhite } }}>
        <Stack.Protected guard={isLoggedIn}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen
            name="restaurant/[id]"
            options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }}
          />
          <Stack.Screen name="merchant/[id]" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="merchant-manage" options={{ presentation: 'modal' }} />
          <Stack.Screen name="merchant-admin" options={{ presentation: 'modal' }} />
          <Stack.Screen name="review-admin" options={{ presentation: 'modal' }} />
          <Stack.Screen name="address" options={{ presentation: 'modal' }} />
          <Stack.Screen name="profile" options={{ presentation: 'modal' }} />
          <Stack.Screen name="notifications" options={{ presentation: 'modal' }} />
          <Stack.Screen name="payment" options={{ presentation: 'modal' }} />
          <Stack.Screen name="chat" options={{ presentation: 'modal' }} />
          <Stack.Screen name="support" options={{ presentation: 'modal' }} />
          <Stack.Screen name="support-desk" options={{ presentation: 'modal' }} />
          <Stack.Screen name="commercial-settings" options={{ presentation: 'modal' }} />
          <Stack.Screen name="order/[id]" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen
            name="order-confirmed"
            options={{ presentation: 'fullScreenModal', animation: 'fade', gestureEnabled: false }}
          />
        </Stack.Protected>
        <Stack.Protected guard={!isLoggedIn}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        {/* Reachable whether signed in or not — the password-reset deep link can
            land here either way (e.g. reset requested while already logged in). */}
        <Stack.Screen name="reset-password" options={{ presentation: 'modal' }} />
        <Stack.Screen name="auth-callback" options={{ animation: 'none' }} />
      </Stack>
      <LaunchOverlay ready />
    </>
  );
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    ...iconFonts,
    'BarlowCondensed-Black': require('../assets/fonts/BarlowCondensed-Black.ttf'),
    'BarlowCondensed-ExtraBold': require('../assets/fonts/BarlowCondensed-ExtraBold.ttf'),
    'BarlowCondensed-Bold': require('../assets/fonts/BarlowCondensed-Bold.ttf'),
    'BarlowCondensed-SemiBold': require('../assets/fonts/BarlowCondensed-SemiBold.ttf'),
  });

  if (!fontsLoaded) {
    return <View style={{ flex: 1, backgroundColor: brand.orange }} />;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider>
        <SafeAreaProvider>
          <RootNavigator />
        </SafeAreaProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
