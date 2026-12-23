import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getLocales } from "expo-localization";
import de from "../locales/de.json";
import en from "../locales/en.json";
import es from "../locales/es.json";
import fr from "../locales/fr.json";
import nl from "../locales/nl.json";

export const SUPPORTED_LANGUAGES = ["fr", "nl", "en", "de", "es"] as const;
export type Language = (typeof SUPPORTED_LANGUAGES)[number];
export const LANGUAGE_LABELS: Record<Language, string> = {
  fr: "Français",
  nl: "Nederlands",
  en: "English",
  de: "Deutsch",
  es: "Español",
};
const FORMAT_LOCALES: Record<Language, string> = {
  fr: "fr-FR",
  nl: "nl-BE",
  en: "en-GB",
  de: "de-DE",
  es: "es-ES",
};
const FALLBACK_LANGUAGE: Language = "en";
const LANGUAGE_KEY = "kypsea.language";

function isLanguage(value: string | null | undefined): value is Language {
  return SUPPORTED_LANGUAGES.includes(value as Language);
}

function detectLocale() {
  const device = getLocales()[0];
  const code = device?.languageCode;
  const language = isLanguage(code) ? code : FALLBACK_LANGUAGE;
  return { language, deviceTag: device?.languageTag ?? language };
}

const detected = detectLocale();

export let formatLocale = detected.deviceTag;
export const deviceRegion = getLocales()[0]?.regionCode ?? null;

function formatLocaleFor(language: Language) {
  return detected.deviceTag.startsWith(language) ? detected.deviceTag : FORMAT_LOCALES[language];
}

export async function setAppLanguage(language: Language) {
  formatLocale = formatLocaleFor(language);
  await i18n.changeLanguage(language);
  await AsyncStorage.setItem(LANGUAGE_KEY, language);
}

i18n.use(initReactI18next).init({
  resources: {
    de: { translation: de },
    en: { translation: en },
    es: { translation: es },
    fr: { translation: fr },
    nl: { translation: nl },
  },
  lng: detected.language,
  fallbackLng: FALLBACK_LANGUAGE,
  interpolation: { escapeValue: false },
  returnNull: false,
});

AsyncStorage.getItem(LANGUAGE_KEY)
  .then((stored) => {
    if (isLanguage(stored) && stored !== i18n.language) {
      formatLocale = formatLocaleFor(stored);
      return i18n.changeLanguage(stored);
    }
  })
  .catch(() => {});

export default i18n;
