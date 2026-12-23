import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, COOKIE_SESSION, type User } from "./api.ts";

const TOKEN_KEY = "kypsea.token";
const LEGACY_TOKEN_KEY = "copark.token";

function clearStoredToken() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(LEGACY_TOKEN_KEY);
}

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
  verifyEmail: (token: string) => Promise<void>;
  signInWithGoogle: (credential: string) => Promise<OAuthSignup | null>;
  completeGoogleSignup: (signupToken: string, username: string) => Promise<void>;
  signInWithApple: (
    idToken: string,
    nonce: string,
    fullName?: { firstName?: string; lastName?: string },
  ) => Promise<OAuthSignup | null>;
  completeAppleSignup: (signupToken: string, username: string) => Promise<void>;
  signOut: () => Promise<void>;
  updateProfile: (changes: { displayName: string; bio: string }) => Promise<void>;
  uploadAvatar: (file: File) => Promise<void>;
  deleteAvatar: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    clearStoredToken();
    api
      .me(COOKIE_SESSION)
      .then(({ user: me }) => {
        setToken(COOKIE_SESSION);
        setUser(me);
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  function storeSession(result: { user: User }) {
    clearStoredToken();
    setToken(COOKIE_SESSION);
    setUser(result.user);
  }

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      token,
      ready,
      signIn: async (identifier, password) => {
        storeSession(await api.login({ identifier, password }));
      },
      signUp: async (username, email, password) => api.register({ username, email, password }),
      verifyEmail: async (emailToken) => {
        storeSession(await api.verifyEmail(emailToken));
      },
      signInWithGoogle: async (credential) => {
        const result = await api.google(credential);
        if ("signupToken" in result) return result;
        storeSession(result);
        return null;
      },
      completeGoogleSignup: async (signupToken, username) => {
        storeSession(await api.googleUsername(signupToken, username));
      },
      signInWithApple: async (idToken, nonce, fullName) => {
        const result = await api.apple(idToken, nonce, fullName);
        if ("signupToken" in result) return result;
        storeSession(result);
        return null;
      },
      completeAppleSignup: async (signupToken, username) => {
        storeSession(await api.appleUsername(signupToken, username));
      },
      signOut: async () => {
        if (token) {
          try {
            await api.logout(token);
          } catch {
            /* local session still ends */
          }
        }
        clearStoredToken();
        setToken(null);
        setUser(null);
      },
      updateProfile: async (changes) => {
        if (!token) return;
        const result = await api.updateMe(token, changes);
        setUser(result.user);
      },
      uploadAvatar: async (file) => {
        if (!token) return;
        const result = await api.uploadAvatar(token, file);
        setUser(result.user);
      },
      deleteAvatar: async () => {
        if (!token) return;
        const result = await api.deleteAvatar(token);
        setUser(result.user);
      },
    }),
    [user, token, ready],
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
