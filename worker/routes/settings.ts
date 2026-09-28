import { Hono } from "hono";
import { eq } from "drizzle-orm";
import * as schema from "../../db/schema";
import { settingsSchema } from "../../shared/schemas";
import { isValidPromptPayId } from "../../shared/promptpay";
import type { AppEnv, DB } from "../env";
import { requirePerm, requireTenant, requireUser } from "../middleware";
import { body, fail } from "../lib/http";
import { auditLog } from "../lib/audit";
import { randomToken } from "../lib/crypto";

const LOGO_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

export const fileUrl = (key: string | null) => (key ? `/files/${key}` : null);

export async function getSettings(db: DB, tenantId: string) {
  const row = await db.query.tenantSettings.findFirst({ where: eq(schema.tenantSettings.tenantId, tenantId) });
  if (!row) return fail(404, "Settings not found");
  return row;
}

/** Branding needed before login (login page, theme). */
export const publicRoutes = new Hono<AppEnv>().get("/tenant", async (c) => {
  const tenant = c.var.tenant;
  if (!tenant) return c.json({ tenant: null });
  const s = await getSettings(c.var.db, tenant.id);
  return c.json({
    tenant: {
      slug: tenant.slug,
      shopName: s.shopName,
      logoUrl: fileUrl(s.logoKey),
      primaryColor: s.primaryColor,
      themeMode: s.themeMode,
      language: s.language,
      status: tenant.status,
      paidUntil: tenant.paidUntil,
    },
  });
});

export const settingsRoutes = new Hono<AppEnv>()
  .use(requireTenant, requireUser)
  .get("/", async (c) => {
    const s = await getSettings(c.var.db, c.var.tenant!.id);
    return c.json({ settings: { ...s, logoUrl: fileUrl(s.logoKey) } });
  })

  .put("/", requirePerm("settings.manage"), async (c) => {
    const input = await body(c, settingsSchema);
    if (input.promptpayId && !isValidPromptPayId(input.promptpayId)) {
      fail(422, "PromptPay ต้องเป็นเบอร์มือถือ 10 หลัก หรือเลขบัตร/ผู้เสียภาษี 13 หลัก");
    }
    const tenantId = c.var.tenant!.id;
    await c.var.db.batch([
      c.var.db
        .update(schema.tenantSettings)
        .set({ ...input, updatedAt: Date.now() })
        .where(eq(schema.tenantSettings.tenantId, tenantId)),
      c.var.db.update(schema.tenants).set({ name: input.shopName }).where(eq(schema.tenants.id, tenantId)),
      auditLog(c.var.db, c.var.user, "settings.update"),
    ]);
    return c.json({ ok: true });
  })

  .post("/logo", requirePerm("settings.manage"), async (c) => {
    const form = await c.req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return fail(422, "ไม่พบไฟล์");
    const ext = LOGO_TYPES[file.type];
    if (!ext) return fail(422, "รองรับเฉพาะ PNG, JPG, WEBP");
    if (file.size > MAX_LOGO_BYTES) return fail(422, "ไฟล์ต้องไม่เกิน 2MB");

    const tenantId = c.var.tenant!.id;
    const old = await getSettings(c.var.db, tenantId);
    const key = `t/${tenantId}/logo-${randomToken(8)}.${ext}`;
    await c.env.FILES.put(key, file.stream(), { httpMetadata: { contentType: file.type } });
    await c.var.db
      .update(schema.tenantSettings)
      .set({ logoKey: key, updatedAt: Date.now() })
      .where(eq(schema.tenantSettings.tenantId, tenantId));
    if (old.logoKey) c.executionCtx.waitUntil(c.env.FILES.delete(old.logoKey));
    return c.json({ logoUrl: fileUrl(key) });
  })

  .delete("/logo", requirePerm("settings.manage"), async (c) => {
    const tenantId = c.var.tenant!.id;
    const old = await getSettings(c.var.db, tenantId);
    await c.var.db
      .update(schema.tenantSettings)
      .set({ logoKey: null, updatedAt: Date.now() })
      .where(eq(schema.tenantSettings.tenantId, tenantId));
    if (old.logoKey) await c.env.FILES.delete(old.logoKey);
    return c.json({ ok: true });
  });

/** Public file serving from R2. Keys contain a random suffix, so they are cacheable forever. */
export const fileRoutes = new Hono<AppEnv>().get("/:key{t/.+}", async (c) => {
  const obj = await c.env.FILES.get(c.req.param("key"));
  if (!obj) return c.notFound();
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("cache-control", "public, max-age=31536000, immutable");
  headers.set("x-content-type-options", "nosniff");
  return new Response(obj.body, { headers });
});
