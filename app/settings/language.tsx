import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTranslation } from "react-i18next";
import { LANGUAGE_LABELS, setAppLanguage, SUPPORTED_LANGUAGES, type Language } from "../../lib/i18n";

const GREEN = "#0F3D2E";
const CREAM = "#F4EFE6";
const BORDER = "#E6DED1";

export default function LanguageSettingsScreen() {
  const { t, i18n } = useTranslation();
  const language = (SUPPORTED_LANGUAGES.includes(i18n.language as Language) ? i18n.language : "fr") as Language;

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text style={styles.hint}>{t("settings.languageHint")}</Text>
      <View style={styles.group}>
        {SUPPORTED_LANGUAGES.map((code, index) => {
          const selected = language === code;
          return (
            <Pressable
              key={code}
              style={[styles.row, index < SUPPORTED_LANGUAGES.length - 1 && styles.rowBorder, selected && styles.rowSelected]}
              onPress={() => void setAppLanguage(code)}
              accessibilityRole="button"
              accessibilityState={{ selected }}
            >
              <Text style={[styles.label, selected && styles.labelSelected]}>{LANGUAGE_LABELS[code]}</Text>
              {selected ? <Ionicons name="checkmark" size={18} color={CREAM} /> : null}
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 16, gap: 12 },
  hint: { color: "#6B6458", lineHeight: 18 },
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
    minHeight: 52,
    paddingHorizontal: 14,
    gap: 8,
  },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: BORDER },
  rowSelected: { backgroundColor: GREEN },
  label: { flex: 1, color: "#1B1B1B", fontWeight: "600", fontSize: 16 },
  labelSelected: { color: CREAM },
});
