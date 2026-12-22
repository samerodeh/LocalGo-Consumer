import { memo, useEffect, useState } from 'react';
import { StyleSheet, View, type ViewStyle, type StyleProp } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { Image } from 'expo-image';
import { useTheme } from '../theme/ThemeContext';
import { imageVariant, sizeForWidth, type ImageSize } from '../lib/imageVariant';
import type { IoniconName } from '../types';
import { Icon } from './ui/Icon';

interface Props {
  urlString: string | null;
  /** Kept for catalog data; every missing photo shows the same quiet mark. */
  fallbackIcon?: IoniconName;
  style?: StyleProp<ViewStyle>;
  iconSize?: number;
  borderRadius?: number;
  /** Bump for above-the-fold imagery (restaurant heroes); defaults to normal. */
  priority?: 'low' | 'normal' | 'high';
  /** `cover` fills the frame. `contain` shows the whole picture on a light plate. */
  fit?: 'cover' | 'contain';
  /** Breathing room around a `contain` photo, in px. */
  inset?: number;
  /** No backdrop or edge at all, for cut-outs floating on a coloured surface. */
  bare?: boolean;
  /** Overrides the copy chosen from the frame's width. */
  size?: ImageSize;
  /** False while the photo is far off-screen: holds the frame, skips the download. */
  load?: boolean;
}

/**
 * Remote photo that downloads the copy sized for its frame, is cached in
 * memory and on disk, and holds its place with a soft pulse until it arrives.
 */
export const RemoteImage = memo(function RemoteImage({
  urlString, style, iconSize = 22, borderRadius = 0, priority = 'normal',
  fit = 'cover', inset = 8, bare = false, size, load = true,
}: Props) {
  const { colors } = useTheme();
  const width = StyleSheet.flatten(style)?.width;
  const wanted = size ?? (typeof width === 'number' ? sizeForWidth(width) : 'small');
  // 0: sized copy, 1: original (a few photos have no copies), 2: nothing worked.
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { setAttempt(0); setLoaded(false); }, [urlString]);

  const uri = attempt === 0 ? imageVariant(urlString, wanted) : attempt === 1 ? imageVariant(urlString, 'full') : null;
  const missing = !uri;
  const backdrop = bare ? 'transparent' : fit === 'contain' && loaded ? colors.plate : colors.gray100;

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: backdrop, borderRadius },
        !bare && fit === 'contain' && loaded
          ? { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.gray200 } : null,
        style,
      ]}
    >
      {missing && !bare ? <Icon name="restaurant-outline" size={iconSize} color={colors.gray400} /> : null}
      {!missing && !loaded && !bare ? <Pulse color={colors.gray200} /> : null}
      {uri && load ? (
        <Image
          source={{ uri }}
          style={fit === 'contain'
            ? { position: 'absolute', top: inset, left: inset, right: inset, bottom: inset }
            : [StyleSheet.absoluteFill, { borderRadius }]}
          contentFit={fit}
          cachePolicy="memory-disk"
          priority={priority}
          transition={120}
          recyclingKey={uri}
          onLoad={() => setLoaded(true)}
          onError={() => { setLoaded(false); setAttempt((n) => Math.min(n + 1, 2)); }}
        />
      ) : null}
    </View>
  );
});

function Pulse({ color }: { color: string }) {
  const t = useSharedValue(0.35);
  useEffect(() => { t.value = withRepeat(withTiming(1, { duration: 700 }), -1, true); }, [t]);
  const animated = useAnimatedStyle(() => ({ opacity: t.value }));
  return <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: color }, animated]} />;
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
