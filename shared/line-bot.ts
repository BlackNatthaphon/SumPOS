// What a chat message to a shop's LINE Official Account means.
//   "POS-123456"          staff: receive shop alerts in this chat/group
//   "0812345678"          customer: register (or link) as a member with this phone
//   "แต้ม" / "points"     customer: show my points
//   anything else         customer: short help

export type BotCommand =
  | { kind: "link"; code: string }
  | { kind: "claim"; token: string }
  | { kind: "phone"; phone: string }
  | { kind: "points" }
  | { kind: "help" };

// ── receipt claim codes: points for a bill paid without a member, claimed once by the customer

const CLAIM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
export const CLAIM_TOKEN_RE = /^[A-HJ-NP-Z2-9]{10}$/;
export const CLAIM_DAYS = 3;

export function newClaimToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => CLAIM_ALPHABET[b % CLAIM_ALPHABET.length]).join("");
}

/** Message the "claim on LINE" button pre-fills in the shop's chat. */
export const claimMessage = (token: string) => `รับแต้ม ${token}`;
const CLAIM_RE = /^(?:รับแต้ม|claim)\s*([A-Za-z0-9]{10})$/i;

const POINT_WORDS = ["แต้ม", "เช็คแต้ม", "เช็กแต้ม", "ดูแต้ม", "คะแนน", "สะสมแต้ม", "point", "points", "my points", "สมาชิก", "member"];

export const LINK_CODE_RE = /^POS-?(\d{6})$/i;

export function parseCommand(text: string): BotCommand {
  const s = text.trim();
  const link = LINK_CODE_RE.exec(s.replace(/\s+/g, ""));
  if (link) return { kind: "link", code: `POS-${link[1]}` };
  const claim = CLAIM_RE.exec(s);
  if (claim) return { kind: "claim", token: claim[1].toUpperCase() };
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

/** Opens the shop's LINE chat with `text` typed in, ready to send. */
export const oaMessageUrl = (basicId: string, text: string) => `https://line.me/R/oaMessage/${encodeURIComponent(basicId)}/?${encodeURIComponent(text)}`;
