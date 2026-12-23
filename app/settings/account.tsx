import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../lib/auth";

const MUTED = "#6B6458";
const BORDER = "#E6DED1";

export default function AccountSettingsScreen() {
  const { t } = useTranslation();
  const { user } = useAuth();
  if (!user) return null;

  return (
    <View style={styles.screen}>
      <View style={styles.group}>
        <View style={[styles.row, styles.rowBorder]}>
          <Text style={styles.label}>{t("auth.email")}</Text>
          <Text style={styles.value}>{user.email}</Text>
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>{t("auth.username")}</Text>
          <Text style={styles.value}>@{user.username}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 16 },
  group: {
    backgroundColor: "#fff",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: BORDER,
    overflow: "hidden",
  },
  row: { paddingHorizontal: 14, paddingVertical: 14, gap: 4 },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: BORDER },
  label: { color: MUTED, fontSize: 13 },
  value: { color: "#1B1B1B", fontWeight: "700", fontSize: 16 },
});
