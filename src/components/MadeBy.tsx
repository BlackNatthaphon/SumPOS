import { t } from "../lib/i18n";

export const MAKER_URL = "https://blacktech.digital";

/** Developer credit linking back to the main Blacktech site. */
export function MadeBy({ className = "" }: { className?: string }) {
  return (
    <p className={`text-xs text-muted ${className}`}>
      {t("พัฒนาโดย")}{" "}
      <a href={MAKER_URL} target="_blank" rel="noopener" className="font-medium underline">
        Blacktech
      </a>
    </p>
  );
}
