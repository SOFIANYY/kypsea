import { useCallback, useState } from "react";
import { ActivityIndicator, Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { Redirect, router, useFocusEffect } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTranslation } from "react-i18next";
import { RentalCard } from "../../components/RentalCard";
import { api, type Rental, type RentalStatus, type Role, type Spot } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { errorMessage } from "../../lib/errors";
import { priceLabels } from "../../lib/pricing";
import { useRealtimeEvents } from "../../lib/realtime";
import { sortRentals } from "../../lib/rentals";

const GREEN = "#0F3D2E";
const CREAM = "#F4EFE6";
const MUTED = "#6B6458";
const BORDER = "#E6DED1";

type Owned = { spot: Spot; rentals: Rental[] };

function openChat(rental: Rental) {
  router.push(`/chat/${rental.conversationId}?title=${encodeURIComponent(rental.otherName)}`);
}

function EmptyState({
  icon,
  text,
  action,
  onAction,
}: {
  icon: "car-sport-outline" | "calendar-outline";
  text: string;
  action: string;
  onAction: () => void;
}) {
  return (
    <View style={styles.empty}>
      <Ionicons name={icon} size={44} color="#B5AC9E" />
      <Text style={styles.emptyText}>{text}</Text>
      <Pressable style={styles.emptyAction} onPress={onAction}>
        <Text style={styles.emptyActionText}>{action}</Text>
      </Pressable>
    </View>
  );
}

export default function BookingsScreen() {
  const { t } = useTranslation();
  const { token } = useAuth();
  const [owned, setOwned] = useState<Owned[] | null>(null);
  const [rented, setRented] = useState<Rental[]>([]);
  const [tab, setTab] = useState<Role | null>(null);
  const [busyRental, setBusyRental] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setError(null);
      const result = await api.bookings(token);
      setOwned(result.owned);
      setRented(result.rented);
    } catch (err) {
      setError(errorMessage(err, t));
    }
  }, [token, t]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  useRealtimeEvents((event) => {
    if (event.type === "rental") load();
  });

  async function changeStatus(rental: Rental, status: RentalStatus) {
    if (!token) return;
    try {
      setBusyRental(rental.id);
      setError(null);
      await api.setRentalStatus(token, rental.id, status);
      await load();
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusyRental(null);
    }
  }

  if (!token) {
    return <Redirect href="/" />;
  }
  if (!owned) {
    return (
      <View style={styles.center}>
        {error ? <Text style={styles.error}>{error}</Text> : <ActivityIndicator color={GREEN} />}
      </View>
    );
  }

  const pending = owned.reduce(
    (count, item) => count + item.rentals.filter((rental) => rental.status === "requested").length,
    0
  );
  const role: Role = tab ?? (owned.length > 0 ? "owner" : "renter");

  function renderCard(rental: Rental, title: string) {
    return (
      <RentalCard
        key={rental.id}
        rental={rental}
        title={title}
        busy={busyRental === rental.id}
        onStatus={(status) => changeStatus(rental, status)}
        onPress={() => openChat(rental)}
        onPay={undefined}
      />
    );
  }

  return (
    <ScrollView
      contentContainerStyle={styles.screen}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await load();
            setRefreshing(false);
          }}
        />
      }
    >
      <View style={styles.tabs}>
        {(["owner", "renter"] as Role[]).map((item) => (
          <Pressable key={item} style={[styles.tab, role === item && styles.tabActive]} onPress={() => setTab(item)}>
            <Ionicons
              name={item === "owner" ? "key-outline" : "car-outline"}
              size={16}
              color={role === item ? CREAM : GREEN}
            />
            <Text style={[styles.tabText, role === item && styles.tabTextActive]}>
              {item === "owner" ? t("bookings.owned") : t("bookings.rented")}
            </Text>
            {item === "owner" && pending > 0 ? (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{pending}</Text>
              </View>
            ) : null}
          </Pressable>
        ))}
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      {role === "owner" ? (
        owned.length === 0 ? (
          <EmptyState
            icon="car-sport-outline"
            text={t("bookings.noSpots")}
            action={t("map.offer")}
            onAction={() => router.push("/offer")}
          />
        ) : (
          owned.map(({ spot, rentals }) => (
            <View key={spot.id} style={styles.spot}>
              <Pressable
                style={styles.spotHeader}
                onPress={() => router.push(`/offer?id=${spot.id}`)}
                accessibilityRole="button"
                accessibilityLabel={t("offer.edit")}
              >
                {spot.photos?.[0] ? (
                  <Image source={{ uri: spot.photos[0].url }} style={styles.spotPhoto} />
                ) : null}
                <View style={styles.spotTexts}>
                  <Text style={styles.spotTitle} numberOfLines={1}>
                    {spot.title}
                  </Text>
                  <Text style={styles.spotMeta} numberOfLines={1}>
                    {priceLabels(spot, t).join(" · ")} · {spot.address}
                  </Text>
                </View>
                <Ionicons name="create-outline" size={20} color={GREEN} />
              </Pressable>
              {rentals.length === 0 ? (
                <Text style={styles.none}>{t("bookings.noBookings")}</Text>
              ) : (
                sortRentals(rentals).map((rental) => renderCard(rental, rental.otherName))
              )}
            </View>
          ))
        )
      ) : rented.length === 0 ? (
        <EmptyState
          icon="calendar-outline"
          text={t("bookings.noRentals")}
          action={t("bookings.explore")}
          onAction={() => router.navigate("/")}
        />
      ) : (
        sortRentals(rented).map((rental) => renderCard(rental, rental.spotTitle))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  screen: { padding: 16, gap: 12, paddingBottom: 32 },
  tabs: { flexDirection: "row", backgroundColor: "#E4ECDF", borderRadius: 14, padding: 4 },
  tab: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: 42,
    borderRadius: 11,
  },
  tabActive: { backgroundColor: GREEN },
  tabText: { color: GREEN, fontWeight: "700" },
  tabTextActive: { color: CREAM },
  badge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: "#C9783A",
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { color: "#fff", fontWeight: "800", fontSize: 11 },
  spot: {
    backgroundColor: "#EFE8DC",
    borderRadius: 18,
    padding: 12,
    gap: 8,
    borderWidth: 1,
    borderColor: BORDER,
  },
  spotHeader: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 2 },
  spotPhoto: { width: 44, height: 44, borderRadius: 10, backgroundColor: "#DDD4C6" },
  spotTexts: { flex: 1 },
  spotTitle: { fontWeight: "800", fontSize: 16, color: "#1B1B1B" },
  spotMeta: { color: MUTED, marginTop: 2 },
  none: { color: MUTED, paddingHorizontal: 2 },
  empty: { alignItems: "center", gap: 12, paddingTop: 60 },
  emptyText: { color: MUTED, fontWeight: "600" },
  emptyAction: {
    backgroundColor: GREEN,
    borderRadius: 999,
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  emptyActionText: { color: CREAM, fontWeight: "700" },
  error: { color: "#A33B2B" },
});
