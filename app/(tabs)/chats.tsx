import { useCallback, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { Redirect, router, useFocusEffect } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTranslation } from "react-i18next";
import { Avatar } from "../../components/Avatar";
import { api, type Conversation } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { formatListTime, messagePreviewText, rentalEventText } from "../../lib/chat";
import { errorMessage } from "../../lib/errors";
import { useRealtimeEvents } from "../../lib/realtime";

const UNREAD = "#2E9E5B";
const MUTED = "#6B6458";
const AVATAR_SIZE = 52;

function Row({ item, userId }: { item: Conversation; userId?: number }) {
  const { t } = useTranslation();
  const last = item.lastMessage;
  const mine = last?.senderId === userId;
  const hasUnread = item.unread > 0;

  let preview = "";
  if (last?.kind === "rental") {
    preview = rentalEventText(last, userId, item.otherName, t);
  } else if (last) {
    const text = messagePreviewText(last, t);
    preview = mine ? t("chats.you", { text }) : text;
  }

  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      onPress={() => router.push(`/chat/${item.id}?title=${encodeURIComponent(item.otherName)}`)}
    >
      <Avatar name={item.otherName} uri={item.otherAvatarUrl} size={AVATAR_SIZE} />
      <View style={styles.body}>
        <View style={styles.line}>
          <Text style={styles.name} numberOfLines={1}>
            {item.otherName}
          </Text>
          <Text style={[styles.time, hasUnread && styles.timeUnread]}>{formatListTime(item.updatedAt, t)}</Text>
        </View>
        <View style={styles.line}>
          <View style={styles.previewRow}>
            {last?.kind === "rental" ? <Ionicons name="calendar-outline" size={15} color={MUTED} /> : null}
            <Text style={[styles.preview, hasUnread && styles.previewUnread]} numberOfLines={1}>
              {preview || t("chats.noMessages")}
            </Text>
          </View>
          {hasUnread ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{item.unread > 99 ? "99+" : item.unread}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

export default function ChatsScreen() {
  const { t } = useTranslation();
  const { token, user } = useAuth();
  const [items, setItems] = useState<Conversation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setError(null);
      const result = await api.conversations(token);
      setItems(result.conversations);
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
    if (event.type === "message") load();
  });

  if (!token) {
    return <Redirect href="/" />;
  }

  return (
    <FlatList
      style={styles.list}
      data={items ?? []}
      keyExtractor={(item) => String(item.id)}
      renderItem={({ item }) => <Row item={item} userId={user?.id} />}
      ItemSeparatorComponent={() => <View style={styles.separator} />}
      ListHeaderComponent={error ? <Text style={styles.error}>{error}</Text> : undefined}
      ListEmptyComponent={
        items && !error ? (
          <View style={styles.empty}>
            <Ionicons name="chatbubbles-outline" size={44} color="#B5AC9E" />
            <Text style={styles.emptyText}>{t("chats.empty")}</Text>
          </View>
        ) : undefined
      }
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
    />
  );
}

const styles = StyleSheet.create({
  list: { flex: 1, backgroundColor: "#fff" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: "#fff",
  },
  rowPressed: { backgroundColor: "#F2EEE7" },
  body: { flex: 1, gap: 3 },
  line: { flexDirection: "row", alignItems: "center", gap: 8 },
  name: { flex: 1, fontWeight: "700", fontSize: 16, color: "#1B1B1B" },
  time: { fontSize: 12, color: MUTED },
  timeUnread: { color: UNREAD, fontWeight: "700" },
  previewRow: { flex: 1, flexDirection: "row", alignItems: "center", gap: 4 },
  preview: { flex: 1, color: MUTED, fontSize: 14 },
  previewUnread: { color: "#1B1B1B", fontWeight: "600" },
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    backgroundColor: UNREAD,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { color: "#fff", fontWeight: "800", fontSize: 12 },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "#DDD4C6",
    marginLeft: 16 + AVATAR_SIZE + 14,
  },
  empty: { alignItems: "center", gap: 10, paddingTop: 100 },
  emptyText: { color: MUTED, fontWeight: "600" },
  error: { color: "#A33B2B", padding: 16 },
});
