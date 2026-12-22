import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { radius, space } from '../theme/theme';
import { DisplayText } from './DisplayText';
import { BottomSheet } from './ui/BottomSheet';
import { PressableScale } from './ui/PressableScale';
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
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <BottomSheet visible={visible} onClose={onCancel} style={styles.sheet}>
      <DisplayText size={30} weight="bold" accessibilityRole="header">
        {title}
      </DisplayText>
      {message ? <Text style={styles.message}>{message}</Text> : null}
      <View style={styles.actions}>
        <PressableScale
          haptic
          style={[styles.button, destructive ? styles.destructive : styles.confirm]}
          onPress={onConfirm}
          accessibilityRole="button"
        >
          <Text style={styles.confirmText}>{confirmLabel}</Text>
        </PressableScale>
        <PressableScale style={[styles.button, styles.cancel]} onPress={onCancel} accessibilityRole="button">
          <Text style={styles.cancelText}>{cancelLabel}</Text>
        </PressableScale>
      </View>
    </BottomSheet>
  );
}

const makeStyles = (colors: ThemePalette) =>
  StyleSheet.create({
    sheet: { paddingHorizontal: space.xxl, gap: space.sm },
    message: { fontSize: 15, color: colors.textLight, lineHeight: 22 },
    actions: { gap: space.sm, marginTop: space.lg },
    button: { height: 54, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
    cancel: { backgroundColor: colors.gray100 },
    cancelText: { fontSize: 16, fontWeight: '700', color: colors.navy },
    confirm: { backgroundColor: colors.orange },
    destructive: { backgroundColor: colors.danger },
    confirmText: { fontSize: 16, fontWeight: '700', color: colors.onAccent },
  });
