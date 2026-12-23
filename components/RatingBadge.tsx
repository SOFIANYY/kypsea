import { StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { formatNumber } from "../lib/format";

const STAR = "#E0A526";

export function RatingBadge({
  average,
  count,
  size = 14,
  color = "#1B1B1B",
}: {
  average: number | null;
  count: number;
  size?: number;
  color?: string;
}) {
  if (average === null || count === 0) return null;
  return (
    <View style={styles.badge}>
      <Ionicons name="star" size={size} color={STAR} />
      <Text style={[styles.text, { fontSize: size, color }]}>{formatNumber(average, 1)}</Text>
      <Text style={[styles.count, { fontSize: size - 2 }]}>({count})</Text>
    </View>
  );
}

function starIcon(value: number, rating: number) {
  const rounded = Math.round(rating * 2) / 2;
  if (value <= rounded) return "star";
  if (value - 0.5 === rounded) return "star-half";
  return "star-outline";
}

/** Five stars; averages are rounded to the nearest half star. */
export function Stars({ rating, size = 14 }: { rating: number; size?: number }) {
  return (
    <View style={styles.badge}>
      {[1, 2, 3, 4, 5].map((value) => (
        <Ionicons key={value} name={starIcon(value, rating)} size={size} color={STAR} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { flexDirection: "row", alignItems: "center", gap: 3 },
  text: { fontWeight: "700" },
  count: { color: "#8A8276", fontWeight: "600" },
});
