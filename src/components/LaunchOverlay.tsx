import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing, runOnJS, useAnimatedStyle, useSharedValue, withDelay, withTiming,
} from 'react-native-reanimated';
import { colors, fonts } from '../theme/theme';

/**
 * The opening moment: the wordmark settles on brand orange, then the colour
 * lifts away to the app. It waits only for the session check, never for the
 * network, and is gone in under a second once the app is ready.
 */
export function LaunchOverlay({ ready }: { ready: boolean }) {
  const [gone, setGone] = useState(false);
  const mark = useSharedValue(0);
  const exit = useSharedValue(0);

  useEffect(() => { mark.value = withTiming(1, { duration: 380, easing: Easing.out(Easing.cubic) }); }, [mark]);
  useEffect(() => {
    if (!ready) return;
    exit.value = withDelay(360, withTiming(1, { duration: 320, easing: Easing.inOut(Easing.cubic) }, (done) => {
      if (done) runOnJS(setGone)(true);
    }));
    // If the animation is interrupted, never leave the app covered.
    const fallback = setTimeout(() => setGone(true), 1200);
    return () => clearTimeout(fallback);
  }, [ready, exit]);

  const cover = useAnimatedStyle(() => ({ opacity: 1 - exit.value }));
  const word = useAnimatedStyle(() => ({
    opacity: mark.value,
    transform: [{ translateY: (1 - mark.value) * 14 }, { scale: 1 + exit.value * 0.12 }],
  }));
  if (gone) return null;
  return (
    <Animated.View pointerEvents={ready ? 'none' : 'auto'} style={[StyleSheet.absoluteFill, styles.cover, cover]}>
      <View accessible accessibilityLabel="LocalGO">
        <Animated.Text style={[styles.word, word]}>
          Local<Animated.Text style={{ color: colors.navyDeep }}>GO</Animated.Text>
        </Animated.Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  cover: { backgroundColor: colors.orange, alignItems: 'center', justifyContent: 'center', zIndex: 100 },
  word: { fontFamily: fonts.displayBlack, fontSize: 64, color: colors.onAccent, letterSpacing: -0.5 },
});
