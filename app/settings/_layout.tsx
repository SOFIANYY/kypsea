import { Redirect, Stack } from "expo-router";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../lib/auth";

export default function SettingsLayout() {
  const { t } = useTranslation();
  const { user, ready } = useAuth();

  if (!ready) return null;
  if (!user) return <Redirect href="/" />;

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: "#0F3D2E" },
        headerTintColor: "#F4EFE6",
        headerTitleStyle: { fontWeight: "700" },
        headerBackButtonDisplayMode: "minimal",
        contentStyle: { backgroundColor: "#F4EFE6" },
      }}
    >
      <Stack.Screen name="index" options={{ title: t("settings.title") }} />
      <Stack.Screen name="account" options={{ title: t("settings.account") }} />
      <Stack.Screen name="payout" options={{ title: t("payout.title") }} />
      <Stack.Screen name="language" options={{ title: t("profile.language") }} />
    </Stack>
  );
}
