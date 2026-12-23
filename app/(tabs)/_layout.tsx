import type { ColorValue } from "react-native";
import { Tabs } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "../../lib/auth";
import { useRealtime } from "../../lib/realtime";

const GREEN = "#0F3D2E";
const CREAM = "#F4EFE6";

type IconName = keyof typeof Ionicons.glyphMap;

function tabIcon(active: IconName, inactive: IconName) {
  return ({ color, focused, size }: { color: ColorValue; focused: boolean; size: number }) => (
    <Ionicons name={focused ? active : inactive} size={size} color={typeof color === "string" ? color : GREEN} />
  );
}

export default function TabsLayout() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { unread } = useRealtime();
  const { token } = useAuth();

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: GREEN },
        headerTintColor: CREAM,
        headerTitleStyle: { fontWeight: "700" },
        sceneStyle: { backgroundColor: CREAM },
        tabBarStyle: token
          ? {
              backgroundColor: GREEN,
              borderTopWidth: 0,
              height: 40 + insets.bottom,
              paddingTop: 4,
              paddingBottom: insets.bottom,
            }
          : { display: "none" },
        tabBarActiveTintColor: CREAM,
        tabBarInactiveTintColor: "#8FA89B",
        tabBarShowLabel: false,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{ title: t("tabs.map"), headerShown: false, tabBarIcon: tabIcon("map", "map-outline") }}
      />
      <Tabs.Screen
        name="bookings"
        options={{
          title: t("tabs.bookings"),
          href: token ? undefined : null,
          tabBarIcon: tabIcon("calendar", "calendar-outline"),
        }}
      />
      <Tabs.Screen
        name="chats"
        options={{
          title: t("tabs.messages"),
          href: token ? undefined : null,
          tabBarIcon: tabIcon("chatbubbles", "chatbubbles-outline"),
          tabBarBadge: unread > 0 ? (unread > 99 ? "99+" : unread) : undefined,
          tabBarBadgeStyle: { backgroundColor: "#2E9E5B", color: "#fff", fontWeight: "800" },
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: t("tabs.account"),
          href: token ? undefined : null,
          tabBarLabel: t("tabs.account"),
          tabBarIcon: tabIcon("person", "person-outline"),
        }}
      />
    </Tabs>
  );
}
