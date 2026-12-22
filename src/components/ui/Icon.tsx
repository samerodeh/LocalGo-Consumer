import type { ComponentProps } from 'react';
import type { StyleProp, TextStyle } from 'react-native';
import { Feather, Ionicons } from '@expo/vector-icons';
import type { IoniconName } from '../../types';

type FeatherName = ComponentProps<typeof Feather>['name'];

/**
 * One line-icon family for the whole app. Screens keep using the familiar
 * names; this maps them onto Feather's thin strokes, and only the glyphs
 * Feather doesn't draw (cutlery, courier, storefront, receipt, Google) come
 * from Ionicons, always in their outline form so the weights match.
 */
const FEATHER: Partial<Record<IoniconName, FeatherName>> = {
  add: 'plus', 'add-outline': 'plus', 'add-circle': 'plus-circle',
  'alert-circle': 'alert-circle', 'arrow-back': 'arrow-left', 'arrow-forward': 'arrow-right',
  'arrow-up': 'arrow-up', 'bag-handle': 'shopping-bag', 'bag-handle-outline': 'shopping-bag',
  briefcase: 'briefcase', 'business-outline': 'briefcase', card: 'credit-card',
  'card-outline': 'credit-card', cart: 'shopping-cart', 'chatbox-ellipses-outline': 'message-square',
  'chatbubble-ellipses': 'message-circle', 'chatbubbles-outline': 'message-circle',
  'checkmark-circle': 'check-circle', 'checkmark-circle-outline': 'check-circle',
  'checkmark-sharp': 'check', checkmark: 'check', 'chevron-back': 'chevron-left', 'chevron-down': 'chevron-down',
  'chevron-forward': 'chevron-right', close: 'x', 'close-circle': 'x-circle',
  'cloud-offline-outline': 'cloud-off', 'create-outline': 'edit-2', 'document-text-outline': 'file-text',
  'eye-off-outline': 'eye-off', 'eye-outline': 'eye', flash: 'zap', 'flash-outline': 'zap',
  'flask-outline': 'info', 'heart-outline': 'heart', 'help-circle-outline': 'help-circle',
  home: 'home', 'home-outline': 'home', 'information-circle-outline': 'info', location: 'map-pin',
  'location-outline': 'map-pin', 'lock-closed': 'lock', 'lock-closed-outline': 'lock',
  'log-out-outline': 'log-out', 'mail-open': 'mail', 'mail-outline': 'mail', moon: 'moon',
  'moon-outline': 'moon', navigate: 'navigation', 'navigate-outline': 'navigation',
  'notifications-outline': 'bell', person: 'user', 'person-circle-outline': 'user',
  'person-outline': 'user', 'pricetag-outline': 'tag', remove: 'minus', 'remove-circle': 'minus-circle',
  search: 'search', settings: 'settings', 'settings-outline': 'settings',
  'shield-checkmark-outline': 'shield', sparkles: 'thumbs-up', 'sparkles-outline': 'thumbs-up',
  time: 'clock', 'time-outline': 'clock', 'trash-outline': 'trash-2',
};

/** Filled Ionicons whose outline version sits better beside Feather. */
const OUTLINE: Partial<Record<IoniconName, IoniconName>> = {
  bicycle: 'bicycle-outline', cafe: 'cafe-outline', 'fast-food': 'restaurant-outline',
  'fast-food-outline': 'restaurant-outline', fish: 'restaurant-outline', flame: 'restaurant-outline',
  'ice-cream': 'restaurant-outline', leaf: 'leaf-outline', pizza: 'restaurant-outline',
  receipt: 'receipt-outline', restaurant: 'restaurant-outline', storefront: 'storefront-outline',
};

interface Props {
  name: IoniconName;
  size?: number;
  color?: string;
  style?: StyleProp<TextStyle>;
}

export function Icon({ name, size = 20, color, style }: Props) {
  const feather = FEATHER[name];
  if (feather) return <Feather name={feather} size={size} color={color} style={style} />;
  return <Ionicons name={OUTLINE[name] ?? name} size={size} color={color} style={style} />;
}

/** Icon fonts, loaded with the app's own fonts so icons never pop in late. */
export const iconFonts = { ...Feather.font, ...Ionicons.font };
