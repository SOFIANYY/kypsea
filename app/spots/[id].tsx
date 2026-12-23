import { useEffect, useState } from "react";
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { api, type Period, type RateUnit, type Spot } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { errorMessage } from "../../lib/errors";
import { formatNumber, formatRange, spotPlace } from "../../lib/format";
import { priceLabels, rateAmount } from "../../lib/pricing";

const GREEN = "#0F3D2E";
const CREAM = "#F4EFE6";
const MUTED = "#6B6458";

type Stay = "now" | "today" | "tomorrow";

function stayPeriod(stay: Stay): Period {
  const from = new Date();
  if (stay === "now") {
    return { from, to: new Date(from.getTime() + 60 * 60 * 1000) };
  }
  if (stay === "tomorrow") {
    from.setDate(from.getDate() + 1);
    from.setHours(0, 0, 0, 0);
  }
  const to = new Date(from);
  to.setHours(23, 59, 0, 0);
  return { from, to };
}

function spotTags(spot: Spot, t: TFunction) {
  const tags = [t(`spotType.${spot.spotType}`)];
  if (spot.isCovered) tags.push(t("spotTags.covered"));
  if (spot.hasEvCharging) tags.push(t("spotTags.evCharging"));
  if (spot.maxHeightM) tags.push(t("spotTags.maxHeight", { height: formatNumber(spot.maxHeightM) }));
  return tags;
}

export default function SpotScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const spotId = Number(id);
  const { t } = useTranslation();
  const { token, user } = useAuth();
  const [spot, setSpot] = useState<Spot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stay, setStay] = useState<Stay>("now");
  const [rateUnit, setRateUnit] = useState<RateUnit>("hour");
  const [available, setAvailable] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const period = stayPeriod(stay);

  useEffect(() => {
    let cancelled = false;
    api
      .spot(spotId, token)
      .then((result) => {
        if (cancelled) return;
        setSpot(result.spot);
        setRateUnit(result.spot.pricePerHour != null ? "hour" : "day");
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err, t));
      });
    return () => {
      cancelled = true;
    };
  }, [spotId, t, token]);

  useEffect(() => {
    if (!spot) return;
    let cancelled = false;
    setAvailable(null);
    api
      .spotAvailability(spot.id, period)
      .then((result) => {
        if (!cancelled) setAvailable(result.available);
      })
      .catch(() => {
        if (!cancelled) setAvailable(null);
      });
    return () => {
      cancelled = true;
    };
  }, [spot, stay]);

  async function book() {
    if (!spot) return;
    if (!token) {
      router.push("/login");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { conversationId } = await api.bookSpot(token, spot.id, period, rateUnit);
      router.push(`/chat/${conversationId}?title=${encodeURIComponent(spot.ownerName)}`);
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  if (!spot) {
    return (
      <View style={styles.center}>
        {error ? <Text style={styles.error}>{error}</Text> : <ActivityIndicator color={GREEN} />}
      </View>
    );
  }

  const mine = user?.id === spot.ownerId;
  const units = (["hour", "day"] as RateUnit[]).filter((unit) => rateAmount(spot, unit) != null);
  const canBook = spot.available && available === true && !mine;

  return (
    <ScrollView contentContainerStyle={styles.page}>
      {spot.photos[0] ? <Image source={{ uri: spot.photos[0].url }} style={styles.hero} /> : <View style={styles.hero} />}
      <Text style={styles.title}>{spot.title}</Text>
      <Text style={styles.meta}>
        {spotPlace(spot, t("spot.approximate"))}
      </Text>
      <Text style={styles.price}>{priceLabels(spot, t).join(" · ")}</Text>
      <View style={styles.tags}>
        {spotTags(spot, t).map((tag) => (
          <Text key={tag} style={styles.tag}>
            {tag}
          </Text>
        ))}
      </View>
      {spot.description ? <Text style={styles.body}>{spot.description}</Text> : null}
      <Pressable onPress={() => router.push(`/profile/${spot.ownerId}`)}>
        <Text style={styles.owner}>{spot.ownerName}</Text>
      </Pressable>
      <View style={styles.row}>
        {units.map((unit) => (
          <Pressable
            key={unit}
            style={[styles.chip, rateUnit === unit && styles.chipOn]}
            onPress={() => setRateUnit(unit)}
          >
            <Text style={[styles.chipText, rateUnit === unit && styles.chipTextOn]}>
              {unit === "hour" ? t("offer.unitHour") : t("offer.unitDay")}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.row}>
        {(["now", "today", "tomorrow"] as Stay[]).map((choice) => (
          <Pressable
            key={choice}
            style={[styles.chip, stay === choice && styles.chipOn]}
            onPress={() => setStay(choice)}
          >
            <Text style={[styles.chipText, stay === choice && styles.chipTextOn]}>
              {choice === "now" ? t("dates.nowOneHour") : choice === "today" ? t("spot.today") : t("spot.tomorrow")}
            </Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.range}>{formatRange(period.from.toISOString(), period.to.toISOString())}</Text>
      <Text style={available && spot.available ? styles.ok : styles.no}>
        {available == null ? t("spot.checking") : available && spot.available ? t("spot.available") : t("spot.taken")}
      </Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {mine ? null : (
        <Pressable style={[styles.book, (!canBook || busy) && styles.bookOff]} disabled={!canBook || busy} onPress={() => void book()}>
          <Text style={styles.bookText}>{token ? t("map.book") : t("map.signInToBook")}</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  page: { padding: 16, gap: 10, paddingBottom: 32 },
  hero: { width: "100%", height: 220, borderRadius: 16, backgroundColor: "#E7E1D6" },
  title: { color: GREEN, fontSize: 24, fontWeight: "800" },
  meta: { color: MUTED },
  price: { fontWeight: "800", fontSize: 16 },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  tag: { backgroundColor: "#fff", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, color: GREEN, fontWeight: "700" },
  body: { lineHeight: 20 },
  owner: { color: GREEN, fontWeight: "800" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderWidth: 1, borderColor: "#E6DED1", backgroundColor: "#fff", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  chipOn: { backgroundColor: GREEN, borderColor: GREEN },
  chipText: { fontWeight: "700", color: GREEN },
  chipTextOn: { color: CREAM },
  range: { fontWeight: "700" },
  ok: { color: GREEN, fontWeight: "800" },
  no: { color: "#A33B2B", fontWeight: "800" },
  error: { color: "#A33B2B" },
  book: { backgroundColor: GREEN, borderRadius: 14, padding: 14, alignItems: "center" },
  bookOff: { opacity: 0.45 },
  bookText: { color: CREAM, fontWeight: "800" },
});
