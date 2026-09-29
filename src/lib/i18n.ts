// UI language. Decided once at startup (before any module builds its labels), so switching
// language reloads the page — simple, and every label is guaranteed consistent.
import { localeOf, translate, type Lang } from "../../shared/i18n";
import { TENANT_SLUG } from "./tenant";

const USER_KEY = "pos-lang";
const shopKey = `pos-shop-lang-${TENANT_SLUG ?? ""}`;

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // storage unavailable: the choice just won't persist
  }
}

const isLang = (v: string | null): v is Lang => v === "th" || v === "en";
const browserLang: Lang = navigator.language?.toLowerCase().startsWith("th") ? "th" : "en";
const userChoice = read(USER_KEY);
const shopDefault = TENANT_SLUG ? read(shopKey) : null;

/** Personal choice > the shop's default language > browser language. */
export const LANG: Lang = isLang(userChoice) ? userChoice : isLang(shopDefault) ? shopDefault : TENANT_SLUG ? "th" : browserLang;
export const LOCALE = localeOf(LANG);
document.documentElement.lang = LANG;

export const t = (key: string, ...args: unknown[]) => translate(LANG, key, args);

/** A menu name in the screen's language: the English name when set and the screen is English. */
export const ln = (o: { name: string; nameEn?: string | null }) => (LANG === "en" && o.nameEn ? o.nameEn : o.name);

/** The variant name of an order line in the screen's language. */
export const lnVariant = (o: { variantName: string | null; variantNameEn?: string | null }) => (LANG === "en" && o.variantNameEn ? o.variantNameEn : o.variantName);

/** Personal language switch. */
export function setLang(lang: Lang) {
  write(USER_KEY, lang);
  if (lang !== LANG) location.reload();
}

/** Called when the shop's settings load; follows the shop default unless the user chose one. */
export function syncShopLang(lang: Lang) {
  write(shopKey, lang);
  if (!isLang(userChoice) && lang !== LANG) location.reload();
}
