/**
 * Design tokens mirrored from the SwiftUI app's AppTheme (and the localgo-landing
 * site) so the iOS/Android app reads as the same product.
 */
export const colors = {
  navy: '#0F172A',
  navyDeep: '#020617',
  navyMid: '#1E293B',

  orange: '#F97316',
  orangeLight: '#FB923C',
  orangeDark: '#EA580C',

  offWhite: '#F8FAFC',
  white: '#FFFFFF',
  gray100: '#F1F5F9',
  gray200: '#E2E8F0',
  gray300: '#CBD5E1',
  gray400: '#94A3B8',
  textLight: '#64748B',
  danger: '#DC2626',
  star: '#FACC15',

  // Semantic tints — solid colours (not rgba) so they read the same on any surface.
  orangeTint: '#FFF1E6',
  success: '#16A34A',
  successTint: '#DCFCE7',
  dangerTint: '#FEE2E2',
  /** Shadow colour for elevated surfaces. */
  shadow: '#0F172A',
  /** Dark scrim laid over photography so white text stays legible. */
  scrim: 'rgba(2,6,23,0.62)',
  /** Frosted circle behind icon buttons that float on photos. */
  glass: 'rgba(255,255,255,0.92)',
  /** Text/icons that sit on the orange accent or on a scrim. */
  onAccent: '#FFFFFF',

  /** Backdrop for product shots shot on white (cans, cut-out pizzas). Stays light in dark mode so the photo's own white edge blends in. */
  plate: '#FFFFFF',
  /** Deep brand surface for hero headers and feature banners — the same in both themes. */
  heroInk: '#0B1220',
  heroInk2: '#1F2A44',
  heroText: '#F8FAFC',
  heroMuted: '#A5B4CB',

  // Warm tints for category tiles and restaurant posters (cycled, never meaningful on their own).
  tintPeach: '#FFEDD5',
  tintButter: '#FEF3C7',
  tintRose: '#FFE4E6',
  tintMint: '#DCFCE7',
  tintSky: '#E0F2FE',
} as const;

/** The tint cycle, in order. */
export const tintKeys = ['tintPeach', 'tintButter', 'tintRose', 'tintMint', 'tintSky'] as const;

/** The orange → orangeDark accent gradient used on primary buttons and CTAs. */
export const accentGradient = [colors.orange, colors.orangeDark] as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  /** Hero imagery and bottom sheets. */
  xxl: 28,
  /** Chips, steppers, search bars, floating bars. */
  pill: 999,
} as const;

/** 4-pt spacing scale. Screens use `space.lg` as their horizontal gutter. */
export const space = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

/**
 * Body type scale (system font). Display headings use `DisplayText` +
 * Barlow Condensed instead; these cover everything else so screens stop
 * inventing one-off sizes.
 */
export const type = {
  caption: { fontSize: 12, lineHeight: 16 },
  footnote: { fontSize: 13, lineHeight: 18 },
  body: { fontSize: 15, lineHeight: 21 },
  bodyStrong: { fontSize: 15, lineHeight: 21, fontWeight: '600' as const },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '700' as const },
} as const;

/**
 * Two elevation levels only — `card` for resting surfaces, `float` for things
 * that hover over content (cart bar, tab bar, sheets). Keeping it to two stops
 * every surface from inventing its own shadow.
 */
export function elevation(level: 'card' | 'float', shadowColor: string = colors.shadow) {
  return level === 'card'
    ? { shadowColor, shadowOpacity: 0.06, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 2 }
    : { shadowColor, shadowOpacity: 0.16, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 10 };
}

/**
 * Barlow Condensed display font families, registered in the root layout via
 * expo-font. Used for logos, section titles, and hero numbers.
 */
export const fonts = {
  displayBlack: 'BarlowCondensed-Black',
  displayExtraBold: 'BarlowCondensed-ExtraBold',
  displayBold: 'BarlowCondensed-Bold',
  displaySemiBold: 'BarlowCondensed-SemiBold',
} as const;
