import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Icon } from '../../src/components/ui/Icon';
import type { IoniconName } from '../../src/types';
import Constants from 'expo-constants';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme, type ThemePalette } from '../../src/theme/ThemeContext';
import { DisplayText } from '../../src/components/DisplayText';
import { Avatar } from '../../src/components/ui/Avatar';
import { PressableScale } from '../../src/components/ui/PressableScale';
import { elevation, radius, space } from '../../src/theme/theme';
import { ConfirmModal } from '../../src/components/ConfirmModal';
import { useAuthStore } from '../../src/store/authStore';
import { deleteAccount } from '../../src/lib/account';
import { supportStaffRole } from '../../src/lib/support';
import { myMerchants } from '../../src/lib/merchants';

const PRIVACY_URL = 'https://localgo.vercel.app/privacy';

export default function SettingsScreen() {
  const router = useRouter();
  const { colors, isDark, toggle } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const user = useAuthStore((s) => s.currentUser);
  const logout = useAuthStore((s) => s.logout);
  const [signOutVisible, setSignOutVisible] = useState(false);
  const [deleteVisible, setDeleteVisible] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [staffRole, setStaffRole] = useState<'support' | 'admin' | null>(null);
  const [hasMerchant, setHasMerchant] = useState(false);

  useEffect(() => {
    setStaffRole(null);
    let active = true;
    void supportStaffRole().then((role) => { if (active) setStaffRole(role); });
    return () => { active = false; };
  }, [user?.email]);

  useEffect(() => {
    setHasMerchant(false);
    let active = true;
    void myMerchants().then((rows) => { if (active) setHasMerchant(rows.length > 0); }).catch(() => {});
    return () => { active = false; };
  }, [user?.email]);

  // Required by Google Play for any app offering sign-up. Orders survive as
  // anonymized records; everything identifying the customer is removed. See
  // src/lib/account.ts.
  const confirmDelete = async () => {
    setDeleteVisible(false);
    setDeleting(true);
    setDeleteError(null);
    const result = await deleteAccount(user?.email ?? null);
    setDeleting(false);

    if (!result.ok) {
      setDeleteError(result.error);
      return;
    }
    // Signing out last: the auth gate swaps to the login screen, unmounting
    // this component, so nothing after this runs.
    await logout();
  };

  const fullName = user ? `${user.firstName} ${user.lastName}` : 'Guest';
  const version = Constants.expoConfig?.version ?? '1.0';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Profile */}
        <View style={styles.profile}>
          <View style={{ flex: 1 }}>
            <DisplayText size={36} weight="black" accessibilityRole="header" numberOfLines={2}>
              {fullName}
            </DisplayText>
            <Text style={styles.profileEmail}>{user?.email ?? ''}</Text>
          </View>
          <PressableScale onPress={() => router.push('/profile')} accessibilityRole="button" accessibilityLabel="Edit your details">
            <Avatar firstName={user?.firstName} lastName={user?.lastName} size={64} />
          </PressableScale>
        </View>

        {/* Shortcuts, Uber-style */}
        <View style={styles.tiles}>
          <Tile
            icon="receipt"
            label="Orders"
            onPress={() => router.push('/(tabs)/orders')}
            styles={styles}
            colors={colors}
          />
          <Tile
            icon="card"
            label="Payment"
            onPress={() => router.push('/payment')}
            styles={styles}
            colors={colors}
          />
          <Tile
            icon="location"
            label="Addresses"
            onPress={() => router.push('/address')}
            styles={styles}
            colors={colors}
          />
        </View>

        {/* Account */}
        <Section title="Account" styles={styles}>
          <SettingsRow icon="person-outline" label="Your details" onPress={() => router.push('/profile')} styles={styles} colors={colors} />
          <SettingsRow icon="notifications-outline" label="Notifications" onPress={() => router.push('/notifications')} styles={styles} colors={colors} />
          <SettingsRow icon="lock-closed-outline" label="Change password" onPress={() => router.push('/reset-password')} styles={styles} colors={colors} last />
        </Section>

        {/* Help */}
        <Section title="Help" styles={styles}>
          <SettingsRow icon="help-circle-outline" label="Help & support"
            onPress={() => router.push('/support')} styles={styles} colors={colors} />
          <SettingsRow icon="document-text-outline" label="Privacy policy"
            onPress={() => void Linking.openURL(PRIVACY_URL)} styles={styles} colors={colors} last={!staffRole} />
          {staffRole ? <SettingsRow icon="shield-checkmark-outline" label="Support desk"
            onPress={() => router.push('/support-desk')} styles={styles} colors={colors} last={staffRole !== 'admin'} /> : null}
          {staffRole === 'admin' ? <SettingsRow icon="chatbox-ellipses-outline" label="Review moderation"
            onPress={() => router.push('/review-admin')} styles={styles} colors={colors} /> : null}
          {staffRole === 'admin' ? <SettingsRow icon="settings-outline" label="Business settings"
            onPress={() => router.push('/commercial-settings')} styles={styles} colors={colors} last /> : null}
        </Section>

        {hasMerchant || staffRole === 'admin' ? <Section title="Businesses" styles={styles}>
          {hasMerchant ? <SettingsRow icon="storefront-outline" label="Your business"
            onPress={() => router.push('/merchant-manage')} styles={styles} colors={colors} last={staffRole !== 'admin'} /> : null}
          {staffRole === 'admin' ? <SettingsRow icon="business-outline" label="Merchant directory"
            onPress={() => router.push('/merchant-admin')} styles={styles} colors={colors} last /> : null}
        </Section> : null}

        {/* Preferences */}
        <Section title="Preferences" styles={styles}>
          <View style={[styles.settingsRow, styles.lastRow]}>
            <View style={styles.rowLeft}>
              <View style={styles.rowIcon}>
                <Icon name={isDark ? 'moon' : 'moon-outline'} size={18} color={colors.navy} />
              </View>
              <Text style={styles.rowLabel}>Dark mode</Text>
            </View>
            <Switch
              value={isDark}
              onValueChange={toggle}
              trackColor={{ false: colors.gray300, true: colors.orange }}
              thumbColor={colors.white}
            />
          </View>
        </Section>

        {/* About */}
        <Section title="About" styles={styles}>
          <View style={[styles.settingsRow, styles.lastRow]}>
            <View style={styles.rowLeft}>
              <View style={styles.rowIcon}>
                <Icon name="information-circle-outline" size={18} color={colors.navy} />
              </View>
              <Text style={styles.rowLabel}>Version</Text>
            </View>
            <Text style={styles.rowValue}>{version}</Text>
          </View>
        </Section>

        <PressableScale
          style={styles.signOut}
          onPress={() => setSignOutVisible(true)}
          accessibilityRole="button"
        >
          <Icon name="log-out-outline" size={19} color={colors.navy} />
          <Text style={styles.signOutText}>Sign Out</Text>
        </PressableScale>

        <Pressable
          style={styles.deleteAccount}
          onPress={() => setDeleteVisible(true)}
          disabled={deleting}
        >
          {deleting ? (
            <ActivityIndicator size="small" color={colors.danger} />
          ) : (
            <Text style={styles.deleteAccountText}>Delete Account</Text>
          )}
        </Pressable>
        {deleteError ? <Text style={styles.deleteError} accessibilityLiveRegion="polite">{deleteError}</Text> : null}
      </ScrollView>

      <ConfirmModal
        visible={signOutVisible}
        title="Sign out?"
        message="You'll need to sign back in to place orders."
        confirmLabel="Sign Out"
        destructive
        onCancel={() => setSignOutVisible(false)}
        onConfirm={() => {
          setSignOutVisible(false);
          void logout();
        }}
      />

      <ConfirmModal
        visible={deleteVisible}
        title="Delete your account?"
        message={
          'This permanently deletes your account and saved addresses. ' +
          'Past orders are kept as business records but no longer linked to you. ' +
          "This can't be undone."
        }
        confirmLabel="Delete Account"
        destructive
        onCancel={() => setDeleteVisible(false)}
        onConfirm={() => void confirmDelete()}
      />
    </SafeAreaView>
  );
}

function Section({
  title,
  children,
  styles,
}: {
  title: string;
  children: React.ReactNode;
  styles: ReturnType<typeof makeStyles>;
}) {
  return (
    <View style={{ gap: space.md }}>
      <Text style={styles.sectionTitle} accessibilityRole="header">
        {title}
      </Text>
      <View style={styles.card}>{children}</View>
    </View>
  );
}

function Tile({
  icon,
  label,
  onPress,
  styles,
  colors,
}: {
  icon: IoniconName;
  label: string;
  onPress: () => void;
  styles: ReturnType<typeof makeStyles>;
  colors: ThemePalette;
}) {
  return (
    <PressableScale style={styles.tile} onPress={onPress} accessibilityRole="button">
      <Icon name={icon} size={22} color={colors.navy} />
      <Text style={styles.tileLabel}>{label}</Text>
    </PressableScale>
  );
}

function SettingsRow({
  icon,
  label,
  onPress,
  styles,
  colors,
  last = false,
}: {
  icon: IoniconName;
  label: string;
  onPress?: () => void;
  styles: ReturnType<typeof makeStyles>;
  colors: ThemePalette;
  last?: boolean;
}) {
  return (
    <PressableScale
      pressedScale={0.985}
      style={[styles.settingsRow, last && styles.lastRow]}
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
    >
      <View style={styles.rowLeft}>
        <View style={styles.rowIcon}>
          <Icon name={icon} size={18} color={colors.navy} />
        </View>
        <Text style={styles.rowLabel}>{label}</Text>
      </View>
      {onPress ? <Icon name="chevron-forward" size={18} color={colors.gray400} /> : null}
    </PressableScale>
  );
}

const makeStyles = (colors: ThemePalette) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.offWhite },
    scroll: { padding: space.lg, gap: space.xxl, paddingBottom: space.xxxl },
    profile: { flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingTop: space.sm },
    profileEmail: { fontSize: 14, color: colors.textLight, marginTop: space.xs },
    tiles: { flexDirection: 'row', gap: space.md },
    tile: {
      flex: 1,
      backgroundColor: colors.white,
      borderRadius: radius.xl,
      paddingVertical: space.lg,
      alignItems: 'center',
      gap: space.sm,
      ...elevation('card', colors.shadow),
    },
    tileLabel: { fontSize: 14, fontWeight: '700', color: colors.navy },
    card: {
      backgroundColor: colors.white,
      borderRadius: radius.xl,
      paddingHorizontal: space.lg,
      overflow: 'hidden',
      ...elevation('card', colors.shadow),
    },
    sectionTitle: { fontSize: 17, fontWeight: '800', color: colors.navy },
    settingsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: space.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.gray200,
    },
    lastRow: { borderBottomWidth: 0 },
    rowLeft: { flexDirection: 'row', alignItems: 'center', gap: space.md },
    rowIcon: {
      width: 34,
      height: 34,
      borderRadius: radius.md,
      backgroundColor: colors.gray100,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowLabel: { fontSize: 15, fontWeight: '600', color: colors.navy },
    rowValue: { fontSize: 15, color: colors.textLight },
    signOut: {
      flexDirection: 'row',
      gap: space.sm,
      backgroundColor: colors.gray100,
      borderRadius: radius.pill,
      height: 54,
      alignItems: 'center',
      justifyContent: 'center',
    },
    signOutText: { color: colors.navy, fontSize: 16, fontWeight: '700' },
    deleteAccount: {
      paddingVertical: 12,
      alignItems: 'center',
      minHeight: 48,
      justifyContent: 'center',
    },
    deleteError: { color: colors.danger, fontSize: 14, lineHeight: 20, textAlign: 'center' },
    deleteAccountText: {
      color: colors.danger,
      fontSize: 14,
      fontWeight: '600',
    },
  });
