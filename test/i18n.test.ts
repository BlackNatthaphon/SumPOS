import { describe, expect, it } from "vitest";
import { collect } from "../scripts/i18n-collect.mjs";
import { EN } from "../shared/i18n-en";
import { translate, translateMessage } from "../shared/i18n";

const placeholders = (s: string) => [...s.matchAll(/\{(\d+)\}/g)].map((m) => m[1]).sort().join(",");

describe("translations", () => {
  const { keys, unwrapped } = collect(".");

  it("every Thai UI text in src/ goes through t()", () => {
    expect(unwrapped).toEqual([]);
  });

  it("every Thai string has an English translation", () => {
    expect(keys.filter((k) => !(k in EN))).toEqual([]);
  });

  it("translations keep the same placeholders", () => {
    const bad = Object.entries(EN).filter(([k, v]) => placeholders(k) !== placeholders(v));
    expect(bad).toEqual([]);
  });
});

describe("translate", () => {
  it("fills placeholders and falls back to Thai", () => {
    expect(translate("en", "โต๊ะ {0}", ["T1"])).toBe("Table T1");
    expect(translate("th", "โต๊ะ {0}", ["T1"])).toBe("โต๊ะ T1");
    expect(translate("en", "ข้อความที่ไม่มีคำแปล")).toBe("ข้อความที่ไม่มีคำแปล");
  });

  it("translates finished server messages, including filled placeholders", () => {
    expect(translateMessage("en", "ไม่พบร้านค้านี้")).toBe("Shop not found");
    expect(translateMessage("en", "แพ็กเกจ Basic มีพนักงานได้สูงสุด 5 คน — อัปเกรดแพ็กเกจเพื่อเพิ่ม")).toBe(
      "The Basic plan allows up to 5 staff — upgrade to add more",
    );
    expect(translateMessage("th", "ไม่พบร้านค้านี้")).toBe("ไม่พบร้านค้านี้");
  });
});
