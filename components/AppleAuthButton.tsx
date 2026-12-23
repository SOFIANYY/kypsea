import { useEffect, useState } from "react";
import { ActivityIndicator, Platform, Pressable, Text, View } from "react-native";
import * as AppleAuthentication from "expo-apple-authentication";
import * as Crypto from "expo-crypto";
import Svg, { Path } from "react-native-svg";
import { useTranslation } from "react-i18next";
import { useAuth } from "../lib/auth";
import { errorMessage } from "../lib/errors";
import { AuthField, authStyles, CREAM, GREEN } from "./AuthLayout";

type Draft = {
  signupToken: string;
  email: string;
  suggestedUsername: string;
};

function AppleLogo({ color = "#fff" }: { color?: string }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24">
      <Path
        fill={color}
        d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M13 3.5c.73-.83 1.94-1.46 2.94-1.5.13 1.17-.34 2.35-1.04 3.19-.69.85-1.83 1.51-2.95 1.42-.15-1.15.41-2.35 1.05-3.11"
      />
    </Svg>
  );
}

async function randomNonce() {
  const bytes = await Crypto.getRandomBytesAsync(16);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function AppleAuthButton({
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
  const { t } = useTranslation();
  const { signInWithApple, completeAppleSignup } = useAuth();
  const [available, setAvailable] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [username, setUsername] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    onError?.(error);
  }, [error, onError]);

  useEffect(() => {
    onDraft?.(draft != null);
  }, [draft, onDraft]);

  useEffect(() => {
    if (Platform.OS !== "ios") return;
    let cancelled = false;
    AppleAuthentication.isAvailableAsync()
      .then((ok) => {
        if (!cancelled) setAvailable(ok);
      })
      .catch(() => {
        if (!cancelled) setAvailable(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function onPress() {
    try {
      setBusy(true);
      setError(null);
      const nonce = await randomNonce();
      const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce);
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
        nonce: hashedNonce,
      });
      if (!credential.identityToken) {
        setError(t("errors.APPLE_TOKEN_INVALID"));
        return;
      }
      const pending = await signInWithApple(credential.identityToken, nonce, {
        firstName: credential.fullName?.givenName ?? undefined,
        lastName: credential.fullName?.familyName ?? undefined,
      });
      if (pending) {
        setUsername(pending.suggestedUsername);
        setDraft(pending);
        onDraft?.(true);
        return;
      }
      onSuccess();
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === "ERR_REQUEST_CANCELED") return;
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
      await completeAppleSignup(draft.signupToken, username.trim());
      onSuccess();
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  if (!available) return null;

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
          {busy ? <ActivityIndicator color={CREAM} /> : <Text style={authStyles.ctaText}>{t("auth.appleContinue")}</Text>}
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
          backgroundColor: "#000",
          alignItems: "center",
          justifyContent: "center",
        }}
        onPress={() => void onPress()}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={t("auth.continueWithApple")}
      >
        {busy ? <ActivityIndicator color="#fff" /> : <AppleLogo />}
      </Pressable>
      {error && !onError ? <Text style={authStyles.error}>{error}</Text> : null}
    </View>
  );
}
