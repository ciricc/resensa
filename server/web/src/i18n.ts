import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { en } from "./locales/en";
import { ru } from "./locales/ru";

export type Locale = "en" | "ru";

export const UI_LANGUAGES: Locale[] = ["en", "ru"];

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (UI_LANGUAGES as string[]).includes(value);
}

/** Resolves a saved uiLanguage ("" = follow the browser) to a supported locale. */
export function resolveLocale(saved: string | undefined): Locale {
  if (isLocale(saved)) return saved;
  const browser = (typeof navigator !== "undefined" ? navigator.language : "en") || "en";
  return browser.toLowerCase().startsWith("ru") ? "ru" : "en";
}

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    ru: { translation: ru },
  },
  lng: resolveLocale(undefined),
  fallbackLng: "en",
  interpolation: { escapeValue: false },
  returnNull: false,
});

export function applyDocumentLang(locale: string) {
  if (typeof document !== "undefined") {
    document.documentElement.lang = locale;
  }
}

applyDocumentLang(i18n.language);

export default i18n;
