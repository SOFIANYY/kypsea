import { useState } from "react";
import { Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { AppleAuthButton } from "./AppleAuthButton";
import { authStyles } from "./AuthLayout";
import { GoogleAuthButton } from "./GoogleAuthButton";

/** Google + Apple icon row under the password form (Apple on iOS only). */
export function SocialAuthButtons({ onSuccess }: { onSuccess: () => void }) {
  const { t } = useTranslation();
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [appleError, setAppleError] = useState<string | null>(null);
  const [googleDraft, setGoogleDraft] = useState(false);
  const [appleDraft, setAppleDraft] = useState(false);
  const error = appleError || googleError;
  const choosingUsername = googleDraft || appleDraft;
  return (
    <View style={{ gap: 12, width: "100%" }}>
      {choosingUsername ? null : <Text style={{ color: "#6B6458", textAlign: "center" }}>{t("auth.or")}</Text>}
      <View
        style={{
          flexDirection: choosingUsername ? "column" : "row",
          justifyContent: "center",
          alignItems: choosingUsername ? "stretch" : "center",
          gap: 16,
          width: "100%",
        }}
      >
        {appleDraft ? null : (
          <GoogleAuthButton onSuccess={onSuccess} hideDivider onError={setGoogleError} onDraft={setGoogleDraft} />
        )}
        {googleDraft ? null : (
          <AppleAuthButton onSuccess={onSuccess} hideDivider onError={setAppleError} onDraft={setAppleDraft} />
        )}
      </View>
      {error && !choosingUsername ? <Text style={authStyles.error}>{error}</Text> : null}
    </View>
  );
}
