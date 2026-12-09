import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../src/theme/ThemeContext';
import { radius, space } from '../src/theme/theme';
import { adminReviews, moderateReview, type ModeratedReview } from '../src/lib/reviews';

export default function ReviewAdminScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const [reviews, setReviews] = useState<ModeratedReview[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setReviews(await adminReviews()); setError(null); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load reviews.'); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const decide = async (review: ModeratedReview) => {
    const reason = reasons[review.order_id]?.trim() ?? '';
    if (reason.length < 10) { setError('Add a reason of at least 10 characters.'); return; }
    setBusy(review.order_id); setError(null);
    try {
      await moderateReview(review.order_id, review.status === 'published' ? 'hidden' : 'published', reason);
      setReasons((old) => ({ ...old, [review.order_id]: '' }));
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not update review.'); }
    finally { setBusy(null); }
  };

  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.offWhite }} edges={['top']}>
    <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: space.xxl }}>
      <Pressable onPress={() => router.back()} accessibilityRole="button"><Text style={{ color: colors.orange }}>← Back</Text></Pressable>
      <Text style={{ fontSize: 28, fontWeight: '800', color: colors.navy }}>Review moderation</Text>
      <Text style={{ color: colors.textLight }}>Hide abusive or irrelevant reviews, or restore one after review. Every decision records its reason.</Text>
      {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
      {loading ? <ActivityIndicator color={colors.orange} /> : reviews.length === 0 ?
        <Text style={{ color: colors.textLight }}>No reviews yet.</Text> : reviews.map((review) =>
        <View key={review.order_id} style={{ backgroundColor: colors.white, borderRadius: radius.lg, padding: space.md, gap: space.sm }}>
          <Text style={{ color: colors.navy, fontWeight: '800' }}>{review.merchant_id} · {review.rating}/5 · {review.status}</Text>
          <Text style={{ color: colors.textLight }}>{new Date(review.created_at).toLocaleDateString()} · Order {review.order_id.slice(0, 8)}</Text>
          <Text style={{ color: colors.navy }}>{review.comment || 'No written comment.'}</Text>
          <TextInput multiline maxLength={1000} value={reasons[review.order_id] ?? ''}
            onChangeText={(value) => setReasons((old) => ({ ...old, [review.order_id]: value }))}
            placeholder="Reason for this decision" placeholderTextColor={colors.textLight}
            accessibilityLabel={`Moderation reason for order ${review.order_id.slice(0, 8)}`}
            style={{ borderWidth: 1, borderColor: colors.gray300, borderRadius: radius.md,
              padding: space.md, minHeight: 70, color: colors.navy, textAlignVertical: 'top' }} />
          <Pressable disabled={busy !== null} onPress={() => void decide(review)} accessibilityRole="button"
            style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ color: colors.orange, fontWeight: '700' }}>
              {busy === review.order_id ? 'Saving…' : review.status === 'published' ? 'Hide review' : 'Restore review'}
            </Text>
          </Pressable>
        </View>)}
    </ScrollView>
  </SafeAreaView>;
}
