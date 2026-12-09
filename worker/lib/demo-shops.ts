// Ready-made demo shops (a noodle shop and a made-to-order kitchen) with a menu, tables,
// staff for every role, members and a month of sales, so a customer can try every screen
// with real-looking numbers. Built as plain SQL so a whole month fits in a few statements.
import { bkkDateKey, bkkStartOfDay } from "../../shared/time";

export const DEMO_KINDS = ["noodle", "tamsang"] as const;
export type DemoKind = (typeof DEMO_KINDS)[number];

type Station = "kitchen" | "bar";
type Opt = [name: string, delta: number];
type Item = {
  name: string;
  price: number; // baht
  weight: number; // how often it sells
  variants?: Opt[];
  groups?: string[];
  desc?: string;
  recommended?: boolean;
  service?: boolean;
};
type Category = { name: string; station: Station; items: Item[] };
type Group = { name: string; min: number; max: number; options: Opt[] };

type Spec = {
  slug: string;
  name: string;
  color: string;
  address: string;
  about: string;
  hours: string;
  openHour: number;
  closeHour: number;
  ordersPerDay: [number, number];
  stampReward: string | null;
  staff: { role: "manager" | "cashier" | "waiter" | "kitchen"; name: string; pin: string }[];
  zones: { name: string; tables: string[] }[];
  groups: Group[];
  menu: Category[];
  promos: { name: string; type: "bill_percent" | "bill_amount" | "item_percent" | "buy_x_get_y"; value: number; code?: string; minSubtotal?: number; days?: number[]; start?: string; end?: string }[];
  expenses: [category: string, min: number, max: number, everyDays: number, fromDrawer: boolean][];
};

const SIZE: Opt[] = [
  ["ธรรมดา", 0],
  ["พิเศษ", 10],
];

// Drawn pictures for the demo menus, shipped in public/demo-menu and served as static files.
export const DEMO_MENU_IMAGES: Record<string, string> = {
  "ก๋วยเตี๋ยวหมูน้ำตก": "noodle-pork",
  "ก๋วยเตี๋ยวเนื้อน้ำตก": "noodle-beef",
  "ก๋วยเตี๋ยวต้มยำหมู": "noodle-tomyum",
  "เย็นตาโฟ": "yentafo",
  "ก๋วยเตี๋ยวไก่ตุ๋น": "noodle-chicken",
  "เกาเหลาหมูน้ำตก": "kaolao",
  "หมูกรอบ": "crispy-pork",
  "ลูกชิ้นลวกจิ้ม": "meatball",
  "แคบหมู": "pork-rind",
  "เกี๊ยวทอด": "fried-wonton",
  "น้ำเปล่า": "water",
  "น้ำลำไย": "longan",
  "ชาเย็น": "thai-tea",
  "โค้ก": "coke",
  "น้ำแข็งเปล่า": "ice",
  "บัวลอยไข่หวาน": "bualoy",
  "ลอดช่องน้ำกะทิ": "lodchong",
  "ค่ากล่อง/ถุงกลับบ้าน": "takeaway",
  "ค่ากล่องกลับบ้าน": "takeaway",
  "ค่าส่งในซอย": "delivery",
  "ข้าวกะเพรา": "kaprao",
  "ข้าวผัด": "fried-rice",
  "ข้าวผัดพริกแกง": "prik-gaeng",
  "ข้าวกระเทียมพริกไทย": "garlic-pepper",
  "ข้าวไข่เจียวหมูสับ": "omelet-rice",
  "ผัดซีอิ๊ว": "pad-see-ew",
  "ราดหน้า": "rad-na",
  "สุกี้แห้ง/น้ำ": "suki",
  "ต้มยำกุ้งน้ำข้น": "tomyum-goong",
  "ต้มจืดเต้าหู้หมูสับ": "clear-soup",
  "ผัดผักบุ้งไฟแดง": "morning-glory",
  "ไข่เจียวหมูสับ (จาน)": "omelet",
  "ยำวุ้นเส้น": "yum-woonsen",
  "ข้าวสวย": "steamed-rice",
  "ชามะนาว": "lime-tea",
};
const demoImageKey = (name: string) => (DEMO_MENU_IMAGES[name] ? `/demo-menu/${DEMO_MENU_IMAGES[name]}.svg` : null);

export const DEMO_SPECS: Record<DemoKind, Spec> = {
  noodle: {
    slug: "demo-noodle",
    name: "ก๋วยเตี๋ยวเรือป้าแดง (ร้านตัวอย่าง)",
    color: "#b45309",
    address: "12 ถ.ประชาราษฎร์ ต.ในเมือง อ.เมือง จ.นนทบุรี",
    about: "ก๋วยเตี๋ยวเรือน้ำตกสูตรอยุธยา น้ำซุปเคี่ยวทุกเช้า",
    hours: "ทุกวัน 08:00–16:00",
    openHour: 8,
    closeHour: 16,
    ordersPerDay: [26, 40],
    stampReward: "ก๋วยเตี๋ยวฟรี 1 ชาม",
    staff: [
      { role: "manager", name: "แดง (ผู้จัดการ)", pin: "1111" },
      { role: "cashier", name: "น้องฝน (แคชเชียร์)", pin: "2222" },
      { role: "waiter", name: "น้องบิว (เสิร์ฟ)", pin: "3333" },
      { role: "waiter", name: "น้องต้น (เสิร์ฟ)", pin: "4444" },
      { role: "kitchen", name: "ลุงชัย (ครัว)", pin: "5555" },
    ],
    zones: [
      { name: "ในร้าน", tables: ["1", "2", "3", "4", "5", "6", "7", "8"] },
      { name: "ริมคลอง", tables: ["A1", "A2", "A3", "A4"] },
    ],
    groups: [
      { name: "เส้น", min: 1, max: 1, options: [["เส้นเล็ก", 0], ["เส้นใหญ่", 0], ["เส้นหมี่", 0], ["บะหมี่", 0], ["วุ้นเส้น", 0], ["มาม่า", 0]] },
      { name: "เพิ่ม", min: 0, max: 3, options: [["เพิ่มเส้น", 10], ["เพิ่มลูกชิ้น", 10], ["เพิ่มเนื้อ", 15], ["ไม่ใส่ผัก", 0], ["ไม่ใส่ถั่วงอก", 0]] },
      { name: "ความหวาน", min: 0, max: 1, options: [["หวานน้อย", 0], ["หวานปกติ", 0], ["หวานมาก", 0]] },
    ],
    menu: [
      {
        name: "ก๋วยเตี๋ยว",
        station: "kitchen",
        items: [
          { name: "ก๋วยเตี๋ยวหมูน้ำตก", price: 50, weight: 30, variants: SIZE, groups: ["เส้น", "เพิ่ม"], recommended: true, desc: "น้ำซุปเข้มข้น หมูนุ่ม ลูกชิ้นหมู" },
          { name: "ก๋วยเตี๋ยวเนื้อน้ำตก", price: 60, weight: 18, variants: SIZE, groups: ["เส้น", "เพิ่ม"], recommended: true, desc: "เนื้อสด เนื้อเปื่อย ลูกชิ้นเนื้อ" },
          { name: "ก๋วยเตี๋ยวต้มยำหมู", price: 55, weight: 14, variants: SIZE, groups: ["เส้น", "เพิ่ม"] },
          { name: "เย็นตาโฟ", price: 50, weight: 10, variants: SIZE, groups: ["เส้น", "เพิ่ม"] },
          { name: "ก๋วยเตี๋ยวไก่ตุ๋น", price: 55, weight: 8, variants: SIZE, groups: ["เส้น", "เพิ่ม"] },
          { name: "เกาเหลาหมูน้ำตก", price: 60, weight: 6, variants: SIZE, groups: ["เพิ่ม"] },
        ],
      },
      {
        name: "ของทานเล่น",
        station: "kitchen",
        items: [
          { name: "หมูกรอบ", price: 40, weight: 6 },
          { name: "ลูกชิ้นลวกจิ้ม", price: 40, weight: 5 },
          { name: "แคบหมู", price: 20, weight: 7 },
          { name: "เกี๊ยวทอด", price: 35, weight: 4 },
        ],
      },
      {
        name: "เครื่องดื่ม",
        station: "bar",
        items: [
          { name: "น้ำเปล่า", price: 10, weight: 14 },
          { name: "น้ำลำไย", price: 25, weight: 10, recommended: true },
          { name: "ชาเย็น", price: 30, weight: 9, groups: ["ความหวาน"] },
          { name: "โค้ก", price: 20, weight: 8 },
          { name: "น้ำแข็งเปล่า", price: 5, weight: 5 },
        ],
      },
      {
        name: "ของหวาน",
        station: "kitchen",
        items: [
          { name: "บัวลอยไข่หวาน", price: 35, weight: 4 },
          { name: "ลอดช่องน้ำกะทิ", price: 30, weight: 3 },
        ],
      },
      {
        name: "ค่าบริการ",
        station: "kitchen",
        items: [{ name: "ค่ากล่อง/ถุงกลับบ้าน", price: 5, weight: 0, service: true }],
      },
    ],
    promos: [
      { name: "ส่วนลด 10% ลูกค้าใหม่", type: "bill_percent", value: 1000, code: "WELCOME10" },
      { name: "ครบ 300 ลด 20 บาท", type: "bill_amount", value: 2000, minSubtotal: 30000 },
    ],
    expenses: [
      ["ซื้อของสด / ของใช้", 1100, 1700, 1, true],
      ["ค่าแก๊ส", 450, 450, 4, true],
      ["บรรจุภัณฑ์", 300, 600, 3, true],
      ["เงินเดือน / ค่าแรง", 1500, 1500, 7, false],
      ["ค่าไฟ", 2400, 2400, 30, false],
    ],
  },
  tamsang: {
    slug: "demo-tamsang",
    name: "ครัวคุณแม่ อาหารตามสั่ง (ร้านตัวอย่าง)",
    color: "#b91c1c",
    address: "88/5 ซ.ลาดพร้าว 101 แขวงคลองจั่น เขตบางกะปิ กรุงเทพฯ",
    about: "อาหารตามสั่ง กับข้าว ทำสดทุกจาน",
    hours: "จันทร์–เสาร์ 10:00–21:00",
    openHour: 10,
    closeHour: 21,
    ordersPerDay: [20, 32],
    stampReward: null,
    staff: [
      { role: "manager", name: "พี่หน่อย (ผู้จัดการ)", pin: "1111" },
      { role: "cashier", name: "น้องแพร (แคชเชียร์)", pin: "2222" },
      { role: "waiter", name: "น้องเจ (เสิร์ฟ)", pin: "3333" },
      { role: "kitchen", name: "พี่ตุ่ม (พ่อครัว)", pin: "5555" },
      { role: "kitchen", name: "ป้าศรี (ผู้ช่วยครัว)", pin: "6666" },
    ],
    zones: [
      { name: "โซนหน้า", tables: ["1", "2", "3", "4", "5", "6"] },
      { name: "โซนใน", tables: ["7", "8", "9", "10"] },
    ],
    groups: [
      { name: "เนื้อสัตว์", min: 1, max: 1, options: [["หมูสับ", 0], ["หมูชิ้น", 0], ["ไก่", 0], ["หมูกรอบ", 10], ["กุ้ง", 20], ["ทะเล", 30]] },
      { name: "ไข่", min: 0, max: 1, options: [["ไข่ดาว", 10], ["ไข่ดาวไม่สุก", 10], ["ไข่เจียว", 15]] },
      { name: "ความเผ็ด", min: 0, max: 1, options: [["ไม่เผ็ด", 0], ["เผ็ดน้อย", 0], ["เผ็ดกลาง", 0], ["เผ็ดมาก", 0]] },
      { name: "ความหวาน", min: 0, max: 1, options: [["หวานน้อย", 0], ["หวานปกติ", 0]] },
    ],
    menu: [
      {
        name: "ข้าวราด / จานเดียว",
        station: "kitchen",
        items: [
          { name: "ข้าวกะเพรา", price: 50, weight: 30, variants: SIZE, groups: ["เนื้อสัตว์", "ไข่", "ความเผ็ด"], recommended: true, desc: "กะเพราแท้ ผัดไฟแรง หอมพริก" },
          { name: "ข้าวผัด", price: 50, weight: 16, variants: SIZE, groups: ["เนื้อสัตว์", "ไข่"] },
          { name: "ข้าวผัดพริกแกง", price: 50, weight: 10, variants: SIZE, groups: ["เนื้อสัตว์", "ไข่", "ความเผ็ด"] },
          { name: "ข้าวกระเทียมพริกไทย", price: 50, weight: 8, variants: SIZE, groups: ["เนื้อสัตว์", "ไข่"] },
          { name: "ข้าวไข่เจียวหมูสับ", price: 45, weight: 10 },
          { name: "ผัดซีอิ๊ว", price: 50, weight: 8, variants: SIZE, groups: ["เนื้อสัตว์"] },
          { name: "ราดหน้า", price: 55, weight: 6, variants: SIZE, groups: ["เนื้อสัตว์"] },
          { name: "สุกี้แห้ง/น้ำ", price: 55, weight: 5, variants: SIZE, groups: ["เนื้อสัตว์", "ความเผ็ด"] },
        ],
      },
      {
        name: "กับข้าว",
        station: "kitchen",
        items: [
          { name: "ต้มยำกุ้งน้ำข้น", price: 120, weight: 6, recommended: true },
          { name: "ต้มจืดเต้าหู้หมูสับ", price: 80, weight: 5 },
          { name: "ผัดผักบุ้งไฟแดง", price: 60, weight: 6 },
          { name: "ไข่เจียวหมูสับ (จาน)", price: 60, weight: 5 },
          { name: "ยำวุ้นเส้น", price: 80, weight: 4, groups: ["ความเผ็ด"] },
          { name: "ข้าวสวย", price: 10, weight: 12 },
        ],
      },
      {
        name: "เครื่องดื่ม",
        station: "bar",
        items: [
          { name: "น้ำเปล่า", price: 10, weight: 12 },
          { name: "ชาเย็น", price: 35, weight: 8, groups: ["ความหวาน"] },
          { name: "ชามะนาว", price: 35, weight: 6, groups: ["ความหวาน"] },
          { name: "โค้ก", price: 20, weight: 8 },
          { name: "น้ำแข็งเปล่า", price: 5, weight: 5 },
        ],
      },
      {
        name: "ค่าบริการ",
        station: "kitchen",
        items: [
          { name: "ค่าส่งในซอย", price: 20, weight: 0, service: true },
          { name: "ค่ากล่องกลับบ้าน", price: 5, weight: 0, service: true },
        ],
      },
    ],
    promos: [
      { name: "ส่วนลด 10% ลูกค้าใหม่", type: "bill_percent", value: 1000, code: "WELCOME10" },
      { name: "บ่ายสามโมง ลด 5%", type: "bill_percent", value: 500, days: [1, 2, 3, 4, 5], start: "14:00", end: "16:00" },
    ],
    expenses: [
      ["ซื้อของสด / ของใช้", 900, 1500, 1, true],
      ["ค่าแก๊ส", 450, 450, 3, true],
      ["บรรจุภัณฑ์", 400, 800, 3, true],
      ["เงินเดือน / ค่าแรง", 2500, 2500, 7, false],
      ["ค่าเช่า", 9000, 9000, 30, false],
      ["ค่าไฟ", 3500, 3500, 30, false],
    ],
  },
};

const MEMBERS = [
  "คุณสมชาย", "คุณวิไล", "คุณปิยะ", "คุณมาลี", "คุณธนา", "คุณสุดา", "คุณอนันต์", "คุณนิด",
  "คุณกิตติ", "คุณพร", "คุณเอก", "คุณจิราพร", "คุณวีระ", "คุณแก้ว", "คุณภูมิ", "คุณอร",
];

export type DemoStaff = { role: string; name: string; pin: string | null; email: string | null };
export type DemoBuild = { slug: string; name: string; statements: string[]; staff: DemoStaff[]; orders: number };

/** Deterministic random numbers, so the same seed always builds the same month. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HOUR = 3600_000;
const DAY = 24 * HOUR;
// D1 caps one statement at 100 KB (bytes: Thai text is 3 bytes a letter)
const MAX_SQL = 90_000;
const bytes = (s: string) => new TextEncoder().encode(s).length;

function lit(v: unknown): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "boolean") return v ? "1" : "0";
  if (typeof v === "number") return String(Math.round(v));
  if (typeof v === "string") return `'${v.replaceAll("'", "''")}'`;
  return lit(JSON.stringify(v));
}

/** Multi-row INSERTs, each kept under D1's statement size limit. */
function inserts(table: string, rows: Record<string, unknown>[]): string[] {
  if (!rows.length) return [];
  const cols = Object.keys(rows[0]);
  const head = `INSERT INTO ${table} (${cols.join(", ")}) VALUES `;
  const out: string[] = [];
  let parts: string[] = [];
  let size = bytes(head);
  for (const r of rows) {
    const v = `(${cols.map((c) => lit(r[c])).join(", ")})`;
    const n = bytes(v) + 2;
    if (parts.length && size + n > MAX_SQL) {
      out.push(head + parts.join(", "));
      parts = [];
      size = bytes(head);
    }
    parts.push(v);
    size += n;
  }
  out.push(head + parts.join(", "));
  return out;
}

/**
 * Everything for one demo shop as SQL. Hashes are made by the caller (Web Crypto is async).
 * `ownerPasswordHash` is for the owner's email login, `pinHashes` maps each PIN to its hash.
 */
export function buildDemoShop(
  kind: DemoKind,
  opts: { now: number; newId: () => string; ownerEmail: string; ownerPasswordHash: string; pinHashes: Record<string, string>; seed?: number },
): DemoBuild {
  const spec = DEMO_SPECS[kind];
  const { now, newId } = opts;
  const rand = rng(opts.seed ?? (kind === "noodle" ? 11 : 23));
  const int = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));
  const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  const chance = (p: number) => rand() < p;

  const tenantId = newId();
  const branchId = newId();
  const T = { tenant_id: tenantId };
  const start = now - 30 * DAY;
  const out: string[] = [];

  out.push(
    ...inserts("tenants", [
      // "trial" keeps demo shops out of the platform's revenue figures; the plan still unlocks every feature
      { id: tenantId, slug: spec.slug, name: spec.name, status: "trial", plan_id: "plan-pro", paid_until: now + 365 * DAY, created_at: now },
    ]),
    ...inserts("subscriptions", [
      { id: newId(), ...T, plan_id: "plan-pro", months: 12, starts_at: start, ends_at: now + 365 * DAY, amount: 0, status: "approved", note: "ร้านตัวอย่าง", created_at: start },
    ]),
    ...inserts("tenant_settings", [
      {
        ...T,
        shop_name: spec.name.replace(" (ร้านตัวอย่าง)", ""),
        primary_color: spec.color,
        theme_mode: "light",
        language: "th",
        address: spec.address,
        phone: "02-000-0000",
        receipt_footer: "ขอบคุณที่อุดหนุนค่ะ แล้วแวะมาใหม่นะคะ",
        loyalty_enabled: true,
        stamp_enabled: !!spec.stampReward,
        stamp_goal: 10,
        stamp_reward_name: spec.stampReward,
        stock_enabled: false,
        qr_mode: "confirm",
        line_events: ["shift_close", "low_stock", "void", "daily_summary"],
        site_about: spec.about,
        site_hours: spec.hours,
        updated_at: now,
      },
    ]),
    ...inserts("branches", [{ id: branchId, ...T, name: "สาขาหลัก", address: spec.address, phone: "02-000-0000", created_at: start }]),
  );

  // ── staff ──
  const staff: DemoStaff[] = [{ role: "owner", name: "เจ้าของร้าน", pin: null, email: opts.ownerEmail }];
  const ownerId = newId();
  const userRows: Record<string, unknown>[] = [
    { id: ownerId, ...T, email: opts.ownerEmail, name: "เจ้าของร้าน", password_hash: opts.ownerPasswordHash, pin_hash: null, role: "owner", active: true, created_at: start },
  ];
  const byRole: Record<string, string[]> = { owner: [ownerId], manager: [], cashier: [], waiter: [], kitchen: [] };
  spec.staff.forEach((s, i) => {
    const id = newId();
    byRole[s.role].push(id);
    staff.push({ role: s.role, name: s.name, pin: s.pin, email: null });
    userRows.push({
      id,
      ...T,
      // staff sign in with their PIN on the shop's device; the email only has to be unique
      email: `${s.role}${i + 1}@${spec.slug}.local`,
      name: s.name,
      password_hash: null,
      pin_hash: opts.pinHashes[s.pin],
      role: s.role,
      active: true,
      created_at: start,
    });
  });
  out.push(...inserts("users", userRows));

  // ── channels, floor ──
  const channels = [
    { id: newId(), ...T, name: "ทานที่ร้าน", type: "dine_in", gp_rate: 0, sort: 0 },
    { id: newId(), ...T, name: "กลับบ้าน", type: "takeaway", gp_rate: 0, sort: 1 },
    { id: newId(), ...T, name: "GrabFood", type: "delivery", gp_rate: 3000, sort: 2 },
    { id: newId(), ...T, name: "LINE MAN", type: "delivery", gp_rate: 3000, sort: 3 },
  ];
  out.push(...inserts("channels", channels));
  const tables: { id: string; name: string }[] = [];
  const zoneRows: Record<string, unknown>[] = [];
  const tableRows: Record<string, unknown>[] = [];
  spec.zones.forEach((z, zi) => {
    const zoneId = newId();
    zoneRows.push({ id: zoneId, ...T, branch_id: branchId, name: z.name, sort: zi });
    z.tables.forEach((name, i) => {
      const id = newId();
      tables.push({ id, name });
      tableRows.push({ id, ...T, branch_id: branchId, zone_id: zoneId, name, seats: 4, sort: zi * 100 + i });
    });
  });
  out.push(...inserts("zones", zoneRows), ...inserts("dining_tables", tableRows));

  // ── menu ──
  type Mod = { id: string; name: string; priceDelta: number };
  const groups = new Map<string, { id: string; min: number; max: number; mods: Mod[] }>();
  const groupRows: Record<string, unknown>[] = [];
  const modRows: Record<string, unknown>[] = [];
  spec.groups.forEach((g, gi) => {
    const id = newId();
    const mods = g.options.map(([name, d], i) => {
      const m = { id: newId(), name, priceDelta: d * 100 };
      modRows.push({ id: m.id, ...T, group_id: id, name, price_delta: m.priceDelta, sort: i, active: true });
      return m;
    });
    groups.set(g.name, { id, min: g.min, max: g.max, mods });
    groupRows.push({ id, ...T, name: g.name, min_select: g.min, max_select: g.max, sort: gi });
  });
  type Prod = { id: string; name: string; price: number; weight: number; station: Station; service: boolean; variants: Mod[]; groups: string[] };
  const products: Prod[] = [];
  const catRows: Record<string, unknown>[] = [];
  const prodRows: Record<string, unknown>[] = [];
  const varRows: Record<string, unknown>[] = [];
  const linkRows: Record<string, unknown>[] = [];
  spec.menu.forEach((cat, ci) => {
    const catId = newId();
    catRows.push({ id: catId, ...T, name: cat.name, station: cat.station, sort: ci, active: true });
    cat.items.forEach((it, i) => {
      const id = newId();
      const variants = (it.variants ?? []).map(([name, d], vi) => {
        const v = { id: newId(), name, priceDelta: d * 100 };
        varRows.push({ id: v.id, ...T, product_id: id, name, price_delta: v.priceDelta, sort: vi });
        return v;
      });
      for (const g of it.groups ?? []) linkRows.push({ ...T, product_id: id, group_id: groups.get(g)!.id });
      prodRows.push({
        id,
        ...T,
        category_id: catId,
        name: it.name,
        price: it.price * 100,
        description: it.desc ?? null,
        image_key: demoImageKey(it.name),
        recommended: !!it.recommended,
        is_service: !!it.service,
        sort: i,
        active: true,
        // after the shop's own creation time, so the getting-started list counts the menu as done
        created_at: now + 1,
      });
      products.push({ id, name: it.name, price: it.price * 100, weight: it.weight, station: cat.station, service: !!it.service, variants, groups: it.groups ?? [] });
    });
  });
  out.push(
    ...inserts("categories", catRows),
    ...inserts("products", prodRows),
    ...inserts("product_variants", varRows),
    ...inserts("modifier_groups", groupRows),
    ...inserts("modifiers", modRows),
    ...inserts("product_modifier_groups", linkRows),
    ...inserts(
      "promotions",
      spec.promos.map((p, i) => ({
        id: newId(),
        ...T,
        name: p.name,
        type: p.type,
        value: p.value,
        product_ids: [],
        category_ids: [],
        min_subtotal: p.minSubtotal ?? 0,
        code: p.code ?? null,
        days: p.days ?? [],
        start_time: p.start ?? null,
        end_time: p.end ?? null,
        sort: i,
        active: true,
        created_at: start,
      })),
    ),
  );

  // ── members ──
  const members = MEMBERS.map((name, i) => ({
    id: newId(),
    name,
    phone: `0800000${String(100 + i).padStart(3, "0")}`,
    points: 0,
    visits: 0,
    totalSpent: 0,
    stamps: 0,
    stampRewards: 0,
    lastVisitAt: null as number | null,
    createdAt: start + i * 3600_000,
  }));
  // a few regulars come much more often than the rest
  const memberWeights = members.map((_, i) => (i < 4 ? 6 : i < 9 ? 2 : 1));

  // ── a month of trading ──
  const sellable = products.filter((p) => !p.service);
  const totalWeight = sellable.reduce((s, p) => s + p.weight, 0);
  const pickProduct = () => {
    let r = rand() * totalWeight;
    for (const p of sellable) if ((r -= p.weight) < 0) return p;
    return sellable[0];
  };
  const memberTotal = memberWeights.reduce((a, b) => a + b, 0);
  const pickMember = () => {
    let r = rand() * memberTotal;
    for (let i = 0; i < members.length; i++) if ((r -= memberWeights[i]) < 0) return members[i];
    return members[0];
  };
  const boxFee = products.find((p) => p.service && p.name.includes("กล่อง"));

  const shiftRows: Record<string, unknown>[] = [];
  const orderRows: Record<string, unknown>[] = [];
  const itemRows: Record<string, unknown>[] = [];
  const payRows: Record<string, unknown>[] = [];
  const refundRows: Record<string, unknown>[] = [];
  const clockRows: Record<string, unknown>[] = [];
  const expenseRows: Record<string, unknown>[] = [];
  const counters = new Map<string, number>();
  const bump = (key: string) => {
    const n = (counters.get(key) ?? 0) + 1;
    counters.set(key, n);
    return n;
  };

  const todayStart = bkkStartOfDay(now);
  const cashierIds = byRole.cashier.length ? byRole.cashier : byRole.manager;
  const takers = [...byRole.waiter, ...cashierIds];
  const managerId = byRole.manager[0] ?? ownerId;
  let orderCount = 0;

  for (let d = 29; d >= 0; d--) {
    const day = todayStart - d * DAY;
    const open = day + spec.openHour * HOUR;
    const close = day + spec.closeHour * HOUR;
    const isToday = d === 0;
    // closed on Sundays (made-to-order shop) — reports show a real gap
    const weekday = new Date(day + 7 * HOUR).getUTCDay();
    if (kind === "tamsang" && weekday === 0) continue;
    if (isToday && now < open + HOUR) continue;
    const until = isToday ? Math.min(now - 10 * 60_000, close) : close;
    const dayKey = bkkDateKey(day + HOUR);
    const month = dayKey.slice(2, 6);

    const shiftId = newId();
    const cashier = pick(cashierIds);
    const openingCash = 100000;
    let cashIn = 0;
    let cashOut = 0;

    // weekends are busier for the noodle shop
    const busy = kind === "noodle" && (weekday === 0 || weekday === 6) ? 1.3 : 1;
    const plan = Math.round(int(spec.ordersPerDay[0], spec.ordersPerDay[1]) * busy * ((until - open) / (close - open)));
    const times = Array.from({ length: plan }, () => {
      // lunch peak around 11:30–13:00, a smaller one for dinner
      const peak = chance(0.55) ? day + (11.5 + rand() * 1.8) * HOUR : chance(0.4) && spec.closeHour > 18 ? day + (17.5 + rand() * 2.5) * HOUR : open + rand() * (until - open);
      return Math.min(Math.max(peak, open + 5 * 60_000), until - 5 * 60_000);
    }).sort((a, b) => a - b);

    for (const createdAt of times) {
      if (createdAt > until) continue;
      const orderId = newId();
      const seq = bump(`order:${branchId}:${dayKey}`);
      const roll = rand();
      const channel = roll < 0.62 ? channels[0] : roll < 0.86 ? channels[1] : roll < 0.94 ? channels[2] : channels[3];
      const dineIn = channel.type === "dine_in";
      const table = dineIn ? pick(tables) : null;
      const takenBy = dineIn ? pick(takers) : pick(cashierIds);
      const member = channel.type !== "delivery" && chance(0.3) ? pickMember() : null;

      // lines
      const lines: { p: Prod; v: Mod | null; mods: Mod[]; qty: number }[] = [];
      const nLines = dineIn ? int(1, 4) : int(1, 3);
      for (let i = 0; i < nLines; i++) {
        const p = pickProduct();
        const v = p.variants.length ? (chance(0.3) ? p.variants[1] ?? p.variants[0] : p.variants[0]) : null;
        const mods: Mod[] = [];
        for (const gName of p.groups) {
          const g = groups.get(gName)!;
          if (g.min > 0 || chance(0.35)) mods.push(pick(g.mods));
        }
        const same = lines.find((l) => l.p === p && l.v === v && l.mods.length === 0 && mods.length === 0);
        if (same) same.qty++;
        else lines.push({ p, v, mods, qty: chance(0.2) ? 2 : 1 });
      }
      if (channel.type === "takeaway" && boxFee && chance(0.5)) lines.push({ p: boxFee, v: null, mods: [], qty: 1 });

      let subtotal = 0;
      const items = lines.map((l) => {
        const unit = l.p.price + (l.v?.priceDelta ?? 0) + l.mods.reduce((s, m) => s + m.priceDelta, 0);
        const lineTotal = unit * l.qty;
        subtotal += lineTotal;
        return {
          id: newId(),
          ...T,
          order_id: orderId,
          product_id: l.p.id,
          variant_id: l.v?.id ?? null,
          name: l.p.name,
          variant_name: l.v?.name ?? null,
          modifiers: l.mods.map((m) => ({ id: m.id, name: m.name, priceDelta: m.priceDelta })),
          unit_price: unit,
          qty: l.qty,
          line_total: lineTotal,
          station: l.p.station,
          kitchen_status: "served",
          source: "staff",
          returned_qty: 0,
          sent_at: createdAt + 60_000,
          updated_at: createdAt + 15 * 60_000,
        };
      });

      // today: the last couple of dine-in bills are still at the table
      const stillOpen = isToday && until < close && dineIn && until - createdAt < 40 * 60_000 && chance(0.7);
      const voided = !stillOpen && chance(0.015);
      const paidAt = createdAt + (dineIn ? int(18, 45) : int(4, 12)) * 60_000;
      const total = subtotal;
      const gp = channel.type === "delivery" ? Math.round((total * channel.gp_rate) / 10000) : 0;
      let receiptNo: string | null = null;
      let pointsEarned = 0;
      let stampsEarned = 0;

      if (voided) {
        for (const it of items) it.kitchen_status = "void";
      } else if (stillOpen) {
        // the newest bills are still cooking, so the kitchen screen has something to show
        for (const it of items) it.kitchen_status = now - createdAt < 15 * 60_000 ? (it.station === "bar" ? "ready" : "preparing") : "served";
      } else {
        receiptNo = `R${month}-${String(bump(`receipt:${branchId}:${month}`)).padStart(5, "0")}`;
        const method = channel.type === "delivery" ? "delivery" : chance(0.55) ? "cash" : "promptpay";
        let received: number | null = null;
        let change: number | null = null;
        if (method === "cash") {
          const notes = [2000, 5000, 10000, 50000, 100000];
          received = notes.find((n) => n >= total && chance(0.7)) ?? (total % 1000 === 0 ? total : Math.ceil(total / 10000) * 10000);
          if (received < total) received = total;
          change = received - total;
          cashIn += total;
        }
        payRows.push({
          id: newId(),
          ...T,
          order_id: orderId,
          method,
          amount: total,
          received,
          change,
          ref: method === "delivery" ? `${channel.name === "GrabFood" ? "GF" : "LM"}-${int(100000, 999999)}` : null,
          created_by: cashier,
          created_at: paidAt,
        });
        if (member) {
          pointsEarned = Math.floor(total / 2500);
          if (spec.stampReward) {
            stampsEarned = items.filter((it) => products.find((p) => p.id === it.product_id)?.station === "kitchen" && it.line_total >= 5000).reduce((s, it) => s + it.qty, 0);
            member.stamps += stampsEarned;
            while (member.stamps >= 10) {
              member.stamps -= 10;
              member.stampRewards++;
            }
          }
          member.points += pointsEarned;
          member.visits++;
          member.totalSpent += total;
          member.lastVisitAt = paidAt;
        }
      }

      itemRows.push(...items);
      orderRows.push({
        id: orderId,
        ...T,
        branch_id: branchId,
        order_no: String(seq).padStart(3, "0"),
        receipt_no: receiptNo,
        channel_id: channel.id,
        channel_type: channel.type,
        table_id: table?.id ?? null,
        shift_id: shiftId,
        status: voided ? "void" : stillOpen ? "open" : "paid",
        customer_name: null,
        external_ref: channel.type === "delivery" ? `#${int(1000, 9999)}` : null,
        subtotal,
        total,
        gp_amount: gp,
        promotions: [],
        customer_id: member?.id ?? null,
        points_earned: pointsEarned,
        stamps_earned: stampsEarned,
        created_by: takenBy,
        created_at: createdAt,
        paid_at: receiptNo ? paidAt : null,
        voided_by: voided ? managerId : null,
        void_reason: voided ? pick(["ลูกค้ายกเลิก", "สั่งผิดโต๊ะ", "ของหมด"]) : null,
      });
      orderCount++;

      // a returned dish now and then (wrong order, hair in the soup…)
      if (receiptNo && !member && channel.type !== "delivery" && chance(0.012)) {
        const it = items.find((x) => x.station === "kitchen") ?? items[0];
        const amount = it.unit_price;
        it.returned_qty = 1;
        const cash = payRows[payRows.length - 1].method === "cash";
        if (cash) cashOut += amount;
        refundRows.push({
          id: newId(),
          ...T,
          branch_id: branchId,
          order_id: orderId,
          shift_id: shiftId,
          refund_no: `RF${month}-${String(bump(`refund:${branchId}:${month}`)).padStart(5, "0")}`,
          method: cash ? "cash" : "transfer",
          amount,
          reason: pick(["ทำผิดเมนู", "ลูกค้าไม่ได้สั่ง", "อาหารมีปัญหา"]),
          items: [{ itemId: it.id, name: it.name, qty: 1, amount }],
          restocked: false,
          created_by: managerId,
          created_at: paidAt + int(5, 30) * 60_000,
        });
      }
    }

    // expenses that day
    for (const [category, min, max, every, fromDrawer] of spec.expenses) {
      if ((29 - d) % every !== 0) continue;
      const amount = Math.round(int(min, max) / 10) * 1000;
      if (fromDrawer) cashOut += amount;
      expenseRows.push({ id: newId(), ...T, branch_id: branchId, category, amount, date: day, note: null, paid_from_drawer: fromDrawer, created_by: managerId, created_at: open + HOUR });
    }

    // the shift and everybody's time clock
    const shiftOpen = isToday && until < close;
    const expected = openingCash + cashIn - cashOut;
    const diff = chance(0.2) ? pick([-2000, -1000, 500, 1000]) : 0;
    shiftRows.push({
      id: shiftId,
      ...T,
      branch_id: branchId,
      opened_by: cashier,
      opened_at: open - 15 * 60_000,
      opening_cash: openingCash,
      closed_by: shiftOpen ? null : cashier,
      closed_at: shiftOpen ? null : close + 20 * 60_000,
      closing_cash: shiftOpen ? null : expected + diff,
      expected_cash: shiftOpen ? null : expected,
      note: !shiftOpen && diff ? (diff < 0 ? "เงินขาด ทอนผิด" : "เงินเกิน") : null,
    });
    for (const ids of [byRole.manager, byRole.cashier, byRole.waiter, byRole.kitchen]) {
      for (const userId of ids) {
        if (chance(0.08)) continue; // day off
        const inAt = open - int(20, 45) * 60_000;
        clockRows.push({ id: newId(), ...T, branch_id: branchId, user_id: userId, in_at: inAt, out_at: shiftOpen ? null : close + int(15, 50) * 60_000 });
      }
    }
  }

  out.push(
    ...inserts(
      "customers",
      members.map((m) => ({
        id: m.id,
        ...T,
        phone: m.phone,
        name: m.name,
        points: m.points,
        visits: m.visits,
        total_spent: m.totalSpent,
        stamps: m.stamps,
        stamp_rewards: m.stampRewards,
        last_visit_at: m.lastVisitAt,
        created_at: m.createdAt,
      })),
    ),
    ...inserts("shifts", shiftRows),
    ...inserts("orders", orderRows),
    ...inserts("order_items", itemRows),
    ...inserts("payments", payRows),
    ...inserts("refunds", refundRows),
    ...inserts("expenses", expenseRows),
    ...inserts("time_clock", clockRows),
    ...inserts(
      "counters",
      [...counters].map(([key, value]) => ({ ...T, key, value })),
    ),
  );

  return { slug: spec.slug, name: spec.name, statements: out, staff, orders: orderCount };
}
