import { describe, expect, it } from "vitest";
import { crc16, isValidPromptPayId, promptPayPayload } from "../shared/promptpay";

describe("crc16", () => {
  it("matches the CRC-16/CCITT-FALSE check value", () => {
    expect(crc16("123456789")).toBe("29B1");
  });
});

describe("promptPayPayload", () => {
  it("encodes a phone number as 0066 + 9 digits", () => {
    const p = promptPayPayload("081-234-5678");
    expect(p).toContain("29370016A00000067701011101130066812345678");
    expect(p.startsWith("000201010211")).toBe(true); // static QR
  });

  it("includes the amount and marks the QR dynamic", () => {
    const p = promptPayPayload("0812345678", 12050);
    expect(p.startsWith("000201010212")).toBe(true);
    expect(p).toContain("5406120.50");
  });

  it("encodes a 13-digit tax id with tag 02", () => {
    expect(promptPayPayload("1234567890123")).toContain("02131234567890123");
  });

  it("ends with a valid checksum over the whole payload", () => {
    const p = promptPayPayload("0812345678", 100);
    expect(p.slice(-4)).toBe(crc16(p.slice(0, -4)));
  });

  it("validates ids", () => {
    expect(isValidPromptPayId("0812345678")).toBe(true);
    expect(isValidPromptPayId("1234567890123")).toBe(true);
    expect(isValidPromptPayId("12345")).toBe(false);
    expect(() => promptPayPayload("12345")).toThrow();
  });
});
