import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTranslation } from "react-i18next";
import type { Rental, RentalStatus } from "../lib/api";
import { formatHour, formatRange } from "../lib/format";
import { phaseOf, type Phase } from "../lib/rentals";

const GREEN = "#0F3D2E";
const CREAM = "#F4EFE6";
const MUTED = "#6B6458";

const PHASE_COLORS: Record<Phase, { bg: string; fg: string }> = {
  requested: { bg: "#FBEFD5", fg: "#8A5A00" },
  confirmed: { bg: "#E4ECDF", fg: GREEN },
  awaiting_payment: { bg: "#FBEFD5", fg: "#8A5A00" },
  ongoing: { bg: GREEN, fg: CREAM },
  ended: { bg: "#ECE7DE", fg: MUTED },
  declined: { bg: "#F6E1DD", fg: "#A33B2B" },
  cancelled: { bg: "#ECE7DE", fg: MUTED },
  expired: { bg: "#ECE7DE", fg: MUTED },
};

export function RentalCard({
  rental,
  busy,
  onStatus,
  title,
  onPress,
  onPay,
}: {
  rental: Rental;
  busy: boolean;
  onStatus: (status: RentalStatus) => void;
  title?: string;
  onPress?: () => void;
  onPay?: () => void;
}) {
  const { t } = useTranslation();
  const phase = phaseOf(rental);
  const colors = PHASE_COLORS[phase];
  const isOwner = rental.role === "owner";
  const canCancel =
    (phase === "requested" && !isOwner) ||
    (phase === "awaiting_payment" && !isOwner) ||
    (phase === "confirmed" && new Date(rental.startsAt).getTime() > Date.now());
  const canPay = phase === "awaiting_payment" && !isOwner && Boolean(onPay);

  return (
    <Pressable style={styles.card} onPress={onPress} disabled={!onPress}>
      {title ? (
        <View style={styles.titleRow}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          {onPress ? <Ionicons name="chevron-forward" size={18} color={MUTED} /> : null}
        </View>
      ) : null}
      <View style={styles.top}>
        <Ionicons name="calendar-outline" size={18} color={GREEN} />
        <Text style={styles.dates} numberOfLines={1}>
          {formatRange(rental.startsAt, rental.endsAt)}
        </Text>
        <View style={[styles.status, { backgroundColor: colors.bg }]}>
          <Text style={[styles.statusText, { color: colors.fg }]}>{t(`rental.status.${phase}`)}</Text>
        </View>
      </View>
      {canPay && rental.payBy ? (
        <Text style={styles.payBy}>{t("rental.payBy", { time: formatHour(new Date(rental.payBy)) })}</Text>
      ) : null}

      {busy ? (
        <ActivityIndicator color={GREEN} />
      ) : (
        <View style={styles.actions}>
          {canPay ? (
            <Pressable style={[styles.action, styles.primary]} onPress={onPay}>
              <Ionicons name="card-outline" size={18} color={CREAM} />
              <Text style={[styles.actionText, styles.primaryText]}>{t("rental.pay")}</Text>
            </Pressable>
          ) : null}
          {phase === "requested" && isOwner ? (
            <>
              <Pressable style={[styles.action, styles.ghost]} onPress={() => onStatus("declined")}>
                <Ionicons name="close" size={18} color="#A33B2B" />
                <Text style={[styles.actionText, styles.danger]}>{t("rental.decline")}</Text>
              </Pressable>
              <Pressable style={[styles.action, styles.primary]} onPress={() => onStatus("confirmed")}>
                <Ionicons name="checkmark" size={18} color={CREAM} />
                <Text style={[styles.actionText, styles.primaryText]}>{t("rental.accept")}</Text>
              </Pressable>
            </>
          ) : null}
          {canCancel ? (
            <Pressable style={[styles.action, styles.ghost]} onPress={() => onStatus("cancelled")}>
              <Text style={[styles.actionText, styles.muted]}>{t("rental.cancel")}</Text>
            </Pressable>
          ) : null}
          {rental.canReview ? (
            <Pressable
              style={[styles.action, styles.primary]}
              onPress={() => router.push(`/review/${rental.id}?name=${encodeURIComponent(rental.otherName)}`)}
            >
              <Ionicons name="star" size={16} color={CREAM} />
              <Text style={[styles.actionText, styles.primaryText]}>{t("rental.rate")}</Text>
            </Pressable>
          ) : null}
          {phase === "ended" && rental.reviewed ? (
            <View style={styles.reviewed}>
              <Ionicons name="checkmark-circle" size={16} color={GREEN} />
              <Text style={styles.reviewedText}>{t("rental.reviewed")}</Text>
            </View>
          ) : null}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: "#fff", borderRadius: 14, padding: 12, gap: 10 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  title: { flex: 1, fontWeight: "800", color: "#1B1B1B", fontSize: 15 },
  top: { flexDirection: "row", alignItems: "center", gap: 8 },
  dates: { flex: 1, fontWeight: "700", color: "#1B1B1B" },
  payBy: { color: MUTED, fontWeight: "600" },
  status: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  statusText: { fontWeight: "700", fontSize: 12 },
  actions: { flexDirection: "row", gap: 8, justifyContent: "flex-end" },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 14,
    minHeight: 40,
  },
  primary: { backgroundColor: GREEN },
  ghost: { borderWidth: 1, borderColor: "#E6DED1" },
  actionText: { fontWeight: "700" },
  primaryText: { color: CREAM },
  danger: { color: "#A33B2B" },
  muted: { color: MUTED },
  reviewed: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 32 },
  reviewedText: { color: GREEN, fontWeight: "700" },
});
