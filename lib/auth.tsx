import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, type User } from "./api";
import { clearChatCache } from "./chatCache";

const TOKEN_KEY = "kypsea.token";

type OAuthSignup = {
  needsUsername: true;
  signupToken: string;
  email: string;
  suggestedUsername: string;
};

type AuthContextValue = {
  user: User | null;
  token: string | null;
  ready: boolean;
  signIn: (identifier: string, password: string) => Promise<void>;
  signUp: (username: string, email: string, password: string) => Promise<{ needsVerification: true; email: string }>;
  signInWithGoogle: (credential: string) => Promise<OAuthSignup | null>;
  completeGoogleSignup: (signupToken: string, username: string) => Promise<void>;
  signInWithApple: (
    idToken: string,
    nonce: string,
    fullName?: { firstName?: string; lastName?: string }
  ) => Promise<OAuthSignup | null>;
  completeAppleSignup: (signupToken: string, username: string) => Promise<void>;
  signOut: () => Promise<void>;
  updateProfile: (changes: { displayName: string; bio: string }) => Promise<void>;
  uploadAvatar: (uri: string) => Promise<void>;
  deleteAvatar: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

async function readToken() {
  const secure = await SecureStore.getItemAsync(TOKEN_KEY);
  if (secure) return secure;
  const legacy = await AsyncStorage.getItem(TOKEN_KEY);
  if (!legacy) return null;
  await SecureStore.setItemAsync(TOKEN_KEY, legacy);
  await AsyncStorage.removeItem(TOKEN_KEY);
  return legacy;
}

async function writeToken(value: string) {
  await SecureStore.setItemAsync(TOKEN_KEY, value);
  await AsyncStorage.removeItem(TOKEN_KEY);
}

async function clearToken() {
  await SecureStore.deleteItemAsync(TOKEN_KEY);
  await AsyncStorage.removeItem(TOKEN_KEY);
  clearChatCache();
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      const stored = await readToken();
      if (stored) {
        try {
          const { user: me } = await api.me(stored);
          setToken(stored);
          setUser(me);
        } catch {
          await clearToken();
        }
      }
      setReady(true);
    })();
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      token,
      ready,
      signIn: async (identifier, password) => {
        const result = await api.login({ identifier, password });
        await writeToken(result.token);
        setToken(result.token);
        setUser(result.user);
      },
      signUp: (username, email, password) => api.register({ username, email, password }),
      signInWithGoogle: async (credential) => {
        const result = await api.google(credential);
        if ("signupToken" in result) return result;
        await writeToken(result.token);
        setToken(result.token);
        setUser(result.user);
        return null;
      },
      completeGoogleSignup: async (signupToken, username) => {
        const result = await api.googleUsername(signupToken, username);
        await writeToken(result.token);
        setToken(result.token);
        setUser(result.user);
      },
      signInWithApple: async (idToken, nonce, fullName) => {
        const result = await api.apple(idToken, nonce, fullName);
        if ("signupToken" in result) return result;
        await writeToken(result.token);
        setToken(result.token);
        setUser(result.user);
        return null;
      },
      completeAppleSignup: async (signupToken, username) => {
        const result = await api.appleUsername(signupToken, username);
        await writeToken(result.token);
        setToken(result.token);
        setUser(result.user);
      },
      signOut: async () => {
        if (token) {
          try {
            await api.logout(token);
          } catch {
            /* local session still ends */
          }
        }
        await clearToken();
        setToken(null);
        setUser(null);
      },
      updateProfile: async (changes) => {
        if (!token) return;
        const result = await api.updateMe(token, changes);
        setUser(result.user);
      },
      uploadAvatar: async (uri) => {
        if (!token) return;
        const result = await api.uploadAvatar(token, uri);
        setUser(result.user);
      },
      deleteAvatar: async () => {
        if (!token) return;
        const result = await api.deleteAvatar(token);
        setUser(result.user);
      },
    }),
    [user, token, ready]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
