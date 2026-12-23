import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import MapView, { Marker, PROVIDER_DEFAULT, Region } from "react-native-maps";
import * as Location from "expo-location";
import { router, useFocusEffect } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar } from "../../components/Avatar";
import { PhotoLightbox } from "../../components/PhotoLightbox";
import { RatingBadge } from "../../components/RatingBadge";
import { api, type Period, type RateUnit, type Spot } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { errorMessage } from "../../lib/errors";
import { formatDayLabel, formatHour, formatNumber, spotPlace } from "../../lib/format";
import { showPricesForDelta } from "../../lib/mapZoom";
import { mapPriceLabel, priceLabels, rateAmount, visibleForRate } from "../../lib/pricing";
import { useSearch } from "../../lib/search";

const PARIS: Region = {
  latitude: 48.8566,
  longitude: 2.3522,
  latitudeDelta: 0.08,
  longitudeDelta: 0.08,
};

const CREAM = "#F4EFE6";
const GREEN = "#0F3D2E";
const MUTED = "#6B6458";
const STACK_METERS = 25;

function spotTags(spot: Spot, t: TFunction) {
  const tags = [t(`spotType.${spot.spotType}`)];
  if (spot.isCovered) tags.push(t("spotTags.covered"));
  if (spot.hasEvCharging) tags.push(t("spotTags.evCharging"));
  if (spot.maxHeightM) tags.push(t("spotTags.maxHeight", { height: formatNumber(spot.maxHeightM) }));
  return tags;
}

function shortDay(date: Date, t: TFunction) {
  const today = new Date();
  const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);
  if (date.toDateString() === today.toDateString()) return t("dates.today");
  if (date.toDateString() === tomorrow.toDateString()) return t("dates.tomorrow");
  return formatDayLabel(date);
}

function describePeriod(period: Period, isNow: boolean, t: TFunction) {
  const hours = `${formatHour(period.from)} → ${formatHour(period.to)}`;
  if (isNow) return { main: t("dates.now"), sub: `→ ${formatHour(period.to)}` };
  if (period.from.toDateString() === period.to.toDateString()) {
    return { main: shortDay(period.from, t), sub: hours };
  }
  return { main: `${shortDay(period.from, t)} → ${shortDay(period.to, t)}`, sub: hours };
}

function distanceMeters(a: Spot, b: Spot) {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const x = dLng * Math.cos(toRad((a.lat + b.lat) / 2));
  return Math.sqrt(x * x + dLat * dLat) * 6371000;
}

function stackSpots(spots: Spot[]) {
  const groups: Spot[][] = [];
  for (const spot of spots) {
    const group = groups.find((items) => items.some((other) => distanceMeters(spot, other) <= STACK_METERS));
    if (group) group.push(spot);
    else groups.push([spot]);
  }
  return groups;
}

function sortByRate(spots: Spot[], unit: RateUnit) {
  return [...spots].sort((a, b) => {
    const left = rateAmount(a, unit) ?? Number.POSITIVE_INFINITY;
    const right = rateAmount(b, unit) ?? Number.POSITIVE_INFINITY;
    return left - right || a.id - b.id;
  });
}

function stackCenter(spots: Spot[]) {
  return {
    latitude: spots.reduce((sum, spot) => sum + spot.lat, 0) / spots.length,
    longitude: spots.reduce((sum, spot) => sum + spot.lng, 0) / spots.length,
  };
}

function PriceMarker({
  id,
  coordinate,
  label,
  count,
  active,
  onPress,
}: {
  id: string;
  coordinate: { latitude: number; longitude: number };
  label: string;
  count: number;
  active: boolean;
  onPress: () => void;
}) {
  const [track, setTrack] = useState(true);

  useEffect(() => {
    setTrack(true);
    const timer = setTimeout(() => setTrack(false), 250);
    return () => clearTimeout(timer);
  }, [label, count, active]);

  return (
    <Marker
      identifier={id}
      coordinate={coordinate}
      onPress={onPress}
      tracksViewChanges={track}
      anchor={{ x: 0.5, y: 1 }}
    >
      <View collapsable={false} style={styles.markerWrap}>
        <View style={[styles.priceChip, active && styles.priceChipActive]}>
          <Text style={styles.priceText}>{label}</Text>
        </View>
        {count > 1 ? (
          <View style={[styles.countBadge, active && styles.countBadgeActive]}>
            <Text style={[styles.countText, active && styles.countTextActive]}>{count}</Text>
          </View>
        ) : null}
      </View>
    </Marker>
  );
}

function InfoRow({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={styles.infoRow}>
      <Ionicons name={icon} size={16} color={MUTED} />
      <Text style={styles.infoText} numberOfLines={2}>
        {text}
      </Text>
    </View>
  );
}

export default function MapScreen() {
  const { t } = useTranslation();
  const { user, token } = useAuth();
  const insets = useSafeAreaInsets();
  const mapRef = useRef<MapView>(null);
  const regionRef = useRef<Region>(PARIS);
  const [spots, setSpots] = useState<Spot[]>([]);
  const [pricesVisible, setPricesVisible] = useState(true);
  const [selected, setSelected] = useState<Spot | null>(null);
  const [pickedStack, setPickedStack] = useState<Spot[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"book" | "chat" | null>(null);
  const [photoIndex, setPhotoIndex] = useState<number | null>(null);
  const [rateUnit, setRateUnit] = useState<RateUnit>("hour");
  const search = useSearch();
  const { currentPeriod } = search;
  const displayedPeriod = currentPeriod();
  const periodText = describePeriod(displayedPeriod, search.isNow, t);

  const loadSpots = useCallback(
    async (region: Region = regionRef.current) => {
      regionRef.current = region;
      const show = showPricesForDelta(region.latitudeDelta);
      setPricesVisible(show);
      if (!show) {
        setSpots([]);
        setSelected(null);
        setPickedStack(null);
        setPhotoIndex(null);
        setLoading(false);
        return;
      }
      try {
        setLoading(true);
        setError(null);
        const result = await api.spots(
          {
            minLat: region.latitude - region.latitudeDelta,
            maxLat: region.latitude + region.latitudeDelta,
            minLng: region.longitude - region.longitudeDelta,
            maxLng: region.longitude + region.longitudeDelta,
          },
          currentPeriod(),
          token
        );
        setSpots(result.spots);
      } catch (err) {
        setError(errorMessage(err, t));
      } finally {
        setLoading(false);
      }
    },
    [t, currentPeriod, token]
  );

  useFocusEffect(
    useCallback(() => {
      loadSpots();
      Location.getForegroundPermissionsAsync().then((permission) => {
        setCanLocate(permission.status === "granted");
      });
    }, [loadSpots])
  );

  useEffect(() => {
    setSelected(null);
    setPickedStack(null);
    setPhotoIndex(null);
  }, [search.isNow, search.chosen]);

  function closeSheet() {
    setSelected(null);
    setPickedStack(null);
    setPhotoIndex(null);
  }

  const [canLocate, setCanLocate] = useState(false);

  const recenter = useCallback(async () => {
    const position = await Location.getCurrentPositionAsync({});
    mapRef.current?.animateToRegion({
      latitude: position.coords.latitude,
      longitude: position.coords.longitude,
      latitudeDelta: 0.04,
      longitudeDelta: 0.04,
    });
  }, []);

  const centerOnUser = useCallback(async () => {
    const permission = await Location.requestForegroundPermissionsAsync();
    const granted = permission.status === "granted";
    setCanLocate(granted);
    if (!granted) return;
    await recenter();
  }, [recenter]);

  useEffect(() => {
    if (search.place) {
      mapRef.current?.animateToRegion({
        latitude: search.place.latitude,
        longitude: search.place.longitude,
        latitudeDelta: 0.04,
        longitudeDelta: 0.04,
      });
    } else {
      centerOnUser();
    }
  }, [search.place, centerOnUser]);

  async function withSpot(action: "book" | "chat", run: (token: string, spot: Spot) => Promise<string>) {
    if (!selected) return;
    if (!token) {
      router.push("/login");
      return;
    }
    try {
      setBusy(action);
      setError(null);
      const path = await run(token, selected);
      closeSheet();
      router.push(path);
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusy(null);
    }
  }

  function chatPath(conversationId: number, spot: Spot, tagSpot: boolean) {
    const params = new URLSearchParams({ title: spot.ownerName });
    if (tagSpot) {
      params.set("spotId", String(spot.id));
      params.set("spotTitle", spot.title);
    }
    return `/chat/${conversationId}?${params}`;
  }

  function openChat() {
    return withSpot("chat", async (authToken, spot) => {
      const { conversationId } = await api.startConversation(authToken, spot.id);
      return chatPath(conversationId, spot, true);
    });
  }

  function book() {
    return withSpot("book", async (authToken, spot) => {
      const { conversationId } = await api.bookSpot(authToken, spot.id, currentPeriod());
      return chatPath(conversationId, spot, false);
    });
  }

  const visibleSpots = spots.filter((spot) => visibleForRate(spot, rateUnit));
  const stacks = stackSpots(visibleSpots).map((group) => sortByRate(group, rateUnit));
  const selectedVisible = selected && visibleForRate(selected, rateUnit) ? selected : null;
  const activeStack = pickedStack
    ? (stacks.find((group) => group.some((spot) => pickedStack.some((item) => item.id === spot.id))) ?? [])
    : [];
  const showPicker = activeStack.length > 1 && !selectedVisible;
  const selectedPrices = selectedVisible ? priceLabels(selectedVisible, t) : [];

  return (
    <View style={styles.screen}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        provider={PROVIDER_DEFAULT}
        initialRegion={PARIS}
        showsUserLocation
        onRegionChangeComplete={(region) => loadSpots(region)}
        onPress={(event) => {
          if (event.nativeEvent.action !== "marker-press") closeSheet();
        }}
      >
        {pricesVisible
          ? stacks.map((group) => {
              const cheapest = group[0];
              const id = `stack-${group.map((spot) => spot.id).join("-")}`;
              return (
                <PriceMarker
                  key={id}
                  id={id}
                  coordinate={stackCenter(group)}
                  label={mapPriceLabel(cheapest, rateUnit, t)}
                  count={group.length}
                  active={activeStack.some((spot) => group.some((item) => item.id === spot.id))}
                  onPress={() => {
                    setPhotoIndex(null);
                    setPickedStack(group);
                    setSelected(group.length === 1 ? cheapest : null);
                  }}
                />
              );
            })
          : null}
      </MapView>

      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        <View style={styles.actions}>
          <Pressable
            style={styles.dates}
            onPress={() => router.push("/search")}
            accessibilityRole="button"
            accessibilityLabel={t("search.when")}
          >
            {loading ? (
              <ActivityIndicator size="small" color={CREAM} />
            ) : (
              <Ionicons name={search.isNow ? "flash" : "calendar-outline"} size={18} color={CREAM} />
            )}
            <View style={styles.datesText}>
              <Text style={styles.datesMain} numberOfLines={1}>
                {periodText.main}
              </Text>
              <Text style={styles.datesSub} numberOfLines={1}>
                {periodText.sub}
              </Text>
            </View>
          </Pressable>
          <Pressable
            style={styles.iconButton}
            onPress={() => router.push("/search")}
            accessibilityRole="button"
            accessibilityLabel={t("search.title")}
            hitSlop={6}
          >
            <Ionicons name="search" size={22} color={CREAM} />
          </Pressable>
        </View>
        <View style={styles.topGap} pointerEvents="none" />
        {user ? (
          <Pressable
            style={styles.iconButton}
            onPress={() => router.push("/offer")}
            accessibilityRole="button"
            accessibilityLabel={t("map.offer")}
            hitSlop={6}
          >
            <Ionicons name="add" size={26} color={CREAM} />
          </Pressable>
        ) : (
          <Pressable style={styles.signIn} onPress={() => router.push("/login")} accessibilityRole="button">
            <Ionicons name="person-circle-outline" size={22} color={GREEN} />
            <Text style={styles.signInText}>{t("auth.signIn")}</Text>
          </Pressable>
        )}
      </View>

      {canLocate ? (
        <Pressable
          style={[styles.locate, { top: insets.top + 64 }]}
          onPress={() => void recenter()}
          accessibilityRole="button"
          accessibilityLabel={t("map.locate")}
        >
          <Ionicons name="locate" size={22} color={CREAM} />
        </Pressable>
      ) : null}

      {!showPicker && !selectedVisible ? (
        <View style={[styles.unitToggle, { bottom: user ? 16 : insets.bottom + 16 }]}>
          {(["hour", "day"] as RateUnit[]).map((unit) => (
            <Pressable
              key={unit}
              style={[styles.unitItem, rateUnit === unit && styles.unitItemActive]}
              onPress={() => setRateUnit(unit)}
              accessibilityRole="button"
              accessibilityLabel={unit === "hour" ? t("offer.unitHour") : t("offer.unitDay")}
            >
              <Text style={[styles.unitText, rateUnit === unit && styles.unitTextActive]}>
                {unit === "hour" ? t("offer.unitHour") : t("offer.unitDay")}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {error && !showPicker && !selectedVisible ? (
        <View style={[styles.banner, { top: insets.top + 68 }]}>
          <Ionicons name="alert-circle-outline" size={18} color="#A33B2B" />
          <Text style={styles.bannerText}>{error}</Text>
        </View>
      ) : null}

      {showPicker || selectedVisible ? (
        <View style={[styles.sheet, { bottom: user ? 12 : insets.bottom + 12 }]}>
          <View style={styles.sheetHeader}>
            {selectedVisible ? (
              <View style={styles.prices}>
                <Text style={styles.price}>{selectedPrices[0]}</Text>
                {selectedPrices[1] ? <Text style={styles.secondaryPrice}>{selectedPrices[1]}</Text> : null}
              </View>
            ) : (
              <Text style={styles.stackLabel}>{t("map.stackedSpots", { count: activeStack.length })}</Text>
            )}
            <Pressable
              onPress={closeSheet}
              accessibilityRole="button"
              accessibilityLabel={t("map.close")}
              hitSlop={10}
            >
              <Ionicons name="close" size={24} color={MUTED} />
            </Pressable>
          </View>
          {activeStack.length > 1 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.stackRow}>
              {activeStack.map((spot) => (
                <Pressable
                  key={spot.id}
                  style={[styles.stackChip, selectedVisible?.id === spot.id && styles.stackChipActive]}
                  onPress={() => {
                    setPhotoIndex(null);
                    setSelected(spot);
                  }}
                >
                  <Text style={[styles.stackPrice, selectedVisible?.id === spot.id && styles.stackPriceActive]}>
                    {mapPriceLabel(spot, rateUnit, t)}
                  </Text>
                  <Text
                    style={[styles.stackTitle, selectedVisible?.id === spot.id && styles.stackTitleActive]}
                    numberOfLines={1}
                  >
                    {spot.title}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          ) : null}
          {selectedVisible ? (
            <>
          {selectedVisible.photos?.length ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.gallery}>
              {selectedVisible.photos.map((photo, index) => (
                <Pressable
                  key={photo.id}
                  onPress={() => setPhotoIndex(index)}
                  accessibilityRole="button"
                  accessibilityLabel={t("map.openPhoto")}
                >
                  <Image source={{ uri: photo.url }} style={styles.galleryImage} />
                </Pressable>
              ))}
            </ScrollView>
          ) : null}
          <Text style={styles.title} numberOfLines={2}>
            {selectedVisible.title}
          </Text>
          <View style={styles.tags}>
            {spotTags(selectedVisible, t).map((tag) => (
              <View key={tag} style={styles.tag}>
                <Text style={styles.tagText}>{tag}</Text>
              </View>
            ))}
          </View>
          <InfoRow icon="location-outline" text={spotPlace(selectedVisible, t("spot.approximate"))} />
          {selectedVisible.availability ? <InfoRow icon="time-outline" text={selectedVisible.availability} /> : null}
          <Pressable
            style={styles.owner}
            onPress={() => router.push(`/profile/${selectedVisible.ownerId}`)}
            accessibilityRole="button"
          >
            <Avatar name={selectedVisible.ownerName} size={28} />
            <Text style={styles.ownerName} numberOfLines={1}>
              {selectedVisible.ownerName}
            </Text>
            <RatingBadge average={selectedVisible.ownerRating} count={selectedVisible.ownerRatingCount} />
            <Ionicons name="chevron-forward" size={18} color={MUTED} style={styles.ownerChevron} />
          </Pressable>
          {selectedVisible.description ? (
            <Text style={styles.body} numberOfLines={3}>
              {selectedVisible.description}
            </Text>
          ) : null}
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.ctaRow}>
            <Pressable style={styles.cta} onPress={book} disabled={busy !== null}>
              {busy === "book" ? (
                <ActivityIndicator color={CREAM} />
              ) : user ? (
                <>
                  <Ionicons name="calendar" size={20} color={CREAM} />
                  <View>
                    <Text style={styles.ctaText}>{t("map.book")}</Text>
                    <Text style={styles.ctaSub} numberOfLines={1}>
                      {periodText.main} · {periodText.sub}
                    </Text>
                  </View>
                </>
              ) : (
                <>
                  <Ionicons name="log-in-outline" size={22} color={CREAM} />
                  <Text style={styles.ctaText}>{t("map.signInToBook")}</Text>
                </>
              )}
            </Pressable>
            {user ? (
              <Pressable
                style={styles.contact}
                onPress={openChat}
                disabled={busy !== null}
                accessibilityRole="button"
                accessibilityLabel={t("map.contact")}
              >
                {busy === "chat" ? (
                  <ActivityIndicator color={GREEN} />
                ) : (
                  <Ionicons name="chatbubble-ellipses-outline" size={22} color={GREEN} />
                )}
              </Pressable>
            ) : null}
          </View>
            </>
          ) : null}
        </View>
      ) : null}
      <PhotoLightbox
        uris={selected?.photos?.map((photo) => photo.url) ?? []}
        index={photoIndex}
        onClose={() => setPhotoIndex(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#D7E3D0" },
  owner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 6,
  },
  ownerName: { flexShrink: 1, fontWeight: "700", color: "#1B1B1B" },
  ownerChevron: { marginLeft: "auto" },
  topBar: {
    position: "absolute",
    top: 0,
    right: 12,
    left: 12,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  dates: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 48,
    maxWidth: 170,
    backgroundColor: GREEN,
    borderRadius: 999,
    paddingHorizontal: 14,
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  datesText: { flexShrink: 1 },
  datesMain: { color: CREAM, fontWeight: "800", fontSize: 14 },
  datesSub: { color: "#B9C9BF", fontWeight: "600", fontSize: 12 },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flexShrink: 1,
  },
  topGap: { flex: 1, minWidth: 28 },
  locate: {
    position: "absolute",
    right: 12,
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: GREEN,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  unitToggle: {
    position: "absolute",
    right: 12,
    flexDirection: "row",
    height: 48,
    borderRadius: 24,
    backgroundColor: GREEN,
    padding: 4,
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  unitItem: {
    paddingHorizontal: 14,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  unitItemActive: { backgroundColor: CREAM },
  unitText: { color: "#B9C9BF", fontWeight: "800", fontSize: 13 },
  unitTextActive: { color: GREEN },
  iconButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: GREEN,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  signIn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 48,
    paddingHorizontal: 14,
    borderRadius: 24,
    backgroundColor: CREAM,
    borderWidth: 1.5,
    borderColor: GREEN,
    flexShrink: 0,
    shadowColor: "#000",
    shadowOpacity: 0.16,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  signInText: { color: GREEN, fontWeight: "800", fontSize: 14 },
  markerWrap: { paddingTop: 8, paddingRight: 8 },
  priceChip: {
    backgroundColor: GREEN,
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 2,
    borderColor: CREAM,
  },
  priceChipActive: { backgroundColor: "#C9783A" },
  priceText: { color: CREAM, fontWeight: "800", fontSize: 13 },
  countBadge: {
    position: "absolute",
    top: 0,
    right: 0,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 10,
    backgroundColor: CREAM,
    borderWidth: 1.5,
    borderColor: GREEN,
    alignItems: "center",
    justifyContent: "center",
  },
  countBadgeActive: { borderColor: "#C9783A", backgroundColor: "#C9783A" },
  countText: { color: GREEN, fontWeight: "800", fontSize: 11 },
  countTextActive: { color: CREAM },
  stackLabel: { color: GREEN, fontWeight: "800", fontSize: 16, flex: 1 },
  stackRow: { gap: 8, paddingBottom: 2 },
  stackChip: {
    maxWidth: 160,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: GREEN,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: "#fff",
  },
  stackChipActive: { backgroundColor: GREEN },
  stackPrice: { color: GREEN, fontWeight: "800", fontSize: 13 },
  stackPriceActive: { color: CREAM },
  stackTitle: { color: MUTED, fontWeight: "600", fontSize: 12, maxWidth: 140 },
  stackTitleActive: { color: "#B9C9BF" },
  banner: {
    position: "absolute",
    alignSelf: "center",
    maxWidth: "90%",
    backgroundColor: CREAM,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
  },
  bannerText: { color: GREEN, fontWeight: "600", flexShrink: 1 },
  sheet: {
    position: "absolute",
    left: 12,
    right: 12,
    backgroundColor: CREAM,
    borderRadius: 22,
    padding: 18,
    gap: 8,
    shadowColor: "#000",
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 8,
  },
  sheetHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
  },
  prices: { flexDirection: "row", alignItems: "baseline", gap: 10, flexWrap: "wrap", flex: 1 },
  price: { fontSize: 28, fontWeight: "800", color: GREEN },
  secondaryPrice: { fontSize: 17, fontWeight: "700", color: MUTED },
  gallery: { marginHorizontal: -6, borderRadius: 14 },
  galleryImage: { width: 280, height: 160, borderRadius: 14, marginRight: 8, backgroundColor: "#DDD4C6" },
  title: { fontSize: 18, fontWeight: "700", color: "#1B1B1B" },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  tag: {
    backgroundColor: "#E4ECDF",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  tagText: { color: GREEN, fontWeight: "600", fontSize: 12 },
  infoRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  infoText: { color: "#2D2A26", flexShrink: 1 },
  body: { color: MUTED, lineHeight: 20 },
  error: { color: "#A33B2B" },
  ctaRow: { flexDirection: "row", gap: 10, marginTop: 8 },
  cta: {
    flex: 1,
    flexDirection: "row",
    gap: 10,
    backgroundColor: GREEN,
    borderRadius: 14,
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  ctaText: { color: CREAM, fontWeight: "800", fontSize: 16 },
  ctaSub: { color: "#B9C9BF", fontWeight: "600", fontSize: 12 },
  contact: {
    width: 56,
    minHeight: 56,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: GREEN,
    alignItems: "center",
    justifyContent: "center",
  },
});
