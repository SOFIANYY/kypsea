import { useEffect, useLayoutEffect, useState } from "react";
import { ActivityIndicator, FlatList, Image, Pressable, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { useTranslation } from "react-i18next";
import { api, type Spot } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { errorMessage } from "../../lib/errors";
import { spotPlace } from "../../lib/format";
import { priceLabels } from "../../lib/pricing";

const GREEN = "#0F3D2E";
const MUTED = "#6B6458";

export default function ListingsScreen() {
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const id = Number(userId);
  const { t } = useTranslation();
  const { token } = useAuth();
  const navigation = useNavigation();
  const [name, setName] = useState("");
  const [spots, setSpots] = useState<Spot[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useLayoutEffect(() => {
    navigation.setOptions({ title: name ? t("spot.listTitle", { name }) : t("nav.profile") });
  }, [navigation, name, t]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.profile(id), api.userSpots(id, token)])
      .then(([person, listed]) => {
        if (cancelled) return;
        setName(person.profile.displayName);
        setSpots(listed.spots);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err, t));
      });
    return () => {
      cancelled = true;
    };
  }, [id, t, token]);

  if (!spots && !error) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={GREEN} />
      </View>
    );
  }

  return (
    <FlatList
      data={spots ?? []}
      keyExtractor={(spot) => String(spot.id)}
      contentContainerStyle={styles.list}
      ListHeaderComponent={error ? <Text style={styles.error}>{error}</Text> : undefined}
      ListEmptyComponent={<Text style={styles.empty}>{t("spot.empty")}</Text>}
      renderItem={({ item }) => (
        <Pressable style={styles.card} onPress={() => router.push(`/spots/${item.id}`)}>
          {item.photos[0] ? (
            <Image source={{ uri: item.photos[0].url }} style={styles.photo} />
          ) : (
            <View style={styles.photo} />
          )}
          <View style={styles.body}>
            <Text style={styles.title}>{item.title}</Text>
            <Text style={styles.meta}>
              {spotPlace(item, t("spot.approximate"))}
            </Text>
            <Text style={styles.price}>{priceLabels(item, t).join(" · ")}</Text>
          </View>
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  list: { padding: 16, gap: 12 },
  card: { flexDirection: "row", backgroundColor: "#fff", borderRadius: 16, overflow: "hidden" },
  photo: { width: 108, height: 96, backgroundColor: "#E7E1D6" },
  body: { flex: 1, padding: 12, gap: 4, justifyContent: "center" },
  title: { color: GREEN, fontWeight: "800", fontSize: 16 },
  meta: { color: MUTED, fontSize: 13 },
  price: { color: "#1B1B1B", fontWeight: "700" },
  empty: { color: MUTED, textAlign: "center", marginTop: 24 },
  error: { color: "#A33B2B", marginBottom: 8 },
});
