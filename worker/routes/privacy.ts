// PDPA: the shop owner can download all of the shop's data and ask for it to be deleted.
// Deletion itself is done by the platform owner (after settling any open billing).
import { Hono } from "hono";
import { z } from "zod";
import { eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { bkkIsoDate } from "../../shared/time";
import type { AppEnv } from "../env";
import { requirePerm, requireTenant, requireUser } from "../middleware";
import { body, fail } from "../lib/http";
import { auditLog } from "../lib/audit";
import { notifyPlatform } from "../lib/line";
import { exportTenantData } from "../lib/tenant-data";

export const privacyRoutes = new Hono<AppEnv>()
  .use(requireTenant, requireUser, requirePerm("settings.manage"))

  .get("/", async (c) => {
    const t = await c.var.db.query.tenants.findFirst({ where: eq(schema.tenants.id, c.var.tenant!.id) });
    return c.json({ deleteRequestedAt: t?.deleteRequestedAt ?? null });
  })

  .get("/export", async (c) => {
    const tenant = c.var.tenant!;
    const data = await exportTenantData(c.var.db, tenant.id);
    await auditLog(c.var.db, c.var.user, "privacy.export");
    c.header("content-disposition", `attachment; filename="${tenant.slug}-data-${bkkIsoDate(Date.now())}.json"`);
    c.header("cache-control", "no-store");
    return c.json({ exportedAt: Date.now(), shop: tenant.slug, data });
  })

  .post("/delete-request", async (c) => {
    const tenant = c.var.tenant!;
    const { confirm } = await body(c, z.object({ confirm: z.string() }));
    if (confirm.trim().toLowerCase() !== tenant.slug) return fail(422, "พิมพ์ชื่อร้าน (slug) ให้ตรงเพื่อยืนยัน");
    const now = Date.now();
    await c.var.db.batch([
      c.var.db.update(schema.tenants).set({ deleteRequestedAt: now }).where(eq(schema.tenants.id, tenant.id)),
      auditLog(c.var.db, c.var.user, "privacy.delete_request"),
    ]);
    notifyPlatform(c, "ร้าน {0} (/s/{1}) ขอลบข้อมูลร้าน (PDPA)", [tenant.name, tenant.slug]);
    return c.json({ deleteRequestedAt: now });
  })

  .delete("/delete-request", async (c) => {
    await c.var.db.batch([
      c.var.db.update(schema.tenants).set({ deleteRequestedAt: null }).where(eq(schema.tenants.id, c.var.tenant!.id)),
      auditLog(c.var.db, c.var.user, "privacy.delete_cancel"),
    ]);
    return c.json({ ok: true });
  });
