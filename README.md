# SumPOS — POS สำหรับลูกค้าทดสอบ (แยกจาก POS Cloud เดิม)

รันบน Cloudflare: Workers (Hono API) + D1 + R2 + KV + Durable Objects, หน้าเว็บ React + Vite + Tailwind

## เริ่มต้นใช้งาน (เครื่อง local)

```bash
pnpm install
pnpm db:migrate:local   # สร้างตารางใน D1 จำลอง
pnpm dev                # http://localhost:5173
```

- `http://localhost:5173` — หน้าแพลตฟอร์ม (สมัครเปิดร้านใหม่)
- `http://localhost:5173/s/{ชื่อร้าน}` — หน้าร้านแต่ละร้าน

สมัครร้านแล้วระบบจะพาเข้า `/s/{ชื่อร้าน}/admin` ทันที พร้อมข้อมูลตัวอย่าง (เมนู โต๊ะ ช่องทางขาย)

| หน้า | URL |
|---|---|
| หลังร้าน | `/s/{ชื่อร้าน}/admin` |
| หน้าขาย | `/s/{ชื่อร้าน}/pos` |
| จอครัว | `/s/{ชื่อร้าน}/kds` |

Production: `https://sum-pos.blacktech.digital/s/{ชื่อร้าน}`

## ผู้ดูแลแพลตฟอร์ม (Super-admin)

หน้า `/platform` — ดูร้านทั้งหมด, อนุมัติสลิป, ต่ออายุ/ระงับร้าน, เปลี่ยนแพ็กเกจ, เข้าดูร้านแทนเจ้าของ (2 ชั่วโมง, บันทึกใน audit log)

สร้างบัญชี (หรือรีเซ็ตรหัสผ่าน) — ระบบจะถามอีเมล ชื่อ รหัสผ่าน:

```bash
pnpm superadmin -- --local    # เครื่อง dev
pnpm superadmin -- --remote   # production
```

การต่ออายุ: เจ้าของร้านเข้า “แพ็กเกจ / ต่ออายุ” → เลือกแพ็กเกจ → สแกน QR จ่าย → แนบสลิป → Super-admin อนุมัติ → ระบบต่ออายุให้ทันที
ร้านที่หมดอายุยังเข้าดูข้อมูลและต่ออายุได้ แต่รับออเดอร์ไม่ได้; ร้านที่ถูกระงับเข้าใช้งานไม่ได้เลย

## คำสั่ง

| คำสั่ง | ใช้ทำ |
|---|---|
| `pnpm dev` | รัน dev server (หน้าเว็บ + API + D1/R2/KV/DO จำลอง) |
| `pnpm test` | unit tests |
| `pnpm typecheck` | ตรวจ type ทั้งโปรเจกต์ |
| `pnpm db:generate --name <ชื่อ>` | สร้าง migration ใหม่หลังแก้ `db/schema.ts` |
| `pnpm db:migrate:local` / `:remote` | ลง migration |
| `pnpm deploy` | build + deploy ขึ้น Cloudflare |

## โครงสร้าง

```
db/schema.ts        ตารางทั้งหมด (Drizzle) — ทุกตารางมี tenant_id
migrations/         SQL migrations (สร้างจาก drizzle-kit)
shared/             โค้ดที่ใช้ทั้ง API และหน้าเว็บ: คำนวณราคา/VAT, PromptPay QR, สิทธิ์, Zod schemas
worker/             API (Hono) + KitchenHub Durable Object (realtime)
  middleware.ts     หาร้านจาก subdomain, ตรวจ session, สิทธิ์, CSRF
  routes/           endpoints แยกตามหมวด
src/                หน้าเว็บ React
  pages/pos         หน้าขาย
  pages/kds         จอครัว
  pages/admin       หลังร้าน
test/               unit tests
```

หลักสำคัญ:
- **เงินเก็บเป็นสตางค์ (integer)**, อัตรา % เก็บเป็น basis points (7% = 700)
- **แยกข้อมูลร้าน** ด้วย `tenant_id`; API ของร้านอยู่ที่ `/api/t/{slug}` และ session cookie ถูกจำกัด Path ไว้ที่นั่น จึงเปิดหลายร้านในเบราว์เซอร์เดียวได้
- ราคาเมนู/ตัวเลือกถูก snapshot ลงในรายการออเดอร์ แก้เมนูทีหลังไม่กระทบบิลเก่า

## Deploy ขึ้น Cloudflare

D1 (`sum-pos-db`, APAC) และ KV สร้างไว้แล้วใน `wrangler.jsonc`; migration ลง D1 จริงแล้ว

```bash
pnpm exec wrangler r2 bucket create sum-pos-files --location apac   # ต้องเปิด R2 ใน Dashboard ก่อน
pnpm db:migrate:remote   # ทุกครั้งที่มี migration ใหม่
pnpm deploy
```

`sum-pos.blacktech.digital` ตั้งเป็น Custom Domain ใน `wrangler.jsonc` — Cloudflare สร้าง DNS + SSL ให้เองตอน deploy

## Roadmap

- [x] Phase 0 — โครงระบบ, multi-tenant, login/PIN, สิทธิ์ผู้ใช้, ธีม/โลโก้ต่อร้าน
- [x] Phase 1 — เมนู/ตัวเลือก, โต๊ะ, หน้าขาย, เงินสด/PromptPay/Delivery (GP), ใบเสร็จ 80mm, กะ, จอครัว realtime
- [x] Phase 2 — วัตถุดิบ, สูตร (BOM + ตามแบบ/ตัวเลือก), ตัดสต็อกอัตโนมัติ, รับของ (ต้นทุนเฉลี่ยถ่วงน้ำหนัก)/ปรับ/ของเสีย/ตรวจนับ, แจ้งเตือนใกล้หมด
- [x] Phase 3 — ค่าใช้จ่าย (หักลิ้นชักได้), งบกำไรขาดทุน (COGS จริง, GP, ของเสีย), รายงานรายวัน/ชั่วโมง/ช่องทาง/เมนู/พนักงาน, export CSV
- [x] Phase 4 — Super-admin, แพ็กเกจ + ลิมิต, ต่ออายุจากสลิป, ระงับร้าน, เข้าดูร้านแทนเจ้าของ
- [x] Phase 5a — ขายด่วน + ออฟไลน์ (PWA service worker, cache ข้อมูลในเครื่อง, คิวบิลใน IndexedDB, ซิงก์อัตโนมัติแบบส่งซ้ำได้)
- [x] 2 ภาษา (ไทย/อังกฤษ) — `node scripts/i18n-wrap.mjs` ครอบข้อความไทยใหม่, `node --experimental-strip-types scripts/i18n-collect.mjs` หาคำที่ยังไม่แปล (test จะ fail ถ้าขาด)
- [x] Phase 5b — หลายสาขา + โอนสต็อก, สมาชิก/สะสมแต้ม, QR สั่งอาหารที่โต๊ะ, แจ้งเตือน LINE (Messaging API) ทั้งร้านและ Super-admin
- [x] Phase 6 — โปรโมชัน (ลด %/บาท, ลดเฉพาะเมนู, ซื้อ X แถม Y, Happy hour, คูปอง), แยกบิล/รวมบิล, ใบกำกับภาษีเต็มรูป,
      พิมพ์ใบสั่งครัว/ใบเสร็จอัตโนมัติ, นำเข้าเมนู/วัตถุดิบจาก Excel, Onboarding checklist, PDPA (export/ลบร้าน/ลบสมาชิก),
      รายงานรวมทุกสาขา, Cron: สำรองข้อมูลทุกวัน + สรุปยอดทาง LINE + เตือนแพ็กเกจใกล้หมด, Dashboard MRR ของ Super-admin

## เข้าสู่ระบบด้วย Google

ใช้ได้ทั้งตอนสมัครเปิดร้าน (หน้าแรก) และตอน login ของแต่ละร้าน (จับคู่ด้วยอีเมลของพนักงานในร้าน) — ปุ่มจะแสดงเมื่อตั้งค่าแล้ว

1. Google Cloud Console → APIs & Services → OAuth consent screen: ตั้งเป็น External ใส่ชื่อแอปและอีเมล แล้ว Publish
2. Credentials → Create credentials → OAuth client ID → Web application
   - Authorized redirect URIs: `https://sum-pos.blacktech.digital/api/platform/google/callback` และ `http://localhost:5173/api/platform/google/callback`
3. ตั้ง secret:

```bash
pnpm exec wrangler secret put GOOGLE_CLIENT_ID
pnpm exec wrangler secret put GOOGLE_CLIENT_SECRET
```

เครื่อง dev: คัดลอก `.dev.vars.example` เป็น `.dev.vars` แล้วใส่ค่าเดียวกัน

## ฟีเจอร์ที่ใช้บริการภายนอก (เปิดเมื่อใส่ secret — ไม่ใส่ก็ใช้ระบบได้ปกติ ปุ่มจะถูกซ่อน)

| ฟีเจอร์ | Secret | ค่าใช้จ่าย |
|---|---|---|
| ตรวจสลิป PromptPay อัตโนมัติ | `SLIPOK_API_KEY`, `SLIPOK_BRANCH_ID` (จาก slipok.com) | คิดต่อสลิปตามแพ็กเกจ SlipOK |
| ถ่ายรูปเมนู → สร้างเมนูด้วย AI, คำแนะนำ AI ในสรุปยอดเช้า | `ANTHROPIC_API_KEY` (console.anthropic.com) | ประมาณ 1–2 บาทต่อรูป, สตางค์ต่อสรุป |

```bash
pnpm.cmd exec wrangler secret put SLIPOK_API_KEY
pnpm.cmd exec wrangler secret put SLIPOK_BRANCH_ID
pnpm.cmd exec wrangler secret put ANTHROPIC_API_KEY
```

## งานตามเวลา (Cron)

| เวลาไทย | งาน |
|---|---|
| 06:00 | สำรองฐานข้อมูลทั้งหมดไป R2 (`backups/YYYY-MM-DD.jsonl.gz`, เก็บ 30 วัน) + ส่งสรุปยอดเมื่อวานทาง LINE ให้ร้านที่เปิดไว้ |
| 09:00 | เตือนร้านที่แพ็กเกจจะหมดใน 7/3/1 วัน และวันที่หมด (LINE ของร้าน + LINE ของ Super-admin), ส่งคูปองดึงลูกค้าที่หายไป / คูปองวันเกิดทาง LINE |

กู้คืนข้อมูล: ดาวน์โหลดไฟล์จากหน้า `/platform/backups` แล้ว

```bash
node scripts/restore-backup.mjs 2026-09-29.jsonl.gz > restore.sql                    # ทั้งฐานข้อมูล
node scripts/restore-backup.mjs 2026-09-29.jsonl.gz --tenant <tenantId> > shop.sql    # เฉพาะร้านเดียว
pnpm exec wrangler d1 execute sum-pos-db --remote --file restore.sql
```

## พิมพ์ใบเสร็จ / ใบสั่งครัว

ตั้งค่าต่อเครื่องที่ปุ่ม 🖨 บนหน้าขาย (และช่อง “พิมพ์ใบสั่งอัตโนมัติ” บนจอครัว) — ใช้เครื่องพิมพ์ 80mm ที่ติดตั้งในเครื่องนั้น
เปิด Chrome ด้วย `--kiosk-printing` เพื่อพิมพ์ทันทีโดยไม่ต้องกดยืนยัน
