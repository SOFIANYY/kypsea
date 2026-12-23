import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTranslation } from "react-i18next";
import { Avatar } from "../../components/Avatar";
import { MAX_REVIEW_PHOTOS, PhotoPicker, type DraftPhoto } from "../../components/PhotoPicker";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { errorMessage } from "../../lib/errors";

const GREEN = "#0F3D2E";
const CREAM = "#F4EFE6";
const STAR = "#E0A526";

export default function ReviewScreen() {
  const { t } = useTranslation();
  const { rentalId, name } = useLocalSearchParams<{ rentalId: string; name?: string }>();
  const { token } = useAuth();
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [photos, setPhotos] = useState<DraftPhoto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!token) return;
    try {
      setBusy(true);
      setError(null);
      await api.review(token, Number(rentalId), {
        rating,
        comment,
        photos: photos.map((photo) => photo.uri),
      });
      router.back();
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      {name ? (
        <View style={styles.who}>
          <Avatar name={name} size={64} />
          <Text style={styles.name}>{name}</Text>
        </View>
      ) : null}
      <View style={styles.stars}>
        {[1, 2, 3, 4, 5].map((value) => (
          <Pressable
            key={value}
            onPress={() => setRating(value)}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={t("review.star", { count: value })}
          >
            <Ionicons name={value <= rating ? "star" : "star-outline"} size={44} color={STAR} />
          </Pressable>
        ))}
      </View>
      <TextInput
        style={styles.input}
        placeholder={t("review.comment")}
        value={comment}
        onChangeText={setComment}
        multiline
        maxLength={500}
      />
      <PhotoPicker
        photos={photos}
        onChange={setPhotos}
        max={MAX_REVIEW_PHOTOS}
        showCover={false}
        hintKey="review.photosHint"
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable style={[styles.cta, rating === 0 && styles.ctaDisabled]} onPress={submit} disabled={busy || rating === 0}>
        {busy ? <ActivityIndicator color={CREAM} /> : <Text style={styles.ctaText}>{t("review.send")}</Text>}
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 20, gap: 20, paddingBottom: 40 },
  who: { alignItems: "center", gap: 8, marginTop: 8 },
  name: { fontSize: 18, fontWeight: "800", color: "#1B1B1B" },
  stars: { flexDirection: "row", justifyContent: "center", gap: 8 },
  input: {
    backgroundColor: "#fff",
    borderRadius: 12,
    padding: 14,
    minHeight: 110,
    textAlignVertical: "top",
    borderWidth: 1,
    borderColor: "#E6DED1",
  },
  error: { color: "#A33B2B" },
  cta: {
    backgroundColor: GREEN,
    borderRadius: 14,
    minHeight: 50,
    alignItems: "center",
    justifyContent: "center",
  },
  ctaDisabled: { opacity: 0.4 },
  ctaText: { color: CREAM, fontWeight: "700", fontSize: 16 },
});
