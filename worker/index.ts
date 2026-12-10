import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { Context } from "hono";
import { translateMessage, type Lang } from "../shared/i18n";
import type { AppEnv, Env } from "./env";
import { context, sameOrigin } from "./middleware";
import { authRoutes } from "./routes/auth";
import { platformRoutes } from "./routes/platform";
import { fileRoutes, publicRoutes, settingsRoutes } from "./routes/settings";
import { userRoutes } from "./routes/users";
import { menuRoutes } from "./routes/menu";
import { channelRoutes, floorRoutes } from "./routes/floor";
import { orderRoutes } from "./routes/orders";
import { kdsRoutes } from "./routes/kds";
import { shiftRoutes } from "./routes/shifts";
import { billingRoutes } from "./routes/billing";
import { adminRoutes } from "./routes/admin";
import { stockRoutes } from "./routes/stock";
import { expenseRoutes, reportRoutes } from "./routes/reports";
import { salesRoutes } from "./routes/sales";
import { branchRoutes } from "./routes/branches";
import { customerRoutes } from "./routes/customers";
import { qrRoutes } from "./routes/qr";
import { platformLineWebhook, shopLineWebhook } from "./routes/line";
import { promotionRoutes } from "./routes/promotions";
import { privacyRoutes } from "./routes/privacy";
import { runScheduled } from "./cron";
import { googleRoutes } from "./routes/google";
import { claimRoutes } from "./routes/claim";
import { timeClockRoutes } from "./routes/timeclock";
import { displayRoutes } from "./routes/display";
import { queuePublicRoutes, queueRoutes } from "./routes/queue";
import { siteRoutes } from "./routes/site";
import { slipRoutes } from "./routes/slip";
import { areaPublicRoutes, areaRoutes, shopAreaRoutes } from "./routes/area";

export { KitchenHub } from "./kitchen-hub";

// Everything a shop uses, mounted at /api/t/{slug}; the context middleware resolves the shop.
const tenantApi = new Hono<AppEnv>()
  .route("/public", publicRoutes)
  .route("/auth", authRoutes)
  .route("/settings", settingsRoutes)
  .route("/users", userRoutes)
  .route("/menu", menuRoutes)
  .route("/floor", floorRoutes)
  .route("/channels", channelRoutes)
  .route("/orders", orderRoutes)
  .route("/kds", kdsRoutes)
  .route("/shifts", shiftRoutes)
  .route("/billing", billingRoutes)
  .route("/stock", stockRoutes)
  .route("/reports", reportRoutes)
  .route("/expenses", expenseRoutes)
  .route("/sales", salesRoutes)
  .route("/branches", branchRoutes)
  .route("/customers", customerRoutes)
  .route("/qr", qrRoutes)
  .route("/promotions", promotionRoutes)
  .route("/privacy", privacyRoutes)
  .route("/claim", claimRoutes)
  .route("/timeclock", timeClockRoutes)
  .route("/display", displayRoutes)
  .route("/queue-public", queuePublicRoutes)
  .route("/queue", queueRoutes)
  .route("/site", siteRoutes)
  .route("/slip", slipRoutes)
  .route("/areas", shopAreaRoutes)
  .route("/line", shopLineWebhook);

const app = new Hono<AppEnv>()
  .use(context)
  .use("/api/*", sameOrigin)
  .route("/api/platform", platformRoutes)
  .route("/api/platform/line", platformLineWebhook)
  .route("/api/platform/google", googleRoutes)
  .route("/api/admin", adminRoutes)
  .route("/api/area", areaRoutes)
  .route("/api/area-public", areaPublicRoutes)
  .route("/api/t/:slug", tenantApi)
  .route("/files", fileRoutes)
  .all("/api/*", (c) => c.json({ error: "Not found" }, 404));

/** The UI language: the app sends x-lang; otherwise Accept-Language. */
function requestLang(c: Context): Lang {
  const v = (c.req.header("x-lang") ?? c.req.header("accept-language") ?? "").toLowerCase();
  return v.startsWith("en") ? "en" : "th";
}

// Server messages are written in Thai; translate on the way out.
app.onError((err, c) => {
  const lang = requestLang(c);
  if (err instanceof HTTPException) {
    // "approval" tells the app to ask a manager's PIN and send the request again
    const approval = (err.cause as { approval?: string } | undefined)?.approval;
    return c.json({ error: translateMessage(lang, err.message), ...(approval ? { approval } : {}) }, err.status);
  }
  console.error(err);
  return c.json({ error: translateMessage(lang, "เกิดข้อผิดพลาดในระบบ") }, 500);
});

export default {
  fetch: app.fetch,
  scheduled(controller, env, ctx) {
    ctx.waitUntil(runScheduled(env, controller.cron, controller.scheduledTime));
  },
} satisfies ExportedHandler<Env>;
