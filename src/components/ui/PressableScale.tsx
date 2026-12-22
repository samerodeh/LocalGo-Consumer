import { Pressable, type GestureResponderEvent, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { tapFeedback } from '../../lib/haptics';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const RELEASE = { damping: 16, stiffness: 320, mass: 0.6 };

interface Props extends Omit<PressableProps, 'style'> {
  style?: StyleProp<ViewStyle>;
  /** How far the surface shrinks while held. Cards use the default; small buttons can go further. */
  pressedScale?: number;
  /** A light tick on tap. For choices and steppers, not for plain navigation. */
  haptic?: boolean;
}

/**
 * Pressable that dips quickly under the finger and springs back on release.
 * Runs on the UI thread, so it stays smooth while a screen is loading.
 */
export function PressableScale({
  style, pressedScale = 0.97, haptic = false, disabled, onPressIn, onPressOut, onPress, ...rest
}: Props) {
  const held = useSharedValue(0);
  const animated = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - (1 - pressedScale) * held.value }],
  }), [pressedScale]);
  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      onPressIn={(event: GestureResponderEvent) => {
        held.value = withTiming(1, { duration: 90 });
        onPressIn?.(event);
      }}
      onPressOut={(event: GestureResponderEvent) => {
        held.value = withSpring(0, RELEASE);
        onPressOut?.(event);
      }}
      onPress={onPress ? (event: GestureResponderEvent) => {
        if (haptic) tapFeedback();
        onPress(event);
      } : undefined}
      style={[style, animated]}
    />
  );
}
