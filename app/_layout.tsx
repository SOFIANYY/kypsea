import "../lib/i18n";
import * as WebBrowser from "expo-web-browser";
import { Stack } from "expo-router";

WebBrowser.maybeCompleteAuthSession();
import { StatusBar } from "expo-status-bar";
import { useTranslation } from "react-i18next";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AppSplash } from "../components/AppSplash";
import { AuthProvider, useAuth } from "../lib/auth";
import { RealtimeProvider } from "../lib/realtime";
import { SearchProvider } from "../lib/search";

function RootNavigator() {
  const { t } = useTranslation();
  const { ready } = useAuth();

  return (
    <AppSplash ready={ready}>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: "#0F3D2E" },
          headerTintColor: "#F4EFE6",
          headerTitleStyle: { fontWeight: "700" },
          headerBackButtonDisplayMode: "minimal",
          contentStyle: { backgroundColor: "#F4EFE6" },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false, title: "Kypsea" }} />
        <Stack.Screen name="login" options={{ title: t("nav.signIn"), presentation: "modal", headerShown: false }} />
        <Stack.Screen
          name="register"
          options={{ title: t("nav.register"), presentation: "modal", headerShown: false }}
        />
        <Stack.Screen name="offer" options={{ title: t("nav.offer") }} />
        <Stack.Screen name="chat/[id]" options={{ title: t("nav.chat"), contentStyle: { backgroundColor: "#F6F1E8" } }} />
        <Stack.Screen name="profile/[id]" options={{ title: t("nav.profile") }} />
        <Stack.Screen name="settings" options={{ headerShown: false }} />
        <Stack.Screen name="listings/[userId]" options={{ title: t("nav.profile") }} />
        <Stack.Screen name="spots/[id]" options={{ title: t("nav.offer") }} />
        <Stack.Screen name="reviews/[userId]" options={{ title: t("nav.reviews") }} />
        <Stack.Screen name="search" options={{ title: t("search.title"), presentation: "modal" }} />
        <Stack.Screen name="review/[rentalId]" options={{ title: t("nav.review"), presentation: "modal" }} />
        <Stack.Screen name="pay/return" options={{ headerShown: false }} />
      </Stack>
    </AppSplash>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <AuthProvider>
          <RealtimeProvider>
            <SearchProvider>
              <RootNavigator />
            </SearchProvider>
          </RealtimeProvider>
        </AuthProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
