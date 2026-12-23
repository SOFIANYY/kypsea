import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import de from "../../../locales/de.json";
import en from "../../../locales/en.json";
import es from "../../../locales/es.json";
import fr from "../../../locales/fr.json";
import nl from "../../../locales/nl.json";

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

function detectLocale(): { language: Language; deviceTag: string } {
  const tag = navigator.language || FALLBACK_LANGUAGE;
  const code = tag.slice(0, 2).toLowerCase();
  const language = isLanguage(code) ? code : FALLBACK_LANGUAGE;
  return { language, deviceTag: tag };
}

const detected = detectLocale();

export let formatLocale = detected.deviceTag;

function formatLocaleFor(language: Language) {
  return detected.deviceTag.startsWith(language) ? detected.deviceTag : FORMAT_LOCALES[language];
}

export function setAppLanguage(language: Language) {
  formatLocale = formatLocaleFor(language);
  void i18n.changeLanguage(language);
  localStorage.setItem(LANGUAGE_KEY, language);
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

const stored = localStorage.getItem(LANGUAGE_KEY);
if (isLanguage(stored) && stored !== i18n.language) {
  formatLocale = formatLocaleFor(stored);
  void i18n.changeLanguage(stored);
}

export default i18n;
