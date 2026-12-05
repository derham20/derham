import { useSyncExternalStore } from "react";

/** Light, Dark, or System (follows the device). Kept on this device; index.html applies it before the first paint. */
export type ThemeChoice = "light" | "dark" | "system";

const STORAGE_KEY = "derham.theme";
const media = () => window.matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set<() => void>();

export function themeChoice(): ThemeChoice {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "light" || saved === "dark" || saved === "system") return saved;
  } catch {
    // storage blocked
  }
  return "system";
}

/** The theme actually shown. */
export function resolvedTheme(choice: ThemeChoice = themeChoice()): "light" | "dark" {
  return choice === "system" ? (media().matches ? "dark" : "light") : choice;
}

function apply() {
  const dark = resolvedTheme() === "dark";
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
  listeners.forEach((l) => l());
}

export function setThemeChoice(choice: ThemeChoice) {
  try {
    localStorage.setItem(STORAGE_KEY, choice);
  } catch {
    // storage blocked: the choice lasts until the page is closed
  }
  apply();
}

// "System" follows the device when it switches (sunset, the OS setting).
if (typeof window !== "undefined") {
  media().addEventListener("change", () => themeChoice() === "system" && apply());
  apply();
}

/** The chosen and the shown theme, re-rendering when either changes. */
export function useTheme(): { choice: ThemeChoice; resolved: "light" | "dark" } {
  const choice = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    themeChoice,
    () => "system" as ThemeChoice
  );
  const resolved = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => resolvedTheme(),
    () => "light" as const
  );
  return { choice, resolved };
}
