// Presentation-only helpers for the Home screen: they derive browsing shelves
// from the static catalogs and never touch cart, order or pricing state.
import { restaurants } from '../../data/restaurants';
import { menuCategoriesForRestaurant, menuItemsForRestaurant } from '../../data/menu';
import type { IoniconName, MenuItem, Restaurant } from '../../types';

export interface CategoryTile {
  /** The menu category name, also used as the search query when tapped. */
  label: string;
  imageURL: string | null;
  icon: IoniconName;
}

export interface DishPick {
  item: MenuItem;
  restaurant: Restaurant;
}

/** One tile per distinct menu category across every partner, photo from its first pictured item. */
export function categoryTiles(): CategoryTile[] {
  const seen = new Map<string, CategoryTile>();
  for (const r of restaurants.filter((x) => x.hasMenu)) {
    const items = menuItemsForRestaurant(r.id);
    for (const category of menuCategoriesForRestaurant(r.id)) {
      if (seen.has(category.toLowerCase())) continue;
      const inCat = items.filter((i) => i.category === category);
      const pictured = inCat.find((i) => i.imageURL) ?? inCat[0];
      if (!pictured) continue;
      seen.set(category.toLowerCase(), {
        label: category,
        imageURL: pictured.imageURL,
        icon: pictured.icon,
      });
    }
  }
  return [...seen.values()];
}

/** A short shelf of pictured dishes — the first pictured item of each category, interleaved across partners. */
export function quickPicks(limit = 10): DishPick[] {
  const perRestaurant = restaurants
    .filter((r) => r.hasMenu)
    .map((r) => {
      const items = menuItemsForRestaurant(r.id);
      return menuCategoriesForRestaurant(r.id)
        .map((c) => items.find((i) => i.category === c && i.imageURL))
        .filter((i): i is MenuItem => Boolean(i))
        .map((item) => ({ item, restaurant: r }));
    });
  const out: DishPick[] = [];
  for (let i = 0; out.length < limit; i++) {
    let added = false;
    for (const list of perRestaurant) {
      if (list[i]) {
        out.push(list[i]);
        added = true;
        if (out.length >= limit) break;
      }
    }
    if (!added) break;
  }
  return out;
}

/** Dishes whose name or category matches a search query, across every partner. */
export function searchDishes(query: string, limit = 12): DishPick[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const out: DishPick[] = [];
  for (const r of restaurants.filter((x) => x.hasMenu)) {
    for (const item of menuItemsForRestaurant(r.id)) {
      if (item.name.toLowerCase().includes(q) || item.category.toLowerCase().includes(q)) {
        out.push({ item, restaurant: r });
      }
    }
  }
  return out.slice(0, limit);
}

/** Restaurants whose name, cuisine or menu matches a query. */
export function searchRestaurants(query: string): Restaurant[] {
  const q = query.trim().toLowerCase();
  if (!q) return restaurants;
  return restaurants.filter(
    (r) =>
      r.name.toLowerCase().includes(q) ||
      r.cuisine.toLowerCase().includes(q) ||
      (r.hasMenu &&
        menuItemsForRestaurant(r.id).some(
          (i) => i.name.toLowerCase().includes(q) || i.category.toLowerCase().includes(q),
        )),
  );
}

export type SortKey = 'recommended' | 'fastest' | 'nearest' | 'rating';

/** Leading number in a display string ("20 min" → 20, "1.2 km" → 1.2, "400 m" → 0.4). */
function minutes(s: string): number {
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
}
function km(s: string): number {
  const n = parseFloat(s);
  if (!Number.isFinite(n)) return Number.POSITIVE_INFINITY;
  return /km/i.test(s) ? n : n / 1000;
}

export function sortRestaurants(list: Restaurant[], key: SortKey): Restaurant[] {
  const copy = [...list];
  switch (key) {
    case 'fastest':
      return copy.sort((a, b) => minutes(a.deliveryTime) - minutes(b.deliveryTime));
    case 'nearest':
      return copy.sort((a, b) => km(a.distance) - km(b.distance));
    case 'rating':
      return copy.sort((a, b) => parseFloat(b.rating) - parseFloat(a.rating));
    default:
      return copy;
  }
}
