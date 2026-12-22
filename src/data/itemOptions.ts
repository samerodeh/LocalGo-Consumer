import type { MenuItem } from '../types';

export interface OptionGroup {
  title: string;
  max: number;
  choices: string[];
}

/** Al Taib's own bowl list, as published on altaib.ca (checked 2026-12-22). */
const BOWL_CHOICES = [
  'Tabbouleh Salad', 'Tuna Salad', 'Crab Salad', 'Tofu Salad', 'Legumes Salad', 'Quinoa Salad',
  'Beet Salad', 'Fattoush Salad', 'Greek Salad', 'Spinach and Carrot Salad', 'Soup',
  'Vegetarian Lasagna', 'Rice with Vegetables', 'Vegetarian Couscous', 'Garlic Potatoes', 'Eggplant',
  'Cauliflower', 'Lebanese Omelette', 'Baked Chicken', 'Fish', 'Hard Egg', 'Olives (green, black)',
  'Seasonal Fruits', 'Cheesecake', 'Chocolate Log',
];

const OPTIONS: Record<string, OptionGroup> = {
  'create-your-bowl-500-g': { title: 'Choose what goes in', max: 5, choices: BOWL_CHOICES },
  'create-your-bowl-1-kg': { title: 'Choose what goes in', max: 10, choices: BOWL_CHOICES },
};

/** The required choices for an item, or null when it is ordered as is. */
export function optionsFor(item: Pick<MenuItem, 'id'>): OptionGroup | null {
  return OPTIONS[item.id] ?? null;
}

/** What the customer asked for on one cart line. */
export interface ItemRequest {
  choices: string[];
  note: string;
}

export const MAX_NOTE_LENGTH = 200;

/** One readable line for the cart, the receipt, the restaurant and the driver. */
export function requestText(request: ItemRequest | undefined): string {
  if (!request) return '';
  const note = request.note.trim().slice(0, MAX_NOTE_LENGTH);
  return [request.choices.join(', '), note ? `Note: ${note}` : ''].filter(Boolean).join('. ');
}

export function needsChoices(item: Pick<MenuItem, 'id'>, request: ItemRequest | undefined): boolean {
  return optionsFor(item) !== null && !request?.choices.length;
}
