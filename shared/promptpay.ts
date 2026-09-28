// PromptPay (Thai QR, EMVCo) payload generator.
// Supports phone numbers (10 digits), national/tax ID (13 digits) and e-wallet ID (15 digits).

const tlv = (tag: string, value: string) => tag + value.length.toString().padStart(2, "0") + value;

export function crc16(data: string): string {
  // CRC-16/CCITT-FALSE: poly 0x1021, init 0xFFFF
  let crc = 0xffff;
  for (let i = 0; i < data.length; i++) {
    crc ^= data.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
      crc &= 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export function isValidPromptPayId(id: string) {
  const d = id.replace(/\D/g, "");
  return (d.length === 10 && d.startsWith("0")) || d.length === 13 || d.length === 15;
}

/** @param amountSatang omit for a static QR where the payer types the amount */
export function promptPayPayload(id: string, amountSatang?: number): string {
  const digits = id.replace(/\D/g, "");
  let account: string;
  if (digits.length === 10) {
    account = tlv("01", ("0000000000000" + digits.replace(/^0/, "66")).slice(-13));
  } else if (digits.length === 13) {
    account = tlv("02", digits);
  } else if (digits.length === 15) {
    account = tlv("03", digits);
  } else {
    throw new Error("Invalid PromptPay ID");
  }

  const hasAmount = amountSatang !== undefined && amountSatang > 0;
  const parts = [
    tlv("00", "01"),
    tlv("01", hasAmount ? "12" : "11"),
    tlv("29", tlv("00", "A000000677010111") + account),
    tlv("58", "TH"),
    hasAmount ? tlv("54", (amountSatang / 100).toFixed(2)) : "",
    tlv("53", "764"),
  ];
  const body = parts.join("") + "6304";
  return body + crc16(body);
}
