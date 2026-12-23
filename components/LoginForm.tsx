import { useRef, useState } from "react";
import { ActivityIndicator, Pressable, Text, type TextInputInstance } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { ApiError, api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { errorMessage } from "../lib/errors";
import { AuthField, AuthLayout, AuthLink, authStyles, CREAM } from "./AuthLayout";
import { SocialAuthButtons } from "./SocialAuthButtons";

export function LoginForm({ onSuccess, onClose }: { onSuccess?: () => void; onClose?: () => void }) {
  const { t } = useTranslation();
  const { signIn } = useAuth();
  const passwordRef = useRef<TextInputInstance>(null);
  const [identifier, setIdentifier] = useState("nina");
  const [password, setPassword] = useState("kypsea123");
  const [error, setError] = useState<string | null>(null);
  const [unverified, setUnverified] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    try {
      setBusy(true);
      setError(null);
      setNotice(null);
      setUnverified(false);
      await signIn(identifier, password);
      onSuccess?.();
    } catch (err) {
      setUnverified(err instanceof ApiError && err.code === "EMAIL_NOT_VERIFIED");
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout subtitle={t("auth.tagline")} onClose={onClose}>
      <AuthField
        icon="person-outline"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        placeholder={t("auth.identifier")}
        value={identifier}
        onChangeText={setIdentifier}
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <AuthField
        ref={passwordRef}
        icon="lock-closed-outline"
        secret
        autoComplete="password"
        placeholder={t("auth.password")}
        value={password}
        onChangeText={setPassword}
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      {error ? <Text style={authStyles.error}>{error}</Text> : null}
      {notice ? <Text style={authStyles.note}>{notice}</Text> : null}
      {unverified && identifier.includes("@") ? (
        <Pressable
          onPress={() => {
            setBusy(true);
            api
              .resendVerification(identifier.trim())
              .then(() => setNotice(t("auth.verificationSent")))
              .catch((err) => setError(errorMessage(err, t)))
              .finally(() => setBusy(false));
          }}
          disabled={busy}
        >
          <Text style={authStyles.link}>{t("auth.resendVerification")}</Text>
        </Pressable>
      ) : null}
      <Pressable style={authStyles.cta} onPress={submit} disabled={busy}>
        {busy ? <ActivityIndicator color={CREAM} /> : <Text style={authStyles.ctaText}>{t("auth.signIn")}</Text>}
      </Pressable>
      <SocialAuthButtons onSuccess={() => onSuccess?.()} />
      <AuthLink prompt={t("auth.goToRegister")} action={t("auth.createAccount")} onPress={() => router.push("/register")} />
    </AuthLayout>
  );
}
