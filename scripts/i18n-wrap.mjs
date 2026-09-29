// Wraps Thai UI text in src/ with t(...) so it can be translated.
//   node scripts/i18n-wrap.mjs            → rewrite files
//   node scripts/i18n-wrap.mjs --check    → only list what would change (exit 1 if anything)
// Handles JSX text, string literals (JSX attributes become {t(...)}), and template literals
// (`จ่าย ${x} บาท` → t("จ่าย {0} บาท", x)). "th-TH" locale literals become LOCALE.
import { globSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative } from "node:path";
import { parse } from "@babel/parser";
import MagicString from "magic-string";

const THAI = /[฀-๿]/;
const check = process.argv.includes("--check");
const files = globSync("src/**/*.{ts,tsx}").filter((f) => !f.replaceAll("\\", "/").endsWith("src/lib/i18n.ts"));
let changedFiles = 0;

for (const file of files) {
  const code = readFileSync(file, "utf8");
  if (!THAI.test(code) && !code.includes('"th-TH"')) continue;
  const ast = parse(code, { sourceType: "module", plugins: ["typescript", "jsx"] });
  const s = new MagicString(code);
  let usesT = false;
  let usesLocale = false;
  const found = [];

  const isNode = (v) => v && typeof v === "object" && typeof v.type === "string";
  function walk(node, parent) {
    for (const key of Object.keys(node)) {
      if (key === "loc" || key === "start" || key === "end" || key === "extra" || key === "leadingComments" || key === "trailingComments") continue;
      const v = node[key];
      if (Array.isArray(v)) v.forEach((c) => isNode(c) && walk(c, node));
      else if (isNode(v)) walk(v, node);
    }
    visit(node, parent);
  }

  function visit(node, parent) {
    if (node.type === "StringLiteral") {
      if (node.value === "th-TH") {
        s.overwrite(node.start, node.end, "LOCALE");
        usesLocale = true;
        return;
      }
      if (!THAI.test(node.value)) return;
      if (["ImportDeclaration", "ExportNamedDeclaration", "ExportAllDeclaration", "TSLiteralType"].includes(parent.type)) return;
      if ((parent.type === "ObjectProperty" || parent.type === "ObjectMethod") && parent.key === node) return;
      if (parent.type === "CallExpression" && parent.callee.type === "Identifier" && parent.callee.name === "t") return;
      const call = `t(${JSON.stringify(node.value)})`;
      s.overwrite(node.start, node.end, parent.type === "JSXAttribute" ? `{${call}}` : call);
      usesT = true;
      found.push(node.value);
    } else if (node.type === "JSXText") {
      const raw = code.slice(node.start, node.end);
      if (!THAI.test(raw)) return;
      const lead = raw.match(/^\s*/)[0];
      const trail = raw.match(/\s*$/)[0];
      const inner = raw.slice(lead.length, raw.length - trail.length).replace(/\s*\n\s*/g, " ");
      // JSX drops whitespace that contains a newline; keep plain spaces as real spaces
      const keep = (ws) => (ws.includes("\n") ? ws : ws ? "{\" \"}" : "");
      s.overwrite(node.start, node.end, `${keep(lead)}{t(${JSON.stringify(inner)})}${keep(trail)}`);
      usesT = true;
      found.push(inner);
    } else if (node.type === "TemplateLiteral") {
      if (parent.type === "TaggedTemplateExpression") return;
      if (!node.quasis.some((q) => THAI.test(q.value.cooked ?? ""))) return;
      const pattern = node.quasis.map((q, i) => q.value.cooked + (i < node.expressions.length ? `{${i}}` : "")).join("");
      // edit only the literal parts, so replacements already made inside ${…} survive
      const ex = node.expressions;
      if (!ex.length) {
        s.overwrite(node.start, node.end, `t(${JSON.stringify(pattern)})`);
      } else {
        s.overwrite(node.start, ex[0].start, `t(${JSON.stringify(pattern)}, `);
        for (let i = 0; i < ex.length - 1; i++) s.overwrite(ex[i].end, ex[i + 1].start, ", ");
        s.overwrite(ex[ex.length - 1].end, node.end, ")");
      }
      usesT = true;
      found.push(pattern);
    }
  }

  walk(ast.program, ast);
  if (!s.hasChanged()) continue;
  changedFiles++;
  if (check) {
    console.log(`${file}: ${found.length} string(s)`);
    for (const f of found) console.log("   ", f);
    continue;
  }

  // add the import after the last existing import
  const names = [usesT && "t", usesLocale && "LOCALE"].filter(Boolean);
  let rel = relative(dirname(file), "src/lib/i18n").replaceAll("\\", "/");
  if (!rel.startsWith(".")) rel = "./" + rel;
  const already = ast.program.body.find((n) => n.type === "ImportDeclaration" && n.source.value === rel);
  if (!already) {
    const lastImport = [...ast.program.body].reverse().find((n) => n.type === "ImportDeclaration");
    const line = `import { ${names.join(", ")} } from "${rel}";\n`;
    if (lastImport) s.appendRight(lastImport.end, "\n" + line.trimEnd());
    else s.prepend(line);
  }
  writeFileSync(file, s.toString());
  console.log(`wrapped ${found.length} string(s) in ${file}`);
}

if (check && changedFiles) {
  console.log(`\n${changedFiles} file(s) have unwrapped Thai text`);
  process.exit(1);
}
