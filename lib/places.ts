import { useEffect, useRef, useState } from "react";
import * as Location from "expo-location";
import { useTranslation } from "react-i18next";
import { api, type PlaceSuggestion } from "./api";
import { errorMessage } from "./errors";

const SUGGEST_DELAY_MS = 300;

/** Debounced place suggestions, biased toward the last known position. */
export function usePlaceSuggestions(query: string, paused = false) {
  const { t, i18n } = useTranslation();
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [suggesting, setSuggesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [near, setNear] = useState<{ latitude: number; longitude: number } | null>(null);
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
    if (paused || text.length < 2) {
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
  }, [query, paused, near, i18n.language, t]);

  return { suggestions, suggesting, error, clear: () => setSuggestions([]) };
}
