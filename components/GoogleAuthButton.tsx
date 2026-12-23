import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import * as Google from "expo-auth-session/providers/google";
import { useTranslation } from "react-i18next";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { errorMessage } from "../lib/errors";
import { AuthField, authStyles, CREAM, GREEN } from "./AuthLayout";

type GoogleConfig = {
  clientId: string | null;
  iosClientId: string | null;
  androidClientId: string | null;
};

type Draft = {
  signupToken: string;
  email: string;
  suggestedUsername: string;
};

export function GoogleAuthButton({
  onSuccess,
  hideDivider = false,
  onError,
  onDraft,
}: {
  onSuccess: () => void;
  hideDivider?: boolean;
  onError?: (message: string | null) => void;
  onDraft?: (active: boolean) => void;
}) {
  const [config, setConfig] = useState<GoogleConfig | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .googleConfig()
      .then((next) => {
        if (!cancelled) setConfig(next);
      })
      .catch(() => {
        if (!cancelled) setConfig({ clientId: null, iosClientId: null, androidClientId: null });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!config?.clientId && !config?.iosClientId && !config?.androidClientId) return null;
  return <GoogleAuthReady config={config} onSuccess={onSuccess} hideDivider={hideDivider} onError={onError} onDraft={onDraft} />;
}

function GoogleLogo() {
  return (
    <Svg width={22} height={22} viewBox="0 0 48 48">
      <Path
        fill="#FFC107"
        d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z"
      />
      <Path
        fill="#FF3D00"
        d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z"
      />
      <Path
        fill="#4CAF50"
        d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238A11.91 11.91 0 0 1 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z"
      />
      <Path
        fill="#1976D2"
        d="M43.611 20.083H42V20H24v8h11.303a12.04 12.04 0 0 1-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z"
      />
    </Svg>
  );
}

function iosRedirectUri(clientId: string) {
  const id = clientId.replace(/\.apps\.googleusercontent\.com$/, "");
  return `com.googleusercontent.apps.${id}:/oauth2redirect`;
}

function GoogleAuthReady({
  config,
  onSuccess,
  hideDivider,
  onError,
  onDraft,
}: {
  config: GoogleConfig;
  onSuccess: () => void;
  hideDivider: boolean;
  onError?: (message: string | null) => void;
  onDraft?: (active: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const { signInWithGoogle, completeGoogleSignup } = useAuth();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [username, setUsername] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const handled = useRef<string | null>(null);
  const webClientId = config.clientId || config.iosClientId || config.androidClientId || "";
  const iosClientId = config.iosClientId || webClientId;

  const [request, response, promptAsync] = Google.useAuthRequest({
    clientId: webClientId,
    webClientId,
    iosClientId,
    androidClientId: config.androidClientId || webClientId,
    redirectUri: Platform.OS === "ios" && config.iosClientId ? iosRedirectUri(config.iosClientId) : undefined,
    selectAccount: true,
    language: i18n.language.slice(0, 2),
  });

  useEffect(() => {
    onError?.(error);
  }, [error, onError]);

  useEffect(() => {
    onDraft?.(draft != null);
  }, [draft, onDraft]);

  useEffect(() => {
    if (response?.type !== "success") return;
    const credential = response.authentication?.idToken || response.params.id_token;
    if (!credential || handled.current === credential) return;
    handled.current = credential;
    void finish(credential);
  }, [response]);

  async function finish(credential: string) {
    try {
      setBusy(true);
      setError(null);
      const pending = await signInWithGoogle(credential);
      if (pending) {
        setUsername(pending.suggestedUsername);
        setDraft(pending);
        onDraft?.(true);
        return;
      }
      onSuccess();
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  async function submitUsername() {
    if (!draft) return;
    try {
      setBusy(true);
      setError(null);
      await completeGoogleSignup(draft.signupToken, username.trim());
      onSuccess();
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  if (draft) {
    return (
      <View style={{ gap: 12, width: "100%" }}>
        <Text style={{ color: "#6B6458", textAlign: "center" }}>{t("auth.chooseUsernameHint", { email: draft.email })}</Text>
        <AuthField
          icon="at-outline"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username-new"
          placeholder={t("auth.username")}
          value={username}
          onChangeText={setUsername}
          returnKeyType="go"
          onSubmitEditing={() => void submitUsername()}
        />
        {error ? <Text style={authStyles.error}>{error}</Text> : null}
        <Pressable style={authStyles.cta} onPress={() => void submitUsername()} disabled={busy}>
          {busy ? <ActivityIndicator color={CREAM} /> : <Text style={authStyles.ctaText}>{t("auth.googleContinue")}</Text>}
        </Pressable>
        <Pressable
          onPress={() => {
            setDraft(null);
            onDraft?.(false);
            setError(null);
          }}
          hitSlop={8}
        >
          <Text style={{ color: GREEN, fontWeight: "700", textAlign: "center" }}>{t("dates.cancel")}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={{ gap: 12, alignItems: "center" }}>
      {!hideDivider ? <Text style={{ color: "#6B6458", textAlign: "center" }}>{t("auth.or")}</Text> : null}
      <Pressable
        style={{
          width: 48,
          height: 48,
          borderRadius: 24,
          borderWidth: 1,
          borderColor: "#DDD4C6",
          backgroundColor: "#fff",
          alignItems: "center",
          justifyContent: "center",
        }}
        onPress={() => void promptAsync()}
        disabled={!request || busy}
        accessibilityRole="button"
        accessibilityLabel={t("auth.continueWithGoogle")}
      >
        {busy ? <ActivityIndicator color={GREEN} /> : <GoogleLogo />}
      </Pressable>
      {error && !onError ? <Text style={authStyles.error}>{error}</Text> : null}
    </View>
  );
}
