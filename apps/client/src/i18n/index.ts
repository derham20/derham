import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./locales/en.json";
import fr from "./locales/fr.json";
import ar from "./locales/ar.json";

/** The interface languages. Arabic reads right to left: the whole layout mirrors. */
export const LANGUAGES = {
  en: { label: "English", dir: "ltr" },
  fr: { label: "Français", dir: "ltr" },
  ar: { label: "العربية", dir: "rtl" },
} as const;
export type Language = keyof typeof LANGUAGES;

// English is the source of the keys: French and Arabic must have every one of them (checked by tsc).
const frChecked: typeof en = fr;
const arChecked: typeof en = ar;

const STORAGE_KEY = "derham.language";

const isLanguage = (value: unknown): value is Language => typeof value === "string" && value in LANGUAGES;

/** The language saved on this device, else the browser's when we have it, else English. */
function initialLanguage(): Language {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isLanguage(saved)) return saved;
  } catch {
    // storage blocked: fall through
  }
  const browser = typeof navigator !== "undefined" ? navigator.language.slice(0, 2) : "en";
  return isLanguage(browser) ? browser : "en";
}

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, fr: { translation: frChecked }, ar: { translation: arChecked } },
  lng: initialLanguage(),
  fallbackLng: "en",
  interpolation: { escapeValue: false }, // React escapes already
  returnNull: false,
});

/** The page follows the language: `lang` for fonts and screen readers, `dir` for the mirrored layout. */
function apply(language: string) {
  const lang = isLanguage(language) ? language : "en";
  document.documentElement.lang = lang;
  document.documentElement.dir = LANGUAGES[lang].dir;
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // storage blocked: the choice lasts until the page is closed
  }
}
apply(i18n.language);
i18n.on("languageChanged", apply);

export const currentLanguage = (): Language => (isLanguage(i18n.language) ? i18n.language : "en");
export const setLanguage = (language: Language) => i18n.changeLanguage(language);

/** Translate outside components too (toasts, constants read at render). The app re-renders on a language change. */
export const t = i18n.t.bind(i18n);

export default i18n;
