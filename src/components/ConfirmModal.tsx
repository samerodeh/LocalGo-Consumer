import { useMemo } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { elevation, radius, space } from '../theme/theme';
import { DisplayText } from './DisplayText';
import { useTheme, type ThemePalette } from '../theme/ThemeContext';

interface Props {
  visible: boolean;
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Style the confirm button as a destructive (red) action. */
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * A themed two-button confirmation dialog. Replaces `Alert.alert(..., buttons)`,
 * whose multi-button form silently no-ops on React Native Web — which is why the
 * old Sign Out / checkout confirms never fired in the browser. Works identically
 * on iOS, Android, and web.
 */
export function ConfirmModal({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  onConfirm,
  onCancel,
}: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      <Pressable style={styles.backdrop} onPress={onCancel} accessibilityLabel={cancelLabel}>
        {/* Stop taps inside the sheet from dismissing. */}
        <Pressable
          style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, space.lg) + space.sm }]}
          onPress={() => {}}
          accessibilityViewIsModal
        >
          <View style={styles.handle} />
          <DisplayText size={30} weight="bold" accessibilityRole="header">
            {title}
          </DisplayText>
          {message ? <Text style={styles.message}>{message}</Text> : null}
          <View style={styles.actions}>
            <Pressable
              style={({ pressed }) => [
                styles.button,
                destructive ? styles.destructive : styles.confirm,
                pressed && styles.pressed,
              ]}
              onPress={onConfirm}
              accessibilityRole="button"
            >
              <Text style={styles.confirmText}>{confirmLabel}</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.button, styles.cancel, pressed && styles.pressed]}
              onPress={onCancel}
              accessibilityRole="button"
            >
              <Text style={styles.cancelText}>{cancelLabel}</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const makeStyles = (colors: ThemePalette) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: colors.scrim,
      justifyContent: 'flex-end',
    },
    sheet: {
      width: '100%',
      maxWidth: 560,
      alignSelf: 'center',
      backgroundColor: colors.white,
      borderTopLeftRadius: radius.xxl,
      borderTopRightRadius: radius.xxl,
      paddingHorizontal: space.xxl,
      paddingTop: space.md,
      gap: space.sm,
      ...elevation('float', colors.shadow),
    },
    handle: {
      alignSelf: 'center',
      width: 40,
      height: 5,
      borderRadius: 3,
      backgroundColor: colors.gray300,
      marginBottom: space.md,
    },
    message: { fontSize: 15, color: colors.textLight, lineHeight: 22 },
    actions: { gap: space.sm, marginTop: space.lg },
    button: { height: 54, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
    pressed: { opacity: 0.85, transform: [{ scale: 0.99 }] },
    cancel: { backgroundColor: colors.gray100 },
    cancelText: { fontSize: 16, fontWeight: '700', color: colors.navy },
    confirm: { backgroundColor: colors.orange },
    destructive: { backgroundColor: colors.danger },
    confirmText: { fontSize: 16, fontWeight: '700', color: colors.onAccent },
  });
