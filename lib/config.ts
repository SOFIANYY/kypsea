import Constants from "expo-constants";
import { Platform } from "react-native";

function defaultHost() {
  const hostUri = Constants.expoConfig?.hostUri ?? Constants.linkingUri ?? "";
  const host = hostUri.replace(/^\w+:\/\//, "").split(":")[0].split("/")[0];
  if (host && host !== "localhost" && host !== "127.0.0.1") {
    return host;
  }
  return Platform.OS === "android" ? "10.0.2.2" : "127.0.0.1";
}

function resolveApiUrl() {
  const configured = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, "");
  if (!__DEV__) {
    let url: URL | null = null;
    try {
      url = configured ? new URL(configured) : null;
    } catch {
      url = null;
    }
    if (!url || url.protocol !== "https:" || url.pathname !== "/api") {
      throw new Error("EXPO_PUBLIC_API_URL must be https://<the public site>/api in a release build.");
    }
    return `${url.origin}/api`;
  }
  return configured ?? `http://${defaultHost()}:4000`;
}

export const API_URL = resolveApiUrl();

/** Absolute URL on the API origin, or null when the value points somewhere else. */
export function apiUrlFor(value: string) {
  const absolute =
    value.startsWith("http://") || value.startsWith("https://")
      ? value
      : `${API_URL}${value.startsWith("/") ? value : `/${value}`}`;
  try {
    const target = new URL(absolute);
    const api = new URL(API_URL);
    return target.origin === api.origin ? absolute : null;
  } catch {
    return null;
  }
}

export function webMessageUrl(conversationId: number) {
  const origin = API_URL.replace(/:\d+$/, ":5173");
  return `${origin}/messages/${conversationId}`;
}
export const WS_URL = API_URL.replace(/^http/, "ws") + "/ws";
