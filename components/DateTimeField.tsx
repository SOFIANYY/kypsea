import { useState } from "react";
import { Modal, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTranslation } from "react-i18next";
import { formatDayLabel, formatHour } from "../lib/format";
import { formatLocale } from "../lib/i18n";

const GREEN = "#0F3D2E";
const CREAM = "#F4EFE6";
const MUTED = "#6B6458";

const uses24Hour = !/am|pm/i.test(formatHour(new Date(2020, 0, 1, 15)));

function clamp(date: Date, min: Date) {
  return date.getTime() < min.getTime() ? new Date(min) : date;
}

export function DateTimeField({
  label,
  value,
  min,
  onChange,
}: {
  label: string;
  value: Date;
  min: Date;
  onChange: (date: Date) => void;
}) {
  const { t } = useTranslation();
  const [iosOpen, setIosOpen] = useState(false);
  const [draft, setDraft] = useState(value);

  function openAndroid() {
    DateTimePickerAndroid.open({
      value,
      mode: "date",
      minimumDate: min,
      onChange: (event, day) => {
        if (event.type !== "set" || !day) return;
        DateTimePickerAndroid.open({
          value: day,
          mode: "time",
          is24Hour: uses24Hour,
          onChange: (timeEvent, time) => {
            if (timeEvent.type !== "set" || !time) return;
            const combined = new Date(day);
            combined.setHours(time.getHours(), time.getMinutes(), 0, 0);
            onChange(clamp(combined, min));
          },
        });
      },
    });
  }

  function open() {
    if (Platform.OS === "android") {
      openAndroid();
      return;
    }
    setDraft(value);
    setIosOpen(true);
  }

  return (
    <>
      <Pressable style={styles.field} onPress={open} accessibilityRole="button" accessibilityLabel={label}>
        <Ionicons name="calendar-outline" size={22} color={GREEN} />
        <View style={styles.texts}>
          <Text style={styles.label}>{label}</Text>
          <Text style={styles.value}>
            {formatDayLabel(value)} · {formatHour(value)}
          </Text>
        </View>
        <Ionicons name="chevron-down" size={18} color={MUTED} />
      </Pressable>

      {Platform.OS === "ios" ? (
        <Modal visible={iosOpen} transparent animationType="slide" onRequestClose={() => setIosOpen(false)}>
          <Pressable style={styles.backdrop} onPress={() => setIosOpen(false)} />
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>{label}</Text>
            <DateTimePicker
              value={draft}
              mode="datetime"
              display="inline"
              minimumDate={min}
              locale={formatLocale}
              accentColor={GREEN}
              themeVariant="light"
              onChange={(_, date) => date && setDraft(date)}
            />
            <View style={styles.sheetActions}>
              <Pressable style={styles.secondary} onPress={() => setIosOpen(false)}>
                <Text style={styles.secondaryText}>{t("dates.cancel")}</Text>
              </Pressable>
              <Pressable
                style={styles.primary}
                onPress={() => {
                  onChange(clamp(draft, min));
                  setIosOpen(false);
                }}
              >
                <Text style={styles.primaryText}>{t("dates.done")}</Text>
              </Pressable>
            </View>
          </View>
        </Modal>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#F8F5EF",
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: "#E6DED1",
  },
  texts: { flex: 1 },
  label: { color: MUTED, fontWeight: "600", fontSize: 12 },
  value: { color: "#1B1B1B", fontWeight: "800", fontSize: 16, marginTop: 2 },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: {
    backgroundColor: "#fff",
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 16,
    paddingBottom: 32,
    gap: 8,
  },
  sheetTitle: { color: GREEN, fontWeight: "800", fontSize: 17, textAlign: "center" },
  sheetActions: { flexDirection: "row", gap: 10 },
  primary: {
    flex: 1,
    backgroundColor: GREEN,
    borderRadius: 12,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryText: { color: CREAM, fontWeight: "700" },
  secondary: {
    flex: 1,
    borderRadius: 12,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: GREEN,
  },
  secondaryText: { color: GREEN, fontWeight: "700" },
});
