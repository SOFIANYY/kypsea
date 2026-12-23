import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import * as Location from "expo-location";
import { router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useTranslation } from "react-i18next";
import { DateTimeField } from "../components/DateTimeField";
import { api, type PlaceSuggestion } from "../lib/api";
import { errorMessage } from "../lib/errors";
import { DEFAULT_DURATION_MS, useSearch, type Place } from "../lib/search";

const GREEN = "#0F3D2E";
const CREAM = "#F4EFE6";
const MUTED = "#6B6458";
const BORDER = "#E6DED1";
const HOUR = 60 * 60 * 1000;
const SUGGEST_DELAY_MS = 300;

export default function SearchScreen() {
  const { t, i18n } = useTranslation();
  const search = useSearch();
  const [query, setQuery] = useState(search.place?.label ?? "");
  const [place, setPlace] = useState<Place | null>(search.place);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [suggesting, setSuggesting] = useState(false);
  const [near, setNear] = useState<{ latitude: number; longitude: number } | null>(null);
  const [isNow, setIsNow] = useState(search.isNow);
  const [from, setFrom] = useState(() => search.currentPeriod().from);
  const [to, setTo] = useState(() => search.currentPeriod().to);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    Location.getLastKnownPositionAsync()
      .then((position) => {
        if (position) setNear({ latitude: position.coords.latitude, longitude: position.coords.longitude });
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const text = query.trim();
    if (text.length < 2 || text === place?.label) {
      setSuggestions([]);
      setSuggesting(false);
      return;
    }
    const id = ++requestId.current;
    setSuggesting(true);
    const timer = setTimeout(async () => {
      try {
        const result = await api.places(text, i18n.language, near);
        if (id !== requestId.current) return;
        setSuggestions(result.places);
        setError(null);
      } catch (err) {
        if (id === requestId.current) setError(errorMessage(err, t));
      } finally {
        if (id === requestId.current) setSuggesting(false);
      }
    }, SUGGEST_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query, place, near, i18n.language, t]);

  function pickSuggestion(suggestion: PlaceSuggestion) {
    setPlace({ latitude: suggestion.latitude, longitude: suggestion.longitude, label: suggestion.label });
    setQuery(suggestion.label);
    setSuggestions([]);
  }

  function chooseNearMe() {
    setPlace(null);
    setQuery("");
    setSuggestions([]);
  }

  function changeFrom(date: Date) {
    setIsNow(false);
    setFrom(date);
    if (to.getTime() <= date.getTime()) {
      setTo(new Date(date.getTime() + DEFAULT_DURATION_MS));
    }
  }

  function changeTo(date: Date) {
    setIsNow(false);
    setTo(date);
  }

  function chooseNow() {
    const start = new Date();
    setIsNow(true);
    setFrom(start);
    setTo(new Date(start.getTime() + DEFAULT_DURATION_MS));
  }

  function submit() {
    if (query.trim() && !place && suggestions[0]) {
      search.setPlace({
        latitude: suggestions[0].latitude,
        longitude: suggestions[0].longitude,
        label: suggestions[0].label,
      });
    } else {
      search.setPlace(query.trim() ? place : null);
    }
    if (isNow) {
      search.resetToNow();
    } else {
      search.setPeriod({ from, to });
    }
    router.back();
  }

  const nearMe = place === null && !query.trim();

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Ionicons name="location-outline" size={18} color={GREEN} />
          <Text style={styles.sectionTitle}>{t("search.where")}</Text>
        </View>
        <View style={styles.inputBox}>
          <Ionicons name="search" size={18} color={MUTED} />
          <TextInput
            style={styles.input}
            placeholder={t("search.placePlaceholder")}
            value={query}
            onChangeText={(text) => {
              setQuery(text);
              setPlace(null);
            }}
            returnKeyType="search"
            onSubmitEditing={() => suggestions[0] && pickSuggestion(suggestions[0])}
            autoCorrect={false}
          />
          {suggesting ? <ActivityIndicator size="small" color={MUTED} /> : null}
          {query && !suggesting ? (
            <Pressable onPress={chooseNearMe} hitSlop={8} accessibilityRole="button" accessibilityLabel={t("search.clear")}>
              <Ionicons name="close-circle" size={18} color={MUTED} />
            </Pressable>
          ) : null}
        </View>

        {suggestions.length > 0 ? (
          <View style={styles.suggestions}>
            {suggestions.map((suggestion, index) => (
              <Pressable
                key={suggestion.id}
                style={[styles.suggestion, index > 0 && styles.suggestionDivider]}
                onPress={() => pickSuggestion(suggestion)}
              >
                <Ionicons name="location" size={18} color={GREEN} />
                <View style={styles.suggestionTexts}>
                  <Text style={styles.suggestionLabel} numberOfLines={1}>
                    {suggestion.label}
                  </Text>
                  {suggestion.sublabel ? (
                    <Text style={styles.suggestionSub} numberOfLines={1}>
                      {suggestion.sublabel}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            ))}
          </View>
        ) : null}

        <Pressable style={[styles.chip, nearMe && styles.chipActive]} onPress={chooseNearMe}>
          <Ionicons name="navigate" size={14} color={nearMe ? CREAM : GREEN} />
          <Text style={[styles.chipText, nearMe && styles.chipTextActive]}>{t("search.nearMe")}</Text>
        </Pressable>
      </View>

      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Ionicons name="time-outline" size={18} color={GREEN} />
          <Text style={styles.sectionTitle}>{t("search.when")}</Text>
        </View>
        <Pressable style={[styles.chip, isNow && styles.chipActive]} onPress={chooseNow}>
          <Ionicons name="flash" size={14} color={isNow ? CREAM : GREEN} />
          <Text style={[styles.chipText, isNow && styles.chipTextActive]}>{t("dates.nowOneHour")}</Text>
        </Pressable>
        <DateTimeField label={t("dates.from")} value={from} min={new Date()} onChange={changeFrom} />
        <DateTimeField label={t("dates.to")} value={to} min={new Date(from.getTime() + HOUR)} onChange={changeTo} />
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable style={styles.cta} onPress={submit}>
        <Ionicons name="search" size={18} color={CREAM} />
        <Text style={styles.ctaText}>{t("search.submit")}</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 16, gap: 16, paddingBottom: 40 },
  section: {
    backgroundColor: "#fff",
    borderRadius: 18,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: BORDER,
  },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  sectionTitle: { color: GREEN, fontWeight: "800", fontSize: 16 },
  inputBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#F8F5EF",
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: BORDER,
  },
  input: { flex: 1, paddingVertical: 12 },
  suggestions: { borderRadius: 12, borderWidth: 1, borderColor: BORDER, overflow: "hidden" },
  suggestion: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 11 },
  suggestionDivider: { borderTopWidth: 1, borderTopColor: BORDER },
  suggestionTexts: { flex: 1 },
  suggestionLabel: { color: "#1B1B1B", fontWeight: "700" },
  suggestionSub: { color: MUTED, fontSize: 12, marginTop: 1 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: GREEN,
  },
  chipActive: { backgroundColor: GREEN },
  chipText: { color: GREEN, fontWeight: "700" },
  chipTextActive: { color: CREAM },
  error: { color: "#A33B2B" },
  cta: {
    flexDirection: "row",
    gap: 8,
    backgroundColor: GREEN,
    borderRadius: 14,
    minHeight: 50,
    alignItems: "center",
    justifyContent: "center",
  },
  ctaText: { color: CREAM, fontWeight: "700", fontSize: 16 },
});
