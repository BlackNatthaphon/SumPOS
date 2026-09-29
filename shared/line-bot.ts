// What a chat message to a shop's LINE Official Account means.
//   "POS-123456"          staff: receive shop alerts in this chat/group
//   "0812345678"          customer: register (or link) as a member with this phone
//   "แต้ม" / "points"     customer: show my points
//   anything else         customer: short help

export type BotCommand = { kind: "link"; code: string } | { kind: "phone"; phone: string } | { kind: "points" } | { kind: "help" };

const POINT_WORDS = ["แต้ม", "เช็คแต้ม", "เช็กแต้ม", "ดูแต้ม", "คะแนน", "สะสมแต้ม", "point", "points", "my points", "สมาชิก", "member"];

export const LINK_CODE_RE = /^POS-?(\d{6})$/i;

export function parseCommand(text: string): BotCommand {
  const s = text.trim();
  const link = LINK_CODE_RE.exec(s.replace(/\s+/g, ""));
  if (link) return { kind: "link", code: `POS-${link[1]}` };
  const digits = s.replace(/[\s-]/g, "");
  if (/^(\+66|66)?0?\d{8,9}$/.test(digits)) {
    const local = digits.replace(/^\+?66/, "0").replace(/^00/, "0");
    if (/^0\d{8,9}$/.test(local)) return { kind: "phone", phone: local };
  }
  if (POINT_WORDS.includes(s.toLowerCase())) return { kind: "points" };
  return { kind: "help" };
}

/** A fresh 6-digit alert link code. */
export const newLinkCode = () => `POS-${String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, "0")}`;

/** LINE "add friend" link for an Official Account's basic ID (e.g. "@123abcde"). */
export const addFriendUrl = (basicId: string) => `https://line.me/R/ti/p/${encodeURIComponent(basicId)}`;
