import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Avatar } from "../components/Avatar.tsx";
import { CheckoutDialog } from "../components/CheckoutDialog.tsx";
import { RentalCard } from "../components/RentalCard.tsx";
import { api, COOKIE_SESSION, type ChatMessage, type Conversation, type MessageAttachment, type Rental, type RentalStatus } from "../lib/api.ts";
import { useAuth } from "../lib/auth.tsx";
import { formatDaySeparator, isImageMime, isSameDay, rentalEventText } from "../lib/chat.ts";
import { errorMessage } from "../lib/errors.ts";
import { uploadableImage } from "../lib/photos.ts";
import { formatTime } from "../lib/format.ts";
import { mediaUrl } from "../lib/media.ts";
import { useRealtime, useRealtimeEvents } from "../lib/realtime.tsx";
import { ReviewDialog } from "./ReviewDialog.tsx";

const GROUP_WINDOW_MS = 5 * 60 * 1000;
const MAX_CHAT_FILES = 5;
const ACCEPT_FILES = "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif,application/pdf,text/plain,application/zip,.doc,.docx,.xls,.xlsx";

type Item =
  | { type: "day"; key: string; label: string }
  | { type: "text"; key: string; message: ChatMessage; grouped: boolean }
  | { type: "rental"; key: string; message: ChatMessage; latest: boolean };

type PendingFile = { id: string; file: File; preview: string | null };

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

function fileHref(url: string) {
  return mediaUrl(url) ?? url;
}

function isPrivateFile(url: string) {
  return /\/conversations\/\d+\/files\/\d+/.test(url);
}

function PrivateFile({
  item,
  token,
  mine,
  onOpen,
}: {
  item: MessageAttachment;
  token: string | null;
  mine: boolean;
  onOpen: (url: string) => void;
}) {
  const href = fileHref(item.url);
  const [src, setSrc] = useState<string | null>(isPrivateFile(href) ? null : href);

  useEffect(() => {
    if (!isPrivateFile(href)) {
      setSrc(href);
      return;
    }
    if (!token) return;
    let objectUrl: string | null = null;
    let cancelled = false;
    fetch(href, {
      credentials: "include",
      headers: token !== COOKIE_SESSION ? { Authorization: `Bearer ${token}` } : {},
    })
      .then((response) => {
        if (!response.ok) throw new Error("file");
        return response.blob();
      })
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        if (cancelled) URL.revokeObjectURL(objectUrl);
        else setSrc(objectUrl);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [href, token]);

  if (!src) return null;
  if (isImageMime(item.mimeType)) {
    return (
      <button type="button" className="bubble-photo" onClick={() => onOpen(src)}>
        <img src={src} alt={item.name} />
      </button>
    );
  }
  return (
    <a
      className={`bubble-file${mine ? " mine" : ""}`}
      href={src}
      download={item.name}
      onClick={(event) => {
        if (!isPrivateFile(href)) return;
        event.preventDefault();
        const link = document.createElement("a");
        link.href = src;
        link.download = item.name;
        link.click();
      }}
    >
      <span className="bubble-file-icon" aria-hidden>
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z" />
          <path d="M14 3v5h5" />
        </svg>
      </span>
      <span className="bubble-file-name">{item.name}</span>
    </a>
  );
}

function MessageAttachments({
  attachments,
  mine,
  token,
  onOpen,
}: {
  attachments: MessageAttachment[];
  mine: boolean;
  token: string | null;
  onOpen: (url: string) => void;
}) {
  if (attachments.length === 0) return null;
  return (
    <div className="bubble-atts">
      {attachments.map((item) => (
        <PrivateFile key={item.id} item={item} token={token} mine={mine} onOpen={onOpen} />
      ))}
    </div>
  );
}

export function ConversationThread({ conversationId }: { conversationId: number }) {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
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
  const [reviewing, setReviewing] = useState<Rental | null>(null);
  const [paying, setPaying] = useState<Rental | null>(null);
  const [spotTag, setSpotTag] = useState(
    params.get("spotId") && params.get("spotTitle")
      ? { id: Number(params.get("spotId")), title: params.get("spotTitle") ?? "" }
      : null,
  );
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const otherName = conversation?.otherName ?? params.get("title") ?? "";

  const markRead = useCallback(
    (messageId: number) => {
      if (!token) return;
      api
        .markRead(token, conversationId, messageId)
        .then((result) => setUnread(result.unread))
        .catch(() => {});
    },
    [token, conversationId, setUnread],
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

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  useEffect(() => {
    return () => {
      setPending((current) => {
        for (const item of current) {
          if (item.preview) URL.revokeObjectURL(item.preview);
        }
        return current;
      });
    };
  }, []);

  useRealtimeEvents((event) => {
    if (event.type === "message" && event.message.conversationId === conversationId) {
      setMessages((current) =>
        current.some((item) => item.id === event.message.id) ? current : [...current, event.message],
      );
      if (event.message.senderId !== user?.id) markRead(event.message.id);
    }
    if (event.type === "rental" && event.conversationId === conversationId) {
      void load();
    }
  });

  async function changeStatus(rental: Rental, status: RentalStatus) {
    if (!token) return;
    try {
      setBusyRental(rental.id);
      await api.setRentalStatus(token, rental.id, status);
      await load();
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusyRental(null);
    }
  }

  function clearPending() {
    setPending((current) => {
      for (const item of current) {
        if (item.preview) URL.revokeObjectURL(item.preview);
      }
      return [];
    });
  }

  async function onPickFiles(list: FileList | null) {
    if (!list) return;
    const files = await Promise.all(
      [...list].map((file) => (file.type.startsWith("image/") || /\.hei[cf]$/i.test(file.name) ? uploadableImage(file) : file)),
    );
    setPending((current) => {
      const next = [...current];
      for (const file of files) {
        if (next.length >= MAX_CHAT_FILES) break;
        const image = file.type.startsWith("image/");
        next.push({
          id: `${file.name}-${file.size}-${file.lastModified}-${next.length}`,
          file,
          preview: image ? URL.createObjectURL(file) : null,
        });
      }
      return next;
    });
    if (fileRef.current) fileRef.current.value = "";
  }

  function removePending(id: string) {
    setPending((current) => {
      const target = current.find((item) => item.id === id);
      if (target?.preview) URL.revokeObjectURL(target.preview);
      return current.filter((item) => item.id !== id);
    });
  }

  async function onSend(event: FormEvent) {
    event.preventDefault();
    const body = draft.trim();
    if ((!body && pending.length === 0) || sending) return;

    if (pending.length > 0) {
      if (!token) return;
      try {
        setSending(true);
        setError(null);
        const result = await api.sendChatMessage(token, conversationId, {
          text: body,
          spotId: spotTag?.id,
          files: pending.map((item) => item.file),
        });
        setMessages((current) =>
          current.some((item) => item.id === result.message.id) ? current : [...current, result.message],
        );
        setDraft("");
        setSpotTag(null);
        clearPending();
      } catch (err) {
        setError(errorMessage(err, t));
      } finally {
        setSending(false);
      }
      return;
    }

    const ok = sendMessage(conversationId, body, spotTag?.id);
    if (!ok) {
      setError(t("chat.offline"));
      return;
    }
    setDraft("");
    setSpotTag(null);
  }

  const items = useMemo(
    () => buildItems(messages, (iso) => formatDaySeparator(iso, t)),
    [messages, t],
  );

  return (
    <div className="chat-page">
      <header className="chat-head">
        <Link to="/messages" className="chat-back">
          ←
        </Link>
        <div className="chat-peer">
          <Link to={conversation ? `/profile/${conversation.otherId}` : "#"} className="chat-peer-main">
            <Avatar name={otherName || "?"} uri={conversation?.otherAvatarUrl} size={40} />
            <div>
              <h1>{otherName || t("nav.chat")}</h1>
              <span className="chat-peer-hint">{t("chat.profile")}</span>
            </div>
          </Link>
          {conversation ? (
            <Link to={`/profile/${conversation.otherId}/spots`} className="chat-spots-link">
              {t("chat.theirSpots")}
            </Link>
          ) : null}
        </div>
      </header>
      {error ? <p className="error chat-error">{error}</p> : null}
      <div className="chat-thread">
        <div className="chat-col">
          {items.map((item) => {
            if (item.type === "day") {
              return (
                <p key={item.key} className="day-sep">
                  {item.label}
                </p>
              );
            }
            if (item.type === "rental") {
              const rental = rentals.find((row) => row.id === item.message.rentalId);
              return (
                <div key={item.key} className="rental-event">
                  <p className="rental-event-label">{rentalEventText(item.message, user?.id, otherName, t)}</p>
                  {item.latest && rental ? (
                    <RentalCard
                      rental={rental}
                      busy={busyRental === rental.id}
                      onStatus={(status) => void changeStatus(rental, status)}
                      onReview={() => setReviewing(rental)}
                      onPay={undefined}
                      onPress={() => navigate(`/spots/${rental.spotId}`)}
                    />
                  ) : null}
                </div>
              );
            }
            const mine = item.message.senderId === user?.id;
            const attachments = item.message.attachments ?? [];
            return (
              <div key={item.key} className={`bubble-row${mine ? " mine" : ""}${item.grouped ? " grouped" : ""}`}>
                <div className={`bubble${mine ? " mine" : ""}`}>
                  {item.message.spotId && item.message.spotTitle ? (
                    <Link to={`/spots/${item.message.spotId}`} className="spot-tag">
                      {item.message.spotTitle}
                    </Link>
                  ) : item.message.spotTitle ? (
                    <p className="spot-tag">{item.message.spotTitle}</p>
                  ) : null}
                  <MessageAttachments attachments={attachments} mine={mine} token={token} onOpen={setLightbox} />
                  {item.message.body ? <p>{item.message.body}</p> : null}
                  {!item.grouped ? <time>{formatTime(item.message.createdAt)}</time> : null}
                </div>
              </div>
            );
          })}
          <div ref={bottomRef} />
        </div>
      </div>
      <form className="composer" onSubmit={(event) => void onSend(event)}>
        {pending.length > 0 ? (
          <div className="composer-files">
            {pending.map((item) => (
              <div key={item.id} className="composer-file">
                {item.preview ? (
                  <img src={item.preview} alt={item.file.name} />
                ) : (
                  <span className="composer-file-doc">{item.file.name}</span>
                )}
                <button
                  type="button"
                  className="composer-file-remove"
                  aria-label={t("chat.removeFile")}
                  onClick={() => removePending(item.id)}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        ) : null}
        <div className="composer-bar">
          {spotTag ? (
            <button type="button" className="chip composer-tag" onClick={() => setSpotTag(null)}>
              {spotTag.title} ×
            </button>
          ) : null}
          <input
            ref={fileRef}
            type="file"
            hidden
            multiple
            accept={ACCEPT_FILES}
            onChange={(event) => onPickFiles(event.target.files)}
          />
          <button
            type="button"
            className="composer-attach"
            aria-label={t("chat.attach")}
            title={t("chat.attach")}
            disabled={sending || pending.length >= MAX_CHAT_FILES}
            onClick={() => fileRef.current?.click()}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48" />
            </svg>
          </button>
          <input
            className="composer-field"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={t("chat.placeholder")}
            disabled={sending}
          />
          <button type="submit" className="btn primary composer-send" disabled={sending || (!draft.trim() && pending.length === 0)}>
            {t("chat.send")}
          </button>
        </div>
      </form>
      {lightbox ? (
        <button type="button" className="chat-lightbox" aria-label={t("chat.closePhoto")} onClick={() => setLightbox(null)}>
          <img src={lightbox} alt="" />
        </button>
      ) : null}
      {paying && token ? (
        <CheckoutDialog
          token={token}
          rentalId={paying.id}
          conversationId={paying.conversationId}
          title={paying.spotTitle}
          onClose={() => setPaying(null)}
          onPaid={() => {
            setPaying(null);
            void load();
          }}
        />
      ) : null}
      {reviewing ? (
        <ReviewDialog
          rental={reviewing}
          onClose={() => setReviewing(null)}
          onDone={() => {
            setReviewing(null);
            void load();
          }}
        />
      ) : null}
    </div>
  );
}
