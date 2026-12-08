import { useEffect, useState } from 'react';
import { Image, Text, type ImageStyle, type StyleProp } from 'react-native';
import { signedOrderPhoto } from '../lib/orderPhotos';
import { useTheme } from '../theme/ThemeContext';

export function OrderProofImage({ reference, orderId, style }: {
  reference: string; orderId: string; style: StyleProp<ImageStyle>;
}) {
  const { colors } = useTheme();
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setUrl(null); setFailed(false);
    void signedOrderPhoto(reference, orderId).then((resolved) => {
      if (active) { if (resolved) setUrl(resolved); else setFailed(true); }
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [reference, orderId]);
  if (failed) {
    return <Text style={{ color: colors.textLight }}>Photo unavailable</Text>;
  }
  if (!url) return null;
  return <Image source={{ uri: url }} style={style} resizeMode="cover"
    accessibilityLabel="Delivery proof photo" onError={() => setFailed(true)} />;
}
