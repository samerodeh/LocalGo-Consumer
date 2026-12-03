import { useEffect, useState } from 'react';
import { StyleSheet, View, type ViewStyle, type StyleProp } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import type { IoniconName } from '../types';

interface Props {
  urlString: string | null;
  fallbackIcon: IoniconName;
  style?: StyleProp<ViewStyle>;
  iconSize?: number;
  borderRadius?: number;
  /** Bump for above-the-fold imagery (restaurant heroes); defaults to normal. */
  priority?: 'low' | 'normal' | 'high';
  /**
   * `cover` fills the frame (real food photos). `contain` shows the whole
   * picture on a light plate — for product shots like cans or cut-out pizzas,
   * which `cover` slices into strips.
   */
  fit?: 'cover' | 'contain';
  /** Breathing room around a `contain` photo, in px. */
  inset?: number;
  /** No backdrop or edge at all — for transparent cut-outs floating on a coloured surface. */
  bare?: boolean;
}

/**
 * Async remote image with a graceful icon fallback — mirrors the SwiftUI RemoteImage.
 *
 * Backed by expo-image rather than RN's Image: every URL is cached
 * memory+disk (`cachePolicy`), so each photo downloads once per install
 * instead of once per mount — the difference between a spinner-y list and an
 * instant one on Android, where bare RN Image has no disk cache at all. The
 * icon tile renders underneath and the photo fades in over it, so loading,
 * loaded, and failed states all look intentional without extra state.
 */
export function RemoteImage({
  urlString,
  fallbackIcon,
  style,
  iconSize = 24,
  borderRadius = 0,
  priority = 'normal',
  fit = 'cover',
  inset,
  bare = false,
}: Props) {
  const { colors } = useTheme();
  const [failed, setFailed] = useState(false);
  // Hide the fallback icon once the photo is in, so it can't show through
  // transparent cut-outs.
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    setLoaded(false);
    setFailed(false);
  }, [urlString]);

  return (
    <View
      style={[
        styles.container,
        bare
          ? { backgroundColor: 'transparent', borderRadius }
          : fit === 'contain'
            ? {
                backgroundColor: colors.plate,
                borderRadius,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: colors.gray200,
              }
            : { backgroundColor: colors.gray100, borderRadius },
        style,
      ]}
    >
      {loaded ? null : <Ionicons name={fallbackIcon} size={iconSize} color={colors.orange} />}
      {urlString && !failed ? (
        <Image
          source={{ uri: urlString }}
          style={
            fit === 'contain'
              ? {
                  position: 'absolute',
                  top: inset ?? 8,
                  left: inset ?? 8,
                  right: inset ?? 8,
                  bottom: inset ?? 8,
                }
              : [StyleSheet.absoluteFill, { borderRadius }]
          }
          contentFit={fit}
          cachePolicy="memory-disk"
          priority={priority}
          transition={150}
          recyclingKey={urlString}
          onLoad={() => setLoaded(true)}
          onError={() => {
            setLoaded(false);
            setFailed(true);
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
