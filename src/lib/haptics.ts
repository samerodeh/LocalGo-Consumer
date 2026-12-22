// Light touch feedback. Never throws: web and devices without a taptic engine
// simply do nothing.
import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';

const enabled = Platform.OS === 'ios' || Platform.OS === 'android';

/** A choice changed: chips, tabs, steppers. */
export function tapFeedback(): void {
  if (enabled) void Haptics.selectionAsync().catch(() => {});
}

/** Something landed: item added, address saved, order placed. */
export function successFeedback(): void {
  if (enabled) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}
