import { useSyncExternalStore } from "react";
import { en, type MessageKey } from "./locales/en";
import { ru } from "./locales/ru";

export type Locale = "en" | "ru";
export type LanguagePref = "system" | Locale;

const catalogs: Record<Locale, Record<MessageKey, string>> = { en, ru };
const locales: Locale[] = ["en", "ru"];
const STORAGE_KEY = "resensa_ui_language";
const ERROR_PREFIX = "@i18n:";

function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (locales as string[]).includes(value);
}

function isPref(value: unknown): value is LanguagePref {
  return value === "system" || isLocale(value);
}

function detectLocale(pref: LanguagePref): Locale {
  const raw =
    pref === "system"
      ? (typeof chrome !== "undefined" && chrome.i18n?.getUILanguage?.()) ||
        navigator.language ||
        "en"
      : pref;
  return raw.toLowerCase().startsWith("ru") ? "ru" : "en";
}

let pref: LanguagePref = "system";
let locale: Locale = "en";
let snapshot: { pref: LanguagePref; locale: Locale } = { pref, locale };
const listeners = new Set<() => void>();
let initialized = false;

function refresh() {
  const nextLocale = detectLocale(pref);
  if (pref === snapshot.pref && nextLocale === snapshot.locale) return;
  locale = nextLocale;
  snapshot = { pref, locale };
  listeners.forEach((l) => l());
}

export function initI18n() {
  if (initialized) return;
  initialized = true;
  try {
    chrome.storage.local.get(STORAGE_KEY).then((res) => {
      const value = res[STORAGE_KEY];
      if (isPref(value)) pref = value;
      refresh();
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes[STORAGE_KEY]) return;
      const next = changes[STORAGE_KEY].newValue;
      pref = isPref(next) ? next : "system";
      refresh();
    });
  } catch {
    refresh();
  }
}

export async function setLanguagePref(value: LanguagePref) {
  pref = isPref(value) ? value : "system";
  refresh();
  try {
    await chrome.storage.local.set({ [STORAGE_KEY]: pref });
  } catch {
    /* storage unavailable */
  }
}

export function getLocale(): Locale {
  return locale;
}

export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  const catalog = catalogs[locale] ?? catalogs.en;
  let message = catalog[key] ?? en[key] ?? key;
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      message = message.split(`{{${name}}}`).join(String(value));
    }
  }
  return message;
}

export function tPlural(base: string, count: number, vars?: Record<string, string | number>): string {
  const category = new Intl.PluralRules(locale).select(count);
  const key = `${base}_${category}` as MessageKey;
  return t(key in en ? key : (`${base}_other` as MessageKey), { count, ...vars });
}

/** Localizes sentinel errors passed from the service worker. */
export function localizeError(message: string): string {
  if (message.startsWith(ERROR_PREFIX)) {
    return t(message.slice(ERROR_PREFIX.length) as MessageKey);
  }
  return message;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot() {
  return snapshot;
}

export function useI18n() {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return {
    locale: snap.locale,
    languagePref: snap.pref,
    t,
    tPlural,
    setLanguagePref,
  };
}
