// Claude (Anthropic API) for the AI features: reading a menu photo, and tips in the morning
// summary. Turned on by the ANTHROPIC_API_KEY secret; everything works without it.
import type { Env } from "../env";

const MODEL = "claude-sonnet-5";

export const aiEnabled = (env: Env) => !!env.ANTHROPIC_API_KEY?.trim();

type Content = { type: "text"; text: string } | { type: "image"; source: { type: "base64"; media_type: string; data: string } };

async function ask(env: Env, content: Content[], maxTokens: number) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": env.ANTHROPIC_API_KEY!.trim(), "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, max_tokens: maxTokens, messages: [{ role: "user", content }] }),
  });
  if (!res.ok) throw new Error(`AI ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { content: { type: string; text?: string }[] };
  return data.content.map((c) => c.text ?? "").join("");
}

export type ScannedItem = { category: string | null; name: string; nameEn: string | null; price: number };

/** Reads dishes and prices off a photo of a menu board / printed menu. Prices in baht. */
export async function scanMenuPhoto(env: Env, image: ArrayBuffer, mediaType: string): Promise<ScannedItem[]> {
  const bytes = new Uint8Array(image);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const text = await ask(
    env,
    [
      { type: "image", source: { type: "base64", media_type: mediaType, data: btoa(binary) } },
      {
        type: "text",
        text:
          "This is a photo of a restaurant or café menu (likely Thai). List every dish/drink with its price. " +
          "Reply with ONLY a JSON array, no other text: " +
          '[{"category": string|null, "name": string (as written, usually Thai), "nameEn": string|null (English name if shown, otherwise a short natural English translation), "price": number (baht)}]. ' +
          "If one item has several sizes/prices, output one entry per size with the size in the name. Skip anything without a readable price.",
      },
    ],
    4000,
  );
  const json = text.slice(text.indexOf("["), text.lastIndexOf("]") + 1);
  const rows = JSON.parse(json || "[]") as ScannedItem[];
  return rows
    .filter((r) => typeof r.name === "string" && r.name.trim() && Number.isFinite(Number(r.price)))
    .slice(0, 300)
    .map((r) => ({ category: r.category?.trim() || null, name: r.name.trim().slice(0, 200), nameEn: r.nameEn?.trim().slice(0, 200) || null, price: Math.max(0, Number(r.price)) }));
}

/** Two short, practical tips for the owner from last week's numbers (in the shop's language). */
export async function salesTips(env: Env, lang: "th" | "en", facts: string) {
  const text = await ask(
    env,
    [
      {
        type: "text",
        text:
          `You advise the owner of a small restaurant/café. From these numbers, give exactly 2 short, practical tips ` +
          `(one line each, max 120 characters, start each with "• "). Be specific to the data, no generic advice. ` +
          `Write in ${lang === "th" ? "Thai" : "English"}.\n\n${facts}`,
      },
    ],
    400,
  );
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.startsWith("•"))
    .slice(0, 2)
    .join("\n");
}
