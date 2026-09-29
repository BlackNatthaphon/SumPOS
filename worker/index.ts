import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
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
  .route("/sales", salesRoutes);

const app = new Hono<AppEnv>()
  .use(context)
  .use("/api/*", sameOrigin)
  .route("/api/platform", platformRoutes)
  .route("/api/admin", adminRoutes)
  .route("/api/t/:slug", tenantApi)
  .route("/files", fileRoutes)
  .all("/api/*", (c) => c.json({ error: "Not found" }, 404));

app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
  console.error(err);
  return c.json({ error: "เกิดข้อผิดพลาดในระบบ" }, 500);
});

export default {
  fetch: app.fetch,
} satisfies ExportedHandler<Env>;
