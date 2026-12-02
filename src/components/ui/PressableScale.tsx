import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

interface Props extends Omit<PressableProps, 'style'> {
  style?: StyleProp<ViewStyle>;
  /** How far the surface shrinks while held. Cards use the default; small buttons can go further. */
  pressedScale?: number;
}

/**
 * Pressable that dips slightly while held — the tactile feedback Uber Eats and
 * DoorDash give every tappable card. Answers the user's touch rather than
 * animating on its own.
 */
export function PressableScale({ style, pressedScale = 0.98, disabled, ...rest }: Props) {
  return (
    <Pressable
      {...rest}
      disabled={disabled}
      style={({ pressed }) => [
        style,
        pressed && !disabled ? { transform: [{ scale: pressedScale }], opacity: 0.94 } : null,
      ]}
    />
  );
}
