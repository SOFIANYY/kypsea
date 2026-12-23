import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTranslation } from "react-i18next";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { LANGUAGE_LABELS, SUPPORTED_LANGUAGES, type Language } from "../../lib/i18n";

const GREEN = "#0F3D2E";
const MUTED = "#6B6458";
const BORDER = "#E6DED1";

export default function SettingsScreen() {
  const { t, i18n } = useTranslation();
  const { user, token, signOut } = useAuth();
  const [payoutReady, setPayoutReady] = useState(false);
  const language = (SUPPORTED_LANGUAGES.includes(i18n.language as Language) ? i18n.language : "fr") as Language;

  useFocusEffect(
    useCallback(() => {
      if (!token) return;
      api.payout(token).then((result) => setPayoutReady(result.ready)).catch(() => {});
    }, [token])
  );

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <View style={styles.group}>
        <Row
          icon="person-outline"
          title={t("settings.account")}
          detail={user?.email}
          onPress={() => router.push("/settings/account")}
        />
        <Row
          icon="card-outline"
          title={t("payout.title")}
          detail={payoutReady ? t("payout.ready") : undefined}
          onPress={() => router.push("/settings/payout")}
        />
        <Row
          icon="language-outline"
          title={t("profile.language")}
          detail={LANGUAGE_LABELS[language]}
          onPress={() => router.push("/settings/language")}
          last
        />
      </View>
      <Pressable
        style={styles.signOut}
        onPress={async () => {
          await signOut();
          router.navigate("/");
        }}
      >
        <Ionicons name="log-out-outline" size={18} color="#A33B2B" />
        <Text style={styles.signOutText}>{t("profile.signOut")}</Text>
      </Pressable>
    </ScrollView>
  );
}

function Row({
  icon,
  title,
  detail,
  onPress,
  last,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  detail?: string;
  onPress: () => void;
  last?: boolean;
}) {
  return (
    <Pressable
      style={[styles.row, !last && styles.rowBorder]}
      onPress={onPress}
      accessibilityRole="button"
    >
      <Ionicons name={icon} size={20} color={GREEN} />
      <View style={styles.copy}>
        <Text style={styles.title}>{title}</Text>
        {detail ? (
          <Text style={styles.detail} numberOfLines={2}>
            {detail}
          </Text>
        ) : null}
      </View>
      <Ionicons name="chevron-forward" size={18} color={MUTED} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 16, gap: 16, paddingBottom: 40 },
  group: {
    backgroundColor: "#fff",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: BORDER,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    minHeight: 58,
  },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: BORDER },
  copy: { flex: 1, gap: 2 },
  title: { color: "#1B1B1B", fontWeight: "700", fontSize: 16 },
  detail: { color: MUTED, fontSize: 13 },
  signOut: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 14,
  },
  signOutText: { color: "#A33B2B", fontWeight: "700" },
});
