import { useEffect, useLayoutEffect, useState } from "react";
import { ActivityIndicator, FlatList, Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { useTranslation } from "react-i18next";
import { Avatar } from "../../components/Avatar";
import { PhotoLightbox } from "../../components/PhotoLightbox";
import { Stars } from "../../components/RatingBadge";
import { api, type Review, type Role, type SpotPhoto } from "../../lib/api";
import { errorMessage } from "../../lib/errors";
import { formatDate } from "../../lib/format";

const GREEN = "#0F3D2E";
const MUTED = "#6B6458";

function ReviewPhotos({ photos }: { photos: SpotPhoto[] }) {
  const { t } = useTranslation();
  const [preview, setPreview] = useState<number | null>(null);
  if (!photos.length) return null;
  return (
    <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photos}>
        {photos.map((photo, index) => (
          <Pressable
            key={photo.id}
            onPress={() => setPreview(index)}
            accessibilityRole="button"
            accessibilityLabel={t("map.openPhoto")}
          >
            <Image source={{ uri: photo.url }} style={styles.photo} />
          </Pressable>
        ))}
      </ScrollView>
      <PhotoLightbox uris={photos.map((photo) => photo.url)} index={preview} onClose={() => setPreview(null)} />
    </>
  );
}

export default function ReviewsScreen() {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const params = useLocalSearchParams<{ userId: string; role?: string; name?: string }>();
  const userId = Number(params.userId);
  const role: Role = params.role === "renter" ? "renter" : "owner";
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useLayoutEffect(() => {
    navigation.setOptions({ title: role === "owner" ? t("reviews.asOwner") : t("reviews.asRenter") });
  }, [navigation, role, t]);

  useEffect(() => {
    api
      .reviews(userId, role)
      .then((result) => setReviews(result.reviews))
      .catch((err) => setError(errorMessage(err, t)));
  }, [userId, role, t]);

  if (!reviews) {
    return (
      <View style={styles.center}>
        {error ? <Text style={styles.error}>{error}</Text> : <ActivityIndicator color={GREEN} />}
      </View>
    );
  }

  return (
    <FlatList
      data={reviews}
      keyExtractor={(item) => String(item.id)}
      contentContainerStyle={styles.list}
      ListHeaderComponent={params.name ? <Text style={styles.subtitle}>{params.name}</Text> : undefined}
      ListEmptyComponent={<Text style={styles.empty}>{t("profile.noReviews")}</Text>}
      renderItem={({ item }) => (
        <View style={styles.review}>
          <Pressable style={styles.reviewer} onPress={() => router.push(`/profile/${item.reviewerId}`)}>
            <Avatar name={item.reviewerName} size={36} />
            <View style={styles.reviewerTexts}>
              <Text style={styles.reviewerName} numberOfLines={1}>
                {item.reviewerName}
              </Text>
              <Text style={styles.date}>{formatDate(item.createdAt)}</Text>
            </View>
            <Stars rating={item.rating} />
          </Pressable>
          {item.comment ? <Text style={styles.comment}>{item.comment}</Text> : null}
          <ReviewPhotos photos={item.photos ?? []} />
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  list: { padding: 16, gap: 10 },
  subtitle: { color: MUTED, fontWeight: "600", marginBottom: 2 },
  empty: { color: MUTED, textAlign: "center", paddingTop: 40 },
  review: {
    backgroundColor: "#fff",
    borderRadius: 14,
    padding: 14,
    gap: 8,
    borderWidth: 1,
    borderColor: "#E6DED1",
  },
  reviewer: { flexDirection: "row", alignItems: "center", gap: 10 },
  reviewerTexts: { flex: 1 },
  reviewerName: { fontWeight: "700", color: "#1B1B1B" },
  date: { color: "#8A8276", fontSize: 12 },
  comment: { color: "#1B1B1B", lineHeight: 20 },
  photos: { gap: 8 },
  photo: { width: 88, height: 88, borderRadius: 10, backgroundColor: "#E8E2D6" },
  error: { color: "#A33B2B", textAlign: "center" },
});
