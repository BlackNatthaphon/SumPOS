// Thai is the source language: every UI/server string is written in Thai and used as its
// own key. EN maps a Thai key to English. Placeholders are positional: {0}, {1}, …
import { EN } from "./i18n-en";

export type Lang = "th" | "en";
export const LANGS: Lang[] = ["th", "en"];

const fill = (s: string, args: unknown[]) => s.replace(/\{(\d+)\}/g, (m, i) => (Number(i) < args.length ? String(args[Number(i)]) : m));

/** Translates a Thai key (falls back to Thai when a translation is missing). */
export function translate(lang: Lang, key: string, args: unknown[] = []) {
  return fill(lang === "en" ? (EN[key] ?? key) : key, args);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// keys with placeholders become regexes so already-filled messages (e.g. from the server)
// can be translated back: "แพ็กเกจ Pro หมดอายุ" matches "แพ็กเกจ {0} หมดอายุ"
let patterns: { re: RegExp; en: string }[] | null = null;
function compiled() {
  patterns ??= Object.entries(EN)
    .filter(([k]) => /\{\d+\}/.test(k))
    .map(([k, en]) => ({ re: new RegExp("^" + escapeRe(k).replace(/\\\{\d+\\\}/g, "(.+?)") + "$", "s"), en }))
    .sort((a, b) => b.re.source.length - a.re.source.length);
  return patterns;
}
let phrases: [string, string][] | null = null;

/**
 * Translates a finished message (no args), e.g. an API error. Tries an exact key, then
 * placeholder patterns, then replaces any known Thai phrases inside it.
 */
export function translateMessage(lang: Lang, message: string): string {
  if (lang !== "en") return message;
  if (EN[message]) return EN[message];
  for (const p of compiled()) {
    const m = p.re.exec(message);
    if (m) return fill(p.en, m.slice(1).map((x): string => translateMessage(lang, x)));
  }
  phrases ??= Object.entries(EN)
    .filter(([k]) => !/\{\d+\}/.test(k) && /[฀-๿]/.test(k))
    .sort((a, b) => b[0].length - a[0].length);
  let out = message;
  for (const [th, en] of phrases) if (out.includes(th)) out = out.split(th).join(en);
  return out;
}

export const localeOf = (lang: Lang) => (lang === "en" ? "en-GB" : "th-TH");
