import type { ChannelPricing } from "../../shared/pricing";
import type { Channel } from "./types";

/** The pricing rules of a channel, or null when it sells at shop prices. */
export function pricingOf(channel: Channel | null | undefined): ChannelPricing | null {
  if (!channel || channel.type !== "delivery") return null;
  const prices = channel.prices ?? {};
  if (!channel.priceMarkup && !channel.priceRound && !Object.keys(prices).length) return null;
  return { priceMarkup: channel.priceMarkup ?? 0, priceRound: channel.priceRound ?? 0, prices };
}
