import type { MenuItem } from '../../types';

/**
 * Which way to frame a menu photo. The catalogs mix two kinds of picture:
 * real plated-food photos, which look best filling their frame, and product
 * shots — drinks photographed on white and cut-out PNGs (pizzas, bowls) —
 * which `cover` crops into slivers. Those are shown whole on a light plate.
 */
const PRODUCT_CATEGORIES = /drink|boisson|beverage|soda|juice/i;

export function photoFit(imageURL: string | null, category?: string): 'cover' | 'contain' {
  if (!imageURL) return 'cover';
  if (category && PRODUCT_CATEGORIES.test(category)) return 'contain';
  if (/\.png(\?|$)/i.test(imageURL)) return 'contain';
  return 'cover';
}

export const itemFit = (item: MenuItem) => photoFit(item.imageURL, item.category);
