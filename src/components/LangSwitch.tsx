import { LANGS } from "../../shared/i18n";
import { LANG, setLang } from "../lib/i18n";
import { cx } from "./ui";

/** Personal TH/EN switch (reloads the page in the new language). */
export function LangSwitch({ className }: { className?: string }) {
  return (
    <div className={cx("inline-flex overflow-hidden rounded-lg border border-line text-xs font-semibold", className)} role="group" aria-label="Language">
      {LANGS.map((l) => (
        <button
          key={l}
          onClick={() => setLang(l)}
          aria-pressed={LANG === l}
          className={cx("h-8 px-2.5", LANG === l ? "bg-fg text-bg" : "text-muted hover:text-fg")}
        >
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
