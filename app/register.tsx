import { useRef, useState } from "react";
import { ActivityIndicator, Pressable, Text, type TextInputInstance } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { AuthField, AuthLayout, AuthLink, authStyles, CREAM } from "../components/AuthLayout";
import { SocialAuthButtons } from "../components/SocialAuthButtons";
import { useAuth } from "../lib/auth";
import { errorMessage } from "../lib/errors";

export default function RegisterScreen() {
  const { t } = useTranslation();
  const { signUp } = useAuth();
  const emailRef = useRef<TextInputInstance>(null);
  const passwordRef = useRef<TextInputInstance>(null);
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function submit() {
    try {
      setBusy(true);
      setError(null);
      const result = await signUp(username.trim(), email.trim(), password);
      setSentTo(result.email);
    } catch (err) {
      setError(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      title={sentTo ? t("auth.checkEmailTitle") : t("auth.registerTitle")}
      subtitle={sentTo ? t("auth.checkEmailBody", { email: sentTo }) : t("auth.registerSubtitle")}
      onClose={() => router.back()}
    >
      {sentTo ? (
        <AuthLink prompt={t("auth.goToSignIn")} action={t("auth.signIn")} onPress={() => router.back()} />
      ) : (
        <>
          <AuthField
            icon="at-outline"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username-new"
            placeholder={t("auth.username")}
            value={username}
            onChangeText={setUsername}
            returnKeyType="next"
            onSubmitEditing={() => emailRef.current?.focus()}
          />
          <AuthField
            ref={emailRef}
            icon="mail-outline"
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            placeholder={t("auth.email")}
            value={email}
            onChangeText={setEmail}
            returnKeyType="next"
            onSubmitEditing={() => passwordRef.current?.focus()}
          />
          <AuthField
            ref={passwordRef}
            icon="lock-closed-outline"
            secret
            autoComplete="new-password"
            placeholder={t("auth.password")}
            value={password}
            onChangeText={setPassword}
            returnKeyType="go"
            onSubmitEditing={submit}
          />
          {error ? <Text style={authStyles.error}>{error}</Text> : null}
          <Pressable style={authStyles.cta} onPress={submit} disabled={busy}>
            {busy ? <ActivityIndicator color={CREAM} /> : <Text style={authStyles.ctaText}>{t("auth.register")}</Text>}
          </Pressable>
          <SocialAuthButtons
            onSuccess={() => {
              if (router.canDismiss()) router.dismissAll();
              else router.back();
            }}
          />
          <AuthLink prompt={t("auth.goToSignIn")} action={t("auth.signIn")} onPress={() => router.back()} />
        </>
      )}
    </AuthLayout>
  );
}
