import { API_URL } from './api';
import { clearLiveMenu, setLiveMenu } from '../data/menu';

export async function refreshLiveMenu(): Promise<void> {
  if (!API_URL) throw new Error('Menu service is unavailable.');
  try {
    const response = await fetch(`${API_URL}/v1/catalog/products`, { cache: 'no-store' });
    if (!response.ok) throw new Error('Could not load current menu.');
    const products = await response.json();
    if (!Array.isArray(products)) throw new Error('Menu service returned invalid data.');
    setLiveMenu(products);
  } catch (cause) {
    clearLiveMenu();
    throw cause;
  }
}
