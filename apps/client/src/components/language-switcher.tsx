import { GlobeIcon } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import { LANGUAGES, setLanguage, type Language } from "@/i18n";
import { cx } from "@/utils/cx";

/** The interface language, one tap away: each language written in itself (English · Français · العربية). */
export function LanguageSwitcher({ className }: { className?: string }) {
  const { i18n, t } = useTranslation();
  return (
    <div role="group" aria-label={t("language.label")} className={cx("inline-flex items-center gap-1", className)}>
      <GlobeIcon aria-hidden className="size-4 text-muted-foreground" />
      {(Object.keys(LANGUAGES) as Language[]).map((lang) => (
        <button
          key={lang}
          type="button"
          lang={lang}
          aria-pressed={i18n.language === lang}
          onClick={() => void setLanguage(lang)}
          className={cx(
            "rounded-full px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
            i18n.language === lang ? "bg-primary/10 text-foreground" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {LANGUAGES[lang].label}
        </button>
      ))}
    </div>
  );
}
