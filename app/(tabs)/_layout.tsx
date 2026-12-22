import { useEffect } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Tabs } from 'expo-router';
import { Icon } from '../../src/components/ui/Icon';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import type { IoniconName } from '../../src/types';
import { tapFeedback } from '../../src/lib/haptics';
import { useTheme } from '../../src/theme/ThemeContext';
import { useCartStore } from '../../src/store/cartStore';
import { useOrdersStore } from '../../src/store/ordersStore';
import { isInFlight } from '../../src/lib/orderFormat';
import { GoerSheet } from '../../src/components/goer/GoerSheet';
import { GoerFab } from '../../src/components/goer/GoerFab';
import { authenticatedGoerEnabled } from '../../src/goer/authenticatedClient';

/** The selected tab lifts slightly, so the change reads even at a glance. */
function TabIcon({ name, color, focused }: { name: IoniconName; color: string; focused: boolean }) {
  const lift = useSharedValue(focused ? 1 : 0);
  useEffect(() => { lift.value = withSpring(focused ? 1 : 0, { damping: 14, stiffness: 260 }); }, [focused, lift]);
  const animated = useAnimatedStyle(() => ({ transform: [{ translateY: -1.5 * lift.value }, { scale: 1 + 0.1 * lift.value }] }));
  return <Animated.View style={animated}><Icon name={name} color={color} size={22} /></Animated.View>;
}

export default function TabsLayout() {
  const { colors } = useTheme();
  const itemCount = useCartStore((s) => s.itemCount());
  // Badges the Orders tab while something is still on its way, so a customer
  // waiting on a delivery has one obvious place to look.
  const activeOrders = useOrdersStore((s) => s.orders.filter(isInFlight).length);

  return (
    <View style={{ flex: 1 }}>
    <Tabs
      screenListeners={{ tabPress: tapFeedback }}
      screenOptions={{
        headerShown: false,
        animation: 'shift',
        transitionSpec: { animation: 'timing', config: { duration: 180 } },
        tabBarInactiveTintColor: colors.gray400,
        tabBarActiveTintColor: colors.navy,
        tabBarStyle: {
          backgroundColor: colors.white,
          borderTopColor: colors.gray200,
          borderTopWidth: StyleSheet.hairlineWidth,
          ...(Platform.OS === 'ios' ? {} : { elevation: 0 }),
          // The browser has no safe-area inset, so its default height clips the labels.
          ...(Platform.OS === 'web' ? { height: 70, paddingTop: 6, paddingBottom: 10 } : {}),
        },
        tabBarLabelStyle: { lineHeight: 15, fontSize: 11, fontWeight: '700', letterSpacing: 0.1 },
        tabBarBadgeStyle: {
          backgroundColor: colors.orange,
          color: colors.onAccent,
          fontSize: 10,
          fontWeight: '700',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, focused }) => <TabIcon name="home" color={color} focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="orders"
        options={{
          title: 'Orders',
          tabBarBadge: activeOrders > 0 ? activeOrders : undefined,
          tabBarIcon: ({ color, focused }) => <TabIcon name="receipt" color={color} focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="cart"
        options={{
          title: 'Cart',
          tabBarBadge: itemCount > 0 ? itemCount : undefined,
          tabBarIcon: ({ color, focused }) => <TabIcon name="bag-handle" color={color} focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Account',
          tabBarIcon: ({ color, focused }) => <TabIcon name="person" color={color} focused={focused} />,
        }}
      />
    </Tabs>
    {/* Single chat surface for the whole tab group — per-screen Modals would
        double-present since both tab screens stay mounted. */}
    {authenticatedGoerEnabled && <><GoerFab /><GoerSheet /></>}
    </View>
  );
}
