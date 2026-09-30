// Marks a Thai source string for translation without translating it here (shared code runs on
// the server too). Callers pass the string through their own t()/translate() at display time.
// Being named `t(...)` keeps these strings visible to scripts/i18n-collect.mjs.
export const t = (key: string) => key;
