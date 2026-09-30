// Public mini-website for a shop (/s/{slug}): menu with prices, opening hours, map, branches,
// and buttons to add the shop on LINE or join the queue. Read-only, no login.
import { Hono } from "hono";
import { and, asc, eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { addFriendUrl } from "../../shared/line-bot";
import type { AppEnv } from "../env";
import { requireTenant } from "../middleware";
import { fail } from "../lib/http";
import { loadMenu } from "./menu";
import { hasFeature } from "../lib/plans";
import { fileUrl, getSettings } from "./settings";

export const siteRoutes = new Hono<AppEnv>().use(requireTenant).get("/", async (c) => {
  const tenant = c.var.tenant!;
  const db = c.var.db;
  const s = await getSettings(db, tenant.id);
  if (!s.siteEnabled) return fail(404, "ร้านนี้ปิดหน้าเว็บไซต์");
  const [menu, branches] = await Promise.all([
    loadMenu(db, tenant.id, c.env),
    db
      .select({ id: schema.branches.id, name: schema.branches.name, address: schema.branches.address, phone: schema.branches.phone })
      .from(schema.branches)
      .where(and(eq(schema.branches.tenantId, tenant.id), eq(schema.branches.active, true)))
      .orderBy(asc(schema.branches.createdAt)),
  ]);
  c.header("cache-control", "public, max-age=60");
  return c.json({
    shop: {
      name: s.shopName,
      logoUrl: fileUrl(s.logoKey),
      primaryColor: s.primaryColor,
      about: s.siteAbout,
      hours: s.siteHours,
      mapUrl: s.siteMapUrl,
      phone: s.phone,
      address: s.address,
      reviewUrl: s.reviewUrl,
      lineUrl: s.lineBasicId ? addFriendUrl(s.lineBasicId) : null,
      open: tenant.status !== "suspended" && tenant.paidUntil > Date.now(),
      queueOpen: s.queueEnabled && (await hasFeature(db, tenant.id, "queue")) && tenant.status !== "suspended" && tenant.paidUntil > Date.now(),
    },
    branches,
    menu: {
      categories: menu.categories.filter((x) => x.active).map(({ id, name, nameEn }) => ({ id, name, nameEn })),
      products: menu.products
        .filter((p) => p.active)
        .map((p) => ({ id: p.id, categoryId: p.categoryId, name: p.name, nameEn: p.nameEn, price: p.price, imageUrl: p.imageUrl, description: p.description, recommended: p.recommended, soldOut: p.soldOut, bestSellerRank: p.bestSellerRank, variants: p.variants.map((v) => ({ name: v.name, nameEn: v.nameEn, priceDelta: v.priceDelta })) })),
    },
  });
});
