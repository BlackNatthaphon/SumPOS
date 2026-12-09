// Collects every Thai source string that needs an English translation:
// - src/: first argument of t("...") calls, plus any Thai text left unwrapped
// - worker/ and shared/: Thai string literals and template literals (as "{0}" patterns),
//   since server messages are translated when they leave the API
//   node scripts/i18n-collect.mjs            → print missing translations as JSON
import { globSync, readFileSync } from "node:fs";
import { parse } from "@babel/parser";

const THAI = /[฀-๿]/;
const isNode = (v) => v && typeof v === "object" && typeof v.type === "string";

function walk(node, parent, fn) {
  for (const key of Object.keys(node)) {
    if (key === "loc" || key === "extra" || key.endsWith("Comments")) continue;
    const v = node[key];
    if (Array.isArray(v)) v.forEach((c) => isNode(c) && walk(c, node, fn));
    else if (isNode(v)) walk(v, node, fn);
  }
  fn(node, parent);
}

const pattern = (tpl) => tpl.quasis.map((q, i) => q.value.cooked + (i < tpl.expressions.length ? `{${i}}` : "")).join("");

export function collect(root = ".") {
  const keys = new Set();
  const unwrapped = [];
  const files = (g) => globSync(g, { cwd: root }).map((f) => `${root}/${f}`);

  for (const file of files("src/**/*.{ts,tsx}")) {
    const code = readFileSync(file, "utf8");
    if (!THAI.test(code)) continue;
    const ast = parse(code, { sourceType: "module", plugins: ["typescript", "jsx"] });
    walk(ast.program, ast, (n, p) => {
      const isTArg = p?.type === "CallExpression" && p.callee?.type === "Identifier" && p.callee.name === "t" && p.arguments[0] === n;
      if (n.type === "StringLiteral" && THAI.test(n.value)) {
        if (isTArg) keys.add(n.value);
        else if (!(p?.type === "ObjectProperty" && p.key === n)) unwrapped.push(`${file}:${n.loc.start.line} ${n.value}`);
      } else if (n.type === "JSXText" && THAI.test(n.value)) {
        unwrapped.push(`${file}:${n.loc.start.line} ${n.value.trim()}`);
      } else if (n.type === "TemplateLiteral" && n.quasis.some((q) => THAI.test(q.value.cooked ?? ""))) {
        unwrapped.push(`${file}:${n.loc.start.line} ${pattern(n)}`);
      }
    });
  }

  for (const file of [...files("worker/**/*.ts"), ...files("shared/**/*.ts")]) {
    // demo-shops.ts is sample shop data (menus, names), not messages shown by the app
    if (file.endsWith("i18n-en.ts") || file.endsWith("demo-shops.ts")) continue;
    const code = readFileSync(file, "utf8");
    if (!THAI.test(code)) continue;
    const ast = parse(code, { sourceType: "module", plugins: ["typescript"] });
    walk(ast.program, ast, (n) => {
      if (n.type === "StringLiteral" && THAI.test(n.value)) keys.add(n.value);
      else if (n.type === "TemplateLiteral" && n.quasis.some((q) => THAI.test(q.value.cooked ?? ""))) keys.add(pattern(n));
    });
  }
  return { keys: [...keys].sort(), unwrapped };
}

if (import.meta.url === `file:///${process.argv[1].replaceAll("\\", "/")}` || process.argv[1]?.endsWith("i18n-collect.mjs")) {
  const { EN } = await import("../shared/i18n-en.ts").catch(() => ({ EN: {} }));
  const { keys, unwrapped } = collect(".");
  const missing = keys.filter((k) => !(k in EN));
  console.log(JSON.stringify({ total: keys.length, missing, unwrapped }, null, 1));
}
