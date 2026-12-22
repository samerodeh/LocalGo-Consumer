// Warms the photos the customer is about to see, in the exact sizes the
// screens request, so they come from the cache instead of the network.
import { Image } from 'expo-image';
import { alTaib } from '../data/restaurants';
import { menuCategoriesForRestaurant, menuItemsForRestaurant } from '../data/menu';
import { imageVariant } from './imageVariant';

let started = false;

export function warmImageCache(): void {
  if (started) return;
  started = true;
  const items = menuItemsForRestaurant(alTaib.id);
  // Home first: hero, logo, and the first pictured dish of each category.
  const home = [
    imageVariant(alTaib.heroImageURL, 'small'),
    imageVariant(alTaib.logoURL, 'thumb'),
    ...menuCategoriesForRestaurant(alTaib.id)
      .map((c) => imageVariant(items.find((i) => i.category === c && i.imageURL)?.imageURL ?? null, 'small')),
  ];
  // Then the top of the menu.
  const menu = items.slice(0, 16).map((item) => imageVariant(item.imageURL, 'small'));
  const unique = (urls: (string | null)[]) => [...new Set(urls.filter((u): u is string => Boolean(u)))];
  // Fire-and-forget: a miss just loads on demand later.
  void Image.prefetch(unique(home), { cachePolicy: 'memory-disk' })
    .catch(() => false)
    .then(() => Image.prefetch(unique(menu), { cachePolicy: 'memory-disk' }))
    .catch(() => false);
}
