import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  FlatList,
  Image,
  ImageBackground,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { router, useFocusEffect, useLocalSearchParams, useNavigation } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as DocumentPicker from "expo-document-picker";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Avatar } from "../../components/Avatar";
import { PhotoLightbox } from "../../components/PhotoLightbox";
import { pickPhotos } from "../../components/PhotoPicker";
import { RentalCard } from "../../components/RentalCard";
import {
  api,
  type ChatFile,
  type ChatMessage,
  type Conversation,
  type MessageAttachment,
  type Rental,
  type RentalStatus,
} from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { apiUrlFor } from "../../lib/config";
import { File, Paths } from "expo-file-system";
import { formatDaySeparator, isImageMime, isSameDay, rentalEventText } from "../../lib/chat";
import { errorMessage } from "../../lib/errors";
import { formatTime } from "../../lib/format";
import { useRealtime, useRealtimeEvents } from "../../lib/realtime";

const GREEN = "#0F3D2E";
const CREAM = "#F4EFE6";
const MUTED = "#6B6458";
const MINE = "#D9EBD3";
const THEIRS = "#FFFFFF";
const GROUP_WINDOW_MS = 5 * 60 * 1000;
const MAX_CHAT_FILES = 5;
const FILE_MIMES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  pdf: "application/pdf",
  txt: "text/plain",
  zip: "application/zip",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
const DOCUMENT_TYPES = [
  "application/pdf",
  "text/plain",
  "application/zip",
  "application/x-zip-compressed",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
];

type Item =
  | { type: "day"; key: string; label: string }
  | { type: "text"; key: string; message: ChatMessage; grouped: boolean }
  | { type: "rental"; key: string; message: ChatMessage; latest: boolean };

type PendingFile = ChatFile & { key: string };

function mimeFor(name: string, mime?: string | null) {
  if (mime && mime !== "application/octet-stream") return mime;
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return FILE_MIMES[ext] ?? "";
}

/** Chronological items with day separators, grouping and the latest event of each booking flagged. */
function buildItems(messages: ChatMessage[], dayLabel: (iso: string) => string): Item[] {
  const latestEvent = new Map<number, number>();
  for (const message of messages) {
    if (message.kind === "rental" && message.rentalId) latestEvent.set(message.rentalId, message.id);
  }

  const items: Item[] = [];
  let previous: ChatMessage | null = null;
  for (const message of messages) {
    const newDay = !previous || !isSameDay(previous.createdAt, message.createdAt);
    if (newDay) {
      items.push({ type: "day", key: `day-${message.id}`, label: dayLabel(message.createdAt) });
    }
    if (message.kind === "rental") {
      items.push({
        type: "rental",
        key: String(message.id),
        message,
        latest: latestEvent.get(message.rentalId ?? 0) === message.id,
      });
    } else {
      const grouped =
        !newDay &&
        previous?.kind === "text" &&
        previous.senderId === message.senderId &&
        new Date(message.createdAt).getTime() - new Date(previous.createdAt).getTime() < GROUP_WINDOW_MS;
      items.push({ type: "text", key: String(message.id), message, grouped });
    }
    previous = message;
  }
  return items;
}

function absoluteApi(url: string) {
  return apiUrlFor(url);
}

function isPrivateFile(url: string) {
  return /\/conversations\/\d+\/files\/\d+/.test(url);
}

function MessageAttachments({
  attachments,
  token,
  onOpenPhoto,
  onOpenFile,
}: {
  attachments: MessageAttachment[];
  token: string | null;
  onOpenPhoto: (uri: string) => void;
  onOpenFile: (item: MessageAttachment) => void;
}) {
  if (attachments.length === 0) return null;
  const headers = token ? { Authorization: `Bearer ${token}` } : undefined;
  return (
    <View style={styles.atts}>
      {attachments.map((item) => {
        const uri = absoluteApi(item.url);
        if (!uri) return null;
        return isImageMime(item.mimeType) ? (
          <Pressable
            key={item.id}
            onPress={() => onOpenPhoto(uri)}
            accessibilityRole="imagebutton"
            accessibilityLabel={item.name}
          >
            <Image
              source={{ uri, headers: isPrivateFile(item.url) ? headers : undefined }}
              style={styles.attPhoto}
            />
          </Pressable>
        ) : (
          <Pressable
            key={item.id}
            style={styles.attFile}
            onPress={() => onOpenFile(item)}
            accessibilityRole="link"
            accessibilityLabel={item.name}
          >
            <Ionicons name="document-text-outline" size={18} color={GREEN} />
            <Text style={styles.attFileName} numberOfLines={1}>
              {item.name}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function ChatScreen() {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id: string; title?: string; spotId?: string; spotTitle?: string }>();
  const conversationId = Number(params.id);
  const { token, user } = useAuth();
  const { sendMessage, setUnread } = useRealtime();
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [rentals, setRentals] = useState<Rental[]>([]);
  const [busyRental, setBusyRental] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [sending, setSending] = useState(false);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [spotTag, setSpotTag] = useState(
    params.spotId && params.spotTitle ? { id: Number(params.spotId), title: params.spotTitle } : null
  );
  const focused = useRef(false);
  const otherName = conversation?.otherName ?? params.title ?? "";
  const canSend = Boolean(draft.trim() || pending.length) && !sending;

  async function openFile(item: MessageAttachment) {
    const remote = absoluteApi(item.url);
    if (!remote) return;
    if (!isPrivateFile(item.url)) {
      await Linking.openURL(remote);
      return;
    }
    if (!token) return;
    const safe = item.name.replace(/[^\w.-]+/g, "_").slice(-80) || "file";
    try {
      const file = await File.downloadFileAsync(remote, new File(Paths.cache, `chat-${item.id}-${safe}`), {
        headers: { Authorization: `Bearer ${token}` },
        idempotent: true,
      });
      await file.preview();
    } catch (err) {
      setError(errorMessage(err, t));
    }
  }

  const markRead = useCallback(
    (messageId: number) => {
      if (!token) return;
      api
        .markRead(token, conversationId, messageId)
        .then((result) => setUnread(result.unread))
        .catch(() => {});
    },
    [token, conversationId, setUnread]
  );

  const load = useCallback(async () => {
    if (!token || !conversationId) return;
    try {
      const [convResult, messageResult] = await Promise.all([
        api.conversation(token, conversationId),
        api.messages(token, conversationId),
      ]);
      setConversation(convResult.conversation);
      setMessages(messageResult.messages);
      setRentals(messageResult.rentals);
      const last = messageResult.messages.at(-1);
      if (last) markRead(last.id);
    } catch (err) {
      setError(errorMessage(err, t));
    }
  }, [token, conversationId, markRead, t]);

  const loadRentals = useCallback(async () => {
    if (!token || !conversationId) return;
    try {
      const result = await api.rentals(token, conversationId);
      setRentals(result.rentals);
    } catch (err) {
      setError(errorMessage(err, t));
    }
  }, [token, conversationId, t]);

  useEffect(() => {
    load();
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      loadRentals();
      return () => {
        focused.current = false;
      };
    }, [loadRentals])
  );

  useRealtimeEvents((event) => {
    if (event.type === "message" && event.message.conversationId === conversationId) {
      setMessages((current) =>
        current.some((item) => item.id === event.message.id) ? current : [...current, event.message]
      );
      if (event.message.senderId !== user?.id && focused.current) markRead(event.message.id);
    }
    if (event.type === "rental" && event.conversationId === conversationId) {
      loadRentals();
    }
  });

  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle: () => (
        <Pressable
          style={styles.headerTitle}
          onPress={() => conversation && router.push(`/profile/${conversation.otherId}`)}
          disabled={!conversation}
          accessibilityRole="button"
          accessibilityLabel={t("chat.profile")}
        >
          <Avatar name={otherName || "?"} uri={conversation?.otherAvatarUrl} size={34} />
          <Text style={styles.headerName} numberOfLines={1}>
            {otherName}
          </Text>
        </Pressable>
      ),
      headerRight: () =>
        conversation ? (
          <Pressable
            onPress={() => router.push(`/listings/${conversation.otherId}`)}
            style={styles.headerSpots}
            accessibilityRole="button"
            accessibilityLabel={t("chat.theirSpots")}
          >
            <Text style={styles.headerSpotsText}>{t("chat.theirSpots")}</Text>
          </Pressable>
        ) : null,
    });
  }, [navigation, otherName, conversation, t]);

  function addPending(files: ChatFile[]) {
    setPending((current) => {
      const next = [...current];
      for (const file of files) {
        if (next.length >= MAX_CHAT_FILES) break;
        next.push({ ...file, key: `${file.uri}-${next.length}` });
      }
      return next;
    });
  }

  async function addPhotos() {
    const uris = await pickPhotos(MAX_CHAT_FILES - pending.length);
    addPending(
      uris.map((uri) => ({
        uri,
        name: uri.split("/").pop()?.split("?")[0] || "photo.jpg",
        mimeType: mimeFor(uri, "image/jpeg") || "image/jpeg",
      }))
    );
  }

  async function addFiles() {
    const result = await DocumentPicker.getDocumentAsync({
      type: DOCUMENT_TYPES,
      multiple: true,
      copyToCacheDirectory: true,
    });
    if (result.canceled) return;
    const accepted: ChatFile[] = [];
    for (const asset of result.assets) {
      const mimeType = mimeFor(asset.name, asset.mimeType);
      if (!mimeType) {
        setError(t("errors.FILE_INVALID"));
        continue;
      }
      accepted.push({ uri: asset.uri, name: asset.name, mimeType });
    }
    addPending(accepted);
  }

  function onAttach() {
    Alert.alert(t("chat.attach"), undefined, [
      { text: t("chat.attachPhoto"), onPress: () => void addPhotos() },
      { text: t("chat.attachFile"), onPress: () => void addFiles() },
      { text: t("dates.cancel"), style: "cancel" },
    ]);
  }

  async function send() {
    const body = draft.trim();
    if ((!body && pending.length === 0) || !conversationId || sending) return;

    if (pending.length > 0) {
      if (!token) return;
      try {
        setSending(true);
        setError(null);
        const result = await api.sendChatMessage(token, conversationId, {
          text: body,
          spotId: spotTag?.id,
          files: pending,
        });
        setMessages((current) =>
          current.some((item) => item.id === result.message.id) ? current : [...current, result.message]
        );
        setDraft("");
        setSpotTag(null);
        setPending([]);
      } catch (err) {
        setError(errorMessage(err, t));
      } finally {
        setSending(false);
      }
      return;
    }

    if (!sendMessage(conversationId, body, spotTag?.id)) {
      setError(t("chat.offline"));
      return;
    }
    setError(null);
    setDraft("");
    setSpotTag(null);
  }

  async function changeStatus(rental: Rental, status: RentalStatus) {
    if (!token) return;
    try {
      setBusyRental(rental.id);
      setError(null);
      await api.setRentalStatus(token, rental.id, status);
      await loadRentals();
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusyRental(null);
    }
  }

  const items = useMemo(
    () => buildItems(messages, (iso) => formatDaySeparator(iso, t)).reverse(),
    [messages, t]
  );
  const rentalsById = useMemo(() => new Map(rentals.map((rental) => [rental.id, rental])), [rentals]);

  function renderItem({ item }: { item: Item }) {
    if (item.type === "day") {
      return (
        <View style={styles.day}>
          <Text style={styles.dayText}>{item.label}</Text>
        </View>
      );
    }

    const { message } = item;
    if (item.type === "rental") {
      const rental = message.rentalId ? rentalsById.get(message.rentalId) : undefined;
      const text = rentalEventText(message, user?.id, otherName, t);
      return (
        <View style={styles.event}>
          <View style={styles.eventPill}>
            <Ionicons name="calendar-outline" size={14} color={MUTED} />
            <Text style={styles.eventText}>
              {item.latest && rental ? text : `${text} · ${message.spotTitle ?? ""}`}
            </Text>
            <Text style={styles.eventTime}>{formatTime(message.createdAt)}</Text>
          </View>
          {item.latest && rental ? (
            <View style={styles.eventCard}>
              <RentalCard
                rental={rental}
                title={rental.spotTitle}
                busy={busyRental === rental.id}
                onStatus={(status) => changeStatus(rental, status)}
                onPay={undefined}
                onPress={() => router.push(`/spots/${rental.spotId}`)}
              />
            </View>
          ) : null}
        </View>
      );
    }

    const mine = message.senderId === user?.id;
    const time = formatTime(message.createdAt);
    const attachments = message.attachments ?? [];
    return (
      <View style={[styles.bubbleRow, mine ? styles.rowMine : styles.rowTheirs, item.grouped && styles.rowGrouped]}>
        <View
          style={[
            styles.bubble,
            mine ? styles.mine : styles.theirs,
            !item.grouped && (mine ? styles.mineFirst : styles.theirsFirst),
          ]}
        >
          {!item.grouped ? <View style={[styles.tail, mine ? styles.tailMine : styles.tailTheirs]} /> : null}
          {message.spotTitle ? (
            <Pressable
              style={[styles.quote, mine ? styles.quoteMine : styles.quoteTheirs]}
              disabled={!message.spotId}
              onPress={() => message.spotId && router.push(`/spots/${message.spotId}`)}
            >
              <Ionicons name="car-sport-outline" size={14} color={GREEN} />
              <Text style={styles.quoteText} numberOfLines={1}>
                {message.spotTitle}
              </Text>
            </Pressable>
          ) : null}
          <MessageAttachments attachments={attachments} token={token} onOpenPhoto={setLightbox} onOpenFile={(item) => void openFile(item)} />
          {message.body ? (
            <Text style={styles.text}>
              {message.body}
              <Text style={styles.timeSpacer}>{`   ${time}`}</Text>
            </Text>
          ) : (
            <Text style={styles.timeSpacer}>{`   ${time}`}</Text>
          )}
          <Text style={styles.time}>{time}</Text>
        </View>
      </View>
    );
  }

  return (
    <ImageBackground
      source={require("../../assets/chat-pattern.jpg")}
      style={styles.screen}
      imageStyle={styles.wallpaper}
      resizeMode="repeat"
    >
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={insets.top + 44}
      >
        <FlatList
          inverted
          style={styles.flex}
          data={items}
          keyExtractor={(item) => item.key}
          renderItem={renderItem}
          contentContainerStyle={styles.messages}
          keyboardShouldPersistTaps="handled"
        />
        {error ? <Text style={styles.error}>{error}</Text> : null}
        <View style={[styles.composer, { paddingBottom: insets.bottom + 8 }]}>
          {spotTag ? (
            <View style={styles.tag}>
              <Ionicons name="car-sport-outline" size={16} color={GREEN} />
              <View style={styles.tagTexts}>
                <Text style={styles.tagLabel}>{t("chat.about")}</Text>
                <Text style={styles.tagTitle} numberOfLines={1}>
                  {spotTag.title}
                </Text>
              </View>
              <Pressable
                onPress={() => setSpotTag(null)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={t("chat.removeTag")}
              >
                <Ionicons name="close" size={20} color={MUTED} />
              </Pressable>
            </View>
          ) : null}
          {pending.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pendingRow}>
              {pending.map((item) => (
                <View key={item.key} style={styles.pending}>
                  {isImageMime(item.mimeType) ? (
                    <Image source={{ uri: item.uri }} style={styles.pendingImage} />
                  ) : (
                    <Text style={styles.pendingName} numberOfLines={3}>
                      {item.name}
                    </Text>
                  )}
                  <Pressable
                    style={styles.pendingRemove}
                    onPress={() => setPending((current) => current.filter((file) => file.key !== item.key))}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={t("chat.removeFile")}
                  >
                    <Ionicons name="close" size={14} color={CREAM} />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          ) : null}
          <View style={styles.composerRow}>
            <Pressable
              style={styles.attach}
              onPress={onAttach}
              disabled={sending || pending.length >= MAX_CHAT_FILES}
              accessibilityRole="button"
              accessibilityLabel={t("chat.attach")}
            >
              <Ionicons name="attach" size={22} color={GREEN} />
            </Pressable>
            <TextInput
              style={styles.input}
              placeholder={t("chat.placeholder")}
              placeholderTextColor="#9A9184"
              value={draft}
              onChangeText={setDraft}
              multiline
              maxLength={2000}
              editable={!sending}
            />
            <Pressable
              style={[styles.send, !canSend && styles.sendDisabled]}
              onPress={() => void send()}
              disabled={!canSend}
              accessibilityRole="button"
              accessibilityLabel={t("chat.send")}
            >
              <Ionicons name="send" size={20} color={CREAM} />
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
      <PhotoLightbox
        uris={lightbox ? [lightbox] : []}
        index={lightbox ? 0 : null}
        headers={token && lightbox && isPrivateFile(lightbox) ? { Authorization: `Bearer ${token}` } : undefined}
        onClose={() => setLightbox(null)}
      />
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F6F1E8" },
  wallpaper: { opacity: 1 },
  flex: { flex: 1, backgroundColor: "transparent" },
  headerTitle: { flexDirection: "row", alignItems: "center", gap: 10, maxWidth: 240 },
  headerName: { color: CREAM, fontWeight: "700", fontSize: 17, flexShrink: 1 },
  headerSpots: { marginRight: 12 },
  headerSpotsText: { color: CREAM, fontWeight: "700", fontSize: 13 },
  messages: { paddingHorizontal: 12, paddingVertical: 10 },
  day: {
    alignSelf: "center",
    backgroundColor: "#FFFFFFE6",
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 5,
    marginVertical: 10,
  },
  dayText: { color: MUTED, fontSize: 12, fontWeight: "700" },
  bubbleRow: { flexDirection: "row", marginTop: 8 },
  rowGrouped: { marginTop: 2 },
  rowMine: { justifyContent: "flex-end", paddingLeft: 48 },
  rowTheirs: { justifyContent: "flex-start", paddingRight: 48 },
  bubble: {
    maxWidth: "100%",
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingTop: 6,
    paddingBottom: 7,
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 1,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  mine: { backgroundColor: MINE },
  theirs: { backgroundColor: THEIRS },
  mineFirst: { borderTopRightRadius: 0 },
  theirsFirst: { borderTopLeftRadius: 0 },
  tail: { position: "absolute", top: 0, width: 0, height: 0, borderTopWidth: 10 },
  tailMine: {
    right: -8,
    borderTopColor: MINE,
    borderRightWidth: 8,
    borderRightColor: "transparent",
  },
  tailTheirs: {
    left: -8,
    borderTopColor: THEIRS,
    borderLeftWidth: 8,
    borderLeftColor: "transparent",
  },
  quote: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderLeftWidth: 3,
    borderLeftColor: GREEN,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginBottom: 5,
  },
  quoteMine: { backgroundColor: "#C6DEBE" },
  quoteTheirs: { backgroundColor: "#F1ECE3" },
  quoteText: { color: GREEN, fontWeight: "700", fontSize: 13, flexShrink: 1 },
  text: { color: "#1B1B1B", fontSize: 15, lineHeight: 20 },
  timeSpacer: { color: "transparent", fontSize: 11 },
  time: { position: "absolute", right: 8, bottom: 4, fontSize: 11, color: "#7D766B" },
  atts: { gap: 6, marginBottom: 6 },
  attPhoto: { width: 220, height: 160, borderRadius: 8, backgroundColor: "#E8E2D6" },
  attFile: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    maxWidth: 220,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: "#0000000D",
  },
  attFileName: { flexShrink: 1, color: GREEN, fontWeight: "700", fontSize: 13 },
  event: { alignItems: "center", gap: 6, marginVertical: 8 },
  eventPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    maxWidth: "92%",
    backgroundColor: "#FBF3DC",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  eventText: { color: "#5E5233", fontSize: 13, fontWeight: "600", flexShrink: 1, textAlign: "center" },
  eventTime: { color: "#9A8D6A", fontSize: 11 },
  eventCard: { alignSelf: "stretch", marginHorizontal: 24 },
  error: { color: "#A33B2B", paddingHorizontal: 16, paddingVertical: 6, backgroundColor: "#F4EFE6CC" },
  composer: { paddingHorizontal: 8, paddingTop: 8, gap: 6, backgroundColor: "transparent" },
  tag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#fff",
    borderRadius: 12,
    borderLeftWidth: 4,
    borderLeftColor: GREEN,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  tagTexts: { flex: 1 },
  tagLabel: { color: MUTED, fontSize: 12, fontWeight: "600" },
  tagTitle: { color: GREEN, fontWeight: "700" },
  pendingRow: { gap: 8, paddingVertical: 2 },
  pending: {
    width: 56,
    height: 56,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: "#FFFD",
    alignItems: "center",
    justifyContent: "center",
    padding: 4,
  },
  pendingImage: { width: "100%", height: "100%" },
  pendingName: { fontSize: 9, fontWeight: "700", color: GREEN, textAlign: "center" },
  pendingRemove: {
    position: "absolute",
    top: 3,
    right: 3,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: "#0F3D2ECC",
    alignItems: "center",
    justifyContent: "center",
  },
  composerRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  attach: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#FFFD",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  input: {
    flex: 1,
    backgroundColor: "#FFFD",
    borderRadius: 24,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    minHeight: 48,
    maxHeight: 130,
    fontSize: 15,
    color: "#1B1B1B",
  },
  send: {
    width: 48,
    height: 48,
    backgroundColor: GREEN,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
  sendDisabled: { opacity: 0.45 },
});
