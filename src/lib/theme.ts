export type ThemeMode = "light" | "dark" | "system";

/** Black or white text, whichever reads better on the given background. */
export function readableOn(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.4 ? "#111111" : "#ffffff";
}

let mediaListener: (() => void) | null = null;

export function applyTheme(opts: { primaryColor?: string; themeMode?: ThemeMode; title?: string; iconUrl?: string | null }) {
  const root = document.documentElement;
  if (opts.primaryColor) {
    root.style.setProperty("--brand", opts.primaryColor);
    root.style.setProperty("--brand-fg", readableOn(opts.primaryColor));
  }
  if (opts.themeMode) {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const set = () => root.classList.toggle("dark", opts.themeMode === "dark" || (opts.themeMode === "system" && mq.matches));
    if (mediaListener) mq.removeEventListener("change", mediaListener);
    mediaListener = opts.themeMode === "system" ? set : null;
    if (mediaListener) mq.addEventListener("change", mediaListener);
    set();
  }
  if (opts.title) document.title = opts.title;
  if (opts.iconUrl !== undefined) {
    let link = document.querySelector<HTMLLinkElement>("link[rel=icon]");
    if (!link) {
      link = document.createElement("link");
      link.rel = "icon";
      document.head.appendChild(link);
    }
    if (opts.iconUrl) link.href = opts.iconUrl;
  }
}
