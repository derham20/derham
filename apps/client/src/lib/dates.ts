/**
 * date-fns in the interface language: dates and "3 days ago" read in English, French or Arabic. Import date
 * functions from here rather than from date-fns.
 */
import {
  format as fnsFormat,
  formatDistance as fnsFormatDistance,
  formatDistanceToNow as fnsFormatDistanceToNow,
  formatDistanceToNowStrict as fnsFormatDistanceToNowStrict,
  type Locale,
} from "date-fns";
import { arDZ, enGB, fr } from "date-fns/locale";
import { currentLanguage } from "@/i18n";

export * from "date-fns";

const LOCALES: Record<string, Locale> = { en: enGB, fr, ar: arDZ };

export const dateLocale = (): Locale => LOCALES[currentLanguage()] ?? enGB;

export const format: typeof fnsFormat = (date, pattern, options) =>
  fnsFormat(date, pattern, { locale: dateLocale(), ...options });

export const formatDistance: typeof fnsFormatDistance = (date, base, options) =>
  fnsFormatDistance(date, base, { locale: dateLocale(), ...options });

export const formatDistanceToNow: typeof fnsFormatDistanceToNow = (date, options) =>
  fnsFormatDistanceToNow(date, { locale: dateLocale(), ...options });

export const formatDistanceToNowStrict: typeof fnsFormatDistanceToNowStrict = (date, options) =>
  fnsFormatDistanceToNowStrict(date, { locale: dateLocale(), ...options });
