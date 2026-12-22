import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GradientButton } from './GradientButton';
import { useTheme } from '../theme/ThemeContext';
import { radius, space } from '../theme/theme';
import { ownOrderReview, submitOrderReview, type OwnReview } from '../lib/reviews';
import { API_URL } from '../lib/api';
import type { OrderRecord } from '../types';

export function OrderReviewCard({ order }: { order: OrderRecord }) {
  const { colors } = useTheme();
  const [eligible, setEligible] = useState(false);
  const [existing, setExisting] = useState<OwnReview | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEligible(false);
    setExisting(null);
    setError(null);
    if (order.deliveryStatus !== 'delivered' || !API_URL) return;
    let active = true;
    void ownOrderReview(order.id).then((data) => {
      if (!active) return;
      setEligible(data.eligible);
      setExisting(data.review);
    }).catch(() => { if (active) setError('Reviews are temporarily unavailable.'); });
    return () => { active = false; };
  }, [order.id, order.deliveryStatus]);

  if (order.deliveryStatus !== 'delivered' || !API_URL || (!eligible && !existing && !error)) return null;

  const submit = async () => {
    if (rating < 1 || saving) return;
    setSaving(true);
    setError(null);
    try {
      await submitOrderReview(order.id, rating, comment);
      setExisting({ rating, comment: comment.trim(), status: 'published', created_at: new Date().toISOString() });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your review.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={[styles.card, { backgroundColor: colors.white, borderColor: colors.gray200 }]}>
      <Text style={[styles.title, { color: colors.navy }]}>Review this order</Text>
      {existing ? (
        <>
          <View style={styles.rated} accessible accessibilityLabel={`You rated this ${existing.rating} out of 5`}>
            {[1, 2, 3, 4, 5].map((value) => (
              <Ionicons key={value} name={value <= existing.rating ? 'star' : 'star-outline'} size={20}
                color={value <= existing.rating ? colors.orange : colors.gray400} />
            ))}
          </View>
          {existing.comment ? <Text style={{ color: colors.navy }}>{existing.comment}</Text> : null}
          {existing.status === 'hidden' ? (
            <Text style={{ color: colors.textLight }}>This review is hidden while it is checked.</Text>
          ) : null}
        </>
      ) : eligible ? (
        <>
          <Text style={{ color: colors.textLight }}>How was your experience with {order.restaurantName}?</Text>
          <View style={styles.stars}>
            {([1, 2, 3, 4, 5] as const).map((value) => (
              <Pressable key={value} onPress={() => setRating(value)} style={styles.starButton}
                accessibilityRole="button" accessibilityLabel={`${value} star${value === 1 ? '' : 's'}`}
                accessibilityState={{ selected: rating === value }}>
                <Ionicons name={value <= rating ? 'star' : 'star-outline'} size={28}
                  color={value <= rating ? colors.orange : colors.gray400} />
              </Pressable>
            ))}
          </View>
          <TextInput value={comment} onChangeText={setComment} multiline maxLength={1500}
            placeholder="Tell others what went well or could improve (optional)"
            placeholderTextColor={colors.textLight} accessibilityLabel="Review comment"
            style={[styles.input, { borderColor: colors.gray300, color: colors.navy }]} />
          <GradientButton title="Submit review" onPress={() => void submit()} loading={saving}
            disabled={rating < 1 || saving} />
        </>
      ) : null}
      {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.xl, padding: space.lg, gap: space.md },
  title: { fontSize: 17, fontWeight: '800' },
  rated: { flexDirection: 'row', gap: 4 },
  stars: { flexDirection: 'row', gap: space.sm },
  starButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  input: { borderWidth: 1, borderRadius: radius.md, minHeight: 88, padding: space.md, textAlignVertical: 'top' },
});
