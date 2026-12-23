import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Avatar } from "../components/Avatar.tsx";
import { api, type Conversation } from "../lib/api.ts";
import { useAuth } from "../lib/auth.tsx";
import { formatListTime, messagePreviewText, rentalEventText } from "../lib/chat.ts";
import { errorMessage } from "../lib/errors.ts";
import { useRealtimeEvents } from "../lib/realtime.tsx";
import { ConversationThread } from "./Conversation.tsx";

export function MessagesPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  const selectedId = id ? Number(id) : null;
  const { token, user } = useAuth();
  const [items, setItems] = useState<Conversation[] | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  useEffect(() => {
    void load();
  }, [load]);

  useRealtimeEvents(() => {
    void load();
  });

  return (
    <div className={`messages-split${selectedId ? " has-thread" : ""}`}>
      <aside className="conv-pane">
        <h1>{t("tabs.messages")}</h1>
        {error ? <p className="error">{error}</p> : null}
        {!items ? <p className="muted">…</p> : null}
        {items?.length === 0 ? <p className="muted">{t("chats.empty")}</p> : null}
        {items && items.length > 0 ? (
          <ul className="conv-list">
            {items.map((item) => {
              const last = item.lastMessage;
              const mine = last?.senderId === user?.id;
              let preview = "";
              if (last?.kind === "rental") {
                preview = rentalEventText(last, user?.id, item.otherName, t);
              } else if (last) {
                const text = messagePreviewText(last, t);
                preview = mine ? t("chats.you", { text }) : text;
              }
              return (
                <li key={item.id}>
                  <Link
                    to={`/messages/${item.id}?title=${encodeURIComponent(item.otherName)}`}
                    className={`conv-row${selectedId === item.id ? " is-active" : ""}`}
                  >
                    <Avatar name={item.otherName} uri={item.otherAvatarUrl} size={52} />
                    <div className="conv-body">
                      <div className="conv-line">
                        <strong>{item.otherName}</strong>
                        <span className={item.unread > 0 ? "unread-time" : "muted"}>
                          {formatListTime(item.updatedAt, t)}
                        </span>
                      </div>
                      <div className="conv-line">
                        <p className={item.unread > 0 ? "preview unread" : "preview"}>
                          {preview || t("chats.noMessages")}
                        </p>
                        {item.unread > 0 ? (
                          <span className="nav-badge">{item.unread > 99 ? "99+" : item.unread}</span>
                        ) : null}
                      </div>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : null}
      </aside>
      <section className="chat-pane">
        {selectedId ? (
          <ConversationThread key={selectedId} conversationId={selectedId} />
        ) : (
          <div className="chat-empty">
            <p>{t("chats.pick")}</p>
          </div>
        )}
      </section>
    </div>
  );
}
