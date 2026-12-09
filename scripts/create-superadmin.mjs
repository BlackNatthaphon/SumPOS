// Creates (or resets the password of) a platform super admin.
//   pnpm superadmin -- --local    → local dev database
//   pnpm superadmin -- --remote   → production D1
// Asks for email/name/password interactively so the password never lands in shell history.
import { execFileSync } from "node:child_process";
import { randomUUID, webcrypto } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const target = process.argv.includes("--remote") ? "--remote" : process.argv.includes("--local") ? "--local" : null;
if (!target) {
  console.error("ระบุ --local หรือ --remote");
  process.exit(1);
}

// Same format as worker/lib/crypto.ts hashPassword()
async function hashPassword(password) {
  const iterations = 100_000;
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const key = await webcrypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await webcrypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  const b64 = (b) => Buffer.from(b).toString("base64");
  return `pbkdf2$${iterations}$${b64(salt)}$${b64(bits)}`;
}

let email, name, password;
if (process.stdin.isTTY) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  email = await rl.question("อีเมล: ");
  name = await rl.question("ชื่อ: ");
  // hide password input
  process.stdout.write("รหัสผ่าน (อย่างน้อย 8 ตัว): ");
  rl.output.write = () => true;
  password = await rl.question("");
  rl.close();
  process.stdout.write("\n");
} else {
  // piped input: email, name, password on separate lines
  const lines = [];
  for await (const line of createInterface({ input: process.stdin })) lines.push(line);
  [email = "", name = "", password = ""] = lines;
}
email = email.trim().toLowerCase();
name = name.trim() || "Super Admin";

if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("อีเมลไม่ถูกต้อง");
if (password.length < 8) throw new Error("รหัสผ่านต้องยาวอย่างน้อย 8 ตัว");

const q = (s) => `'${s.replaceAll("'", "''")}'`;
const hash = await hashPassword(password);
const sql = [
  // re-running with the same email resets the password (and signs that admin out)
  `DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE tenant_id IS NULL AND email = ${q(email)});`,
  `DELETE FROM users WHERE tenant_id IS NULL AND email = ${q(email)};`,
  `INSERT INTO users (id, tenant_id, email, name, password_hash, role, active, created_at) VALUES (${q(randomUUID())}, NULL, ${q(email)}, ${q(name)}, ${q(hash)}, 'superadmin', 1, ${Date.now()});`,
].join(" ");

// via a temp file: passing the SQL as an argument would be mangled by the Windows shell
const file = join(tmpdir(), `superadmin-${randomUUID()}.sql`);
writeFileSync(file, sql);
try {
  // Windows needs a shell to run pnpm.cmd; the only free-form argument is the quoted temp path
  const win = process.platform === "win32";
  execFileSync("pnpm", ["exec", "wrangler", "d1", "execute", "sum-pos-db", target, "--file", win ? `"${file}"` : file], { stdio: "inherit", shell: win });
} finally {
  rmSync(file, { force: true });
}
console.log(`\n✅ สร้าง/รีเซ็ต Super-admin ${email} (${target.slice(2)}) แล้ว — เข้าระบบที่ /platform/login`);
