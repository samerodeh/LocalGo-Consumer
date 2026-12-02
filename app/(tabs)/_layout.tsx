import { Platform, StyleSheet, View } from 'react-native';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../src/theme/ThemeContext';
import { useCartStore } from '../../src/store/cartStore';
import { useOrdersStore } from '../../src/store/ordersStore';
import { isInFlight } from '../../src/lib/orderFormat';
import { GoerSheet } from '../../src/components/goer/GoerSheet';
import { GoerFab } from '../../src/components/goer/GoerFab';
import { authenticatedGoerEnabled } from '../../src/goer/authenticatedClient';

export default function TabsLayout() {
  const { colors } = useTheme();
  const itemCount = useCartStore((s) => s.itemCount());
  // Badges the Orders tab while something is still on its way, so a customer
  // waiting on a delivery has one obvious place to look.
  const activeOrders = useOrdersStore((s) => s.orders.filter(isInFlight).length);

  return (
    <View style={{ flex: 1 }}>
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarInactiveTintColor: colors.gray400,
        tabBarActiveTintColor: colors.navy,
        tabBarStyle: {
          backgroundColor: colors.white,
          borderTopColor: colors.gray200,
          borderTopWidth: StyleSheet.hairlineWidth,
          paddingTop: 6,
          ...(Platform.OS === 'ios' ? {} : { elevation: 0 }),
        },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700', letterSpacing: 0.1 },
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
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'home' : 'home-outline'} color={color} size={size - 1} />
          ),
        }}
      />
      <Tabs.Screen
        name="orders"
        options={{
          title: 'Orders',
          tabBarBadge: activeOrders > 0 ? activeOrders : undefined,
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'receipt' : 'receipt-outline'} color={color} size={size - 1} />
          ),
        }}
      />
      <Tabs.Screen
        name="cart"
        options={{
          title: 'Cart',
          tabBarBadge: itemCount > 0 ? itemCount : undefined,
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'bag-handle' : 'bag-handle-outline'} color={color} size={size - 1} />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Account',
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'person' : 'person-outline'} color={color} size={size - 1} />
          ),
        }}
      />
    </Tabs>
    {/* Single chat surface for the whole tab group — per-screen Modals would
        double-present since both tab screens stay mounted. */}
    {authenticatedGoerEnabled && <><GoerFab /><GoerSheet /></>}
    </View>
  );
}
