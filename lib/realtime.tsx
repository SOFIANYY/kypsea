import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import { api, type ChatMessage } from "./api";
import { useAuth } from "./auth";
import { WS_URL } from "./config";

const RECONNECT_DELAY_MS = 3000;

export type RealtimeEvent =
  | { type: "message"; message: ChatMessage }
  | { type: "rental"; conversationId: number; rentalId: number };

type Listener = (event: RealtimeEvent) => void;

type RealtimeContextValue = {
  /** Messages the signed-in user has not read yet, across all conversations. */
  unread: number;
  setUnread: (count: number) => void;
  refreshUnread: () => void;
  subscribe: (listener: Listener) => () => void;
  sendMessage: (conversationId: number, body: string, spotId?: number | null) => boolean;
};

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

/** One socket per signed-in session, shared by the tab badge, the conversation list and the open chat. */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { token, user } = useAuth();
  const [unread, setUnread] = useState(0);
  const socketRef = useRef<WebSocket | null>(null);
  const listenersRef = useRef(new Set<Listener>());

  const refreshUnread = useCallback(() => {
    if (!token) return;
    api
      .unread(token)
      .then((result) => setUnread(result.count))
      .catch(() => {});
  }, [token]);

  useEffect(() => {
    if (!token) {
      setUnread(0);
      return;
    }
    let disposed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;

    function connect() {
      const socket = new WebSocket(WS_URL);
      socketRef.current = socket;
      socket.onopen = () => {
        socket.send(JSON.stringify({ type: "auth", token }));
        refreshUnread();
      };
      socket.onmessage = (event) => {
        let data: RealtimeEvent;
        try {
          data = JSON.parse(String(event.data));
        } catch {
          return;
        }
        if (data.type === "message" && data.message.senderId !== user?.id) {
          refreshUnread();
        }
        listenersRef.current.forEach((listener) => listener(data));
      };
      socket.onclose = () => {
        if (socketRef.current === socket) socketRef.current = null;
        if (!disposed) retry = setTimeout(connect, RECONNECT_DELAY_MS);
      };
    }

    connect();
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") refreshUnread();
    });
    return () => {
      disposed = true;
      clearTimeout(retry);
      appState.remove();
      socketRef.current?.close();
      socketRef.current = null;
    };
  }, [token, user?.id, refreshUnread]);

  const subscribe = useCallback((listener: Listener) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const sendMessage = useCallback((conversationId: number, body: string, spotId?: number | null) => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify({ type: "message", conversationId, body, spotId: spotId ?? null }));
    return true;
  }, []);

  const value = useMemo(
    () => ({ unread, setUnread, refreshUnread, subscribe, sendMessage }),
    [unread, refreshUnread, subscribe, sendMessage]
  );

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime() {
  const ctx = useContext(RealtimeContext);
  if (!ctx) {
    throw new Error("useRealtime must be used inside RealtimeProvider");
  }
  return ctx;
}

/** Calls `listener` for every realtime event while the component is mounted. */
export function useRealtimeEvents(listener: Listener) {
  const { subscribe } = useRealtime();
  const latest = useRef(listener);
  useEffect(() => {
    latest.current = listener;
  });
  useEffect(() => subscribe((event) => latest.current(event)), [subscribe]);
}
