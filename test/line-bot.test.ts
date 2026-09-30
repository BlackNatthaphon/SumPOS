import { describe, expect, it } from "vitest";
import { CLAIM_TOKEN_RE, claimMessage, newClaimToken, newLinkCode, orderStage, parseCommand, trackMessage } from "../shared/line-bot";

describe("parseCommand", () => {
  it("recognises the staff alert code in any spacing/case", () => {
    expect(parseCommand("POS-123456")).toEqual({ kind: "link", code: "POS-123456" });
    expect(parseCommand(" pos 123456 ")).toEqual({ kind: "link", code: "POS-123456" });
  });

  it("reads Thai phone numbers in common formats", () => {
    expect(parseCommand("081-234-5678")).toEqual({ kind: "phone", phone: "0812345678" });
    expect(parseCommand("+66 81 234 5678")).toEqual({ kind: "phone", phone: "0812345678" });
    expect(parseCommand("021234567")).toEqual({ kind: "phone", phone: "021234567" });
  });

  it("asks for points in Thai or English", () => {
    expect(parseCommand("แต้ม")).toEqual({ kind: "points" });
    expect(parseCommand("Points")).toEqual({ kind: "points" });
  });

  it("recognises a receipt claim message", () => {
    const token = newClaimToken();
    expect(token).toMatch(CLAIM_TOKEN_RE);
    expect(parseCommand(claimMessage(token))).toEqual({ kind: "claim", token });
    expect(parseCommand(`claim ${token.toLowerCase()}`)).toEqual({ kind: "claim", token });
  });

  it("recognises order tracking and works out the order stage", () => {
    const token = newClaimToken();
    expect(parseCommand(trackMessage(token))).toEqual({ kind: "track", token });
    expect(orderStage(["sent", "sent"])).toBe("received");
    expect(orderStage(["sent", "preparing"])).toBe("preparing");
    expect(orderStage(["ready", "served", "void"])).toBe("ready");
    expect(orderStage(["served", "void"])).toBe("done");
  });

  it("reads a birthday as day/month", () => {
    expect(parseCommand("วันเกิด 15/8")).toEqual({ kind: "birthday", mmdd: "08-15" });
    expect(parseCommand("29-02-1996")).toEqual({ kind: "birthday", mmdd: "02-29" });
    expect(parseCommand("31/04")).toEqual({ kind: "help" });
  });

  it("falls back to help", () => {
    expect(parseCommand("สวัสดีครับ")).toEqual({ kind: "help" });
    expect(parseCommand("12345")).toEqual({ kind: "help" });
  });

  it("makes 6-digit codes", () => {
    expect(newLinkCode()).toMatch(/^POS-\d{6}$/);
  });
});
