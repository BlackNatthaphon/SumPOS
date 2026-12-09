import { useEffect } from "react";
import { Navigate, Route, Routes } from "react-router";
import { FullPageSpinner, RequireAuth, useTenant } from "./lib/auth";
import { applyTheme } from "./lib/theme";
import { Landing } from "./pages/platform/Landing";
import { Login } from "./pages/Login";
import { HomePage } from "./pages/HomePage";
import { AdminLayout } from "./pages/admin/AdminLayout";
import { Dashboard } from "./pages/admin/Dashboard";
import { MenuPage } from "./pages/admin/MenuPage";
import { TablesPage } from "./pages/admin/TablesPage";
import { ChannelsPage } from "./pages/admin/ChannelsPage";
import { UsersPage } from "./pages/admin/UsersPage";
import { SettingsPage } from "./pages/admin/SettingsPage";
import { ShiftsPage } from "./pages/admin/ShiftsPage";
import { OrdersPage } from "./pages/admin/OrdersPage";
import { FloorPage } from "./pages/pos/FloorPage";
import { OrderPage } from "./pages/pos/OrderPage";
import { QuickSalePage } from "./pages/pos/QuickSalePage";
import { KdsPage } from "./pages/kds/KdsPage";
import { BillingPage } from "./pages/admin/BillingPage";
import { StockPage } from "./pages/stock/StockPage";
import { RecipesPage } from "./pages/stock/RecipesPage";
import { ReportsPage } from "./pages/reports/ReportsPage";
import { ExpensesPage } from "./pages/reports/ExpensesPage";
import { CustomersPage } from "./pages/admin/CustomersPage";
import { BranchesPage } from "./pages/admin/BranchesPage";
import { QrOrderPage } from "./pages/qr/QrOrderPage";
import { ClaimPage } from "./pages/qr/ClaimPage";
import { QueuePage } from "./pages/kds/QueuePage";
import { DisplayPage } from "./pages/pos/DisplayPage";
import { TimeClockPage } from "./pages/admin/TimeClockPage";
import { QueueDeskPage } from "./pages/admin/QueueDeskPage";
import { GuidePage } from "./pages/admin/GuidePage";
import { JoinQueuePage } from "./pages/qr/JoinQueuePage";
import { ShopSitePage } from "./pages/qr/ShopSitePage";
import { PromotionsPage } from "./pages/admin/PromotionsPage";
import { PrivacyPage } from "./pages/platform/PrivacyPage";
import { BackupsPage } from "./pages/platform/BackupsPage";
import { DemoShopsPage } from "./pages/platform/DemoShopsPage";
import { RequireSuperAdmin } from "./pages/platform/adminAuth";
import { PlatformLogin } from "./pages/platform/PlatformLogin";
import { PlatformLayout } from "./pages/platform/PlatformLayout";
import { PlatformDashboard } from "./pages/platform/PlatformDashboard";
import { TenantsPage } from "./pages/platform/TenantsPage";
import { TenantDetailPage } from "./pages/platform/TenantDetailPage";
import { RenewalsPage } from "./pages/platform/RenewalsPage";
import { PlansPage } from "./pages/platform/PlansPage";
import { PaymentSettingsPage } from "./pages/platform/PaymentSettingsPage";
import { AreasAdminPage } from "./pages/platform/AreasAdminPage";
import { AreaHome, AreaLogin, AreaPage } from "./pages/area/AreaConsole";
import { AreaOrderPage } from "./pages/area/AreaOrderPage";
import { AreasPage } from "./pages/admin/AreasPage";
import { syncShopLang, t } from "./lib/i18n";
import { RequireFeature } from "./lib/features";

export function App() {
  const { data: tenant, isLoading, error } = useTenant();

  useEffect(() => {
    if (tenant) {
      applyTheme({ primaryColor: tenant.primaryColor, themeMode: tenant.themeMode, title: tenant.shopName, iconUrl: tenant.logoUrl });
      syncShopLang(tenant.language);
    } else if (tenant === null) {
      applyTheme({ themeMode: "system", title: t("POS Cloud — ระบบ POS ร้านอาหาร") });
    }
  }, [tenant]);

  if (isLoading) return <FullPageSpinner />;
  if (error) return <div className="p-10 text-center">{error.message}</div>;

  // Platform (outside /s/{slug}): marketing + signup, and the super-admin console.
  if (!tenant) {
    return (
      <Routes>
        <Route path="/platform/login" element={<PlatformLogin />} />
        <Route path="/platform" element={<RequireSuperAdmin><PlatformLayout /></RequireSuperAdmin>}>
          <Route index element={<PlatformDashboard />} />
          <Route path="tenants" element={<TenantsPage />} />
          <Route path="tenants/:id" element={<TenantDetailPage />} />
          <Route path="renewals" element={<RenewalsPage />} />
          <Route path="plans" element={<PlansPage />} />
          <Route path="settings" element={<PaymentSettingsPage />} />
          <Route path="demo" element={<DemoShopsPage />} />
          <Route path="areas" element={<AreasAdminPage />} />
          <Route path="backups" element={<BackupsPage />} />
        </Route>
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/area/login" element={<AreaLogin />} />
        <Route path="/area" element={<AreaHome />} />
        <Route path="/area/:id" element={<AreaPage />} />
        <Route path="/a/:slug/t/:token" element={<AreaOrderPage />} />
        <Route path="*" element={<Landing />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route path="/" element={<ShopSitePage />} />
      <Route path="/q" element={<JoinQueuePage />} />
      <Route path="/q/:token" element={<JoinQueuePage />} />
      <Route path="/login" element={<Login />} />
      <Route path="/t/:token" element={<QrOrderPage />} />
      <Route path="/c/:token" element={<ClaimPage />} />
      <Route path="/privacy" element={<PrivacyPage />} />
      <Route path="/home" element={<RequireAuth><HomePage /></RequireAuth>} />
      <Route path="/pos" element={<RequireAuth perm="pos"><FloorPage /></RequireAuth>} />
      <Route path="/pos/order/:id" element={<RequireAuth perm="pos"><OrderPage /></RequireAuth>} />
      <Route path="/pos/quick" element={<RequireAuth perm="pos"><QuickSalePage /></RequireAuth>} />
      <Route path="/kds" element={<RequireAuth perm="kds"><KdsPage /></RequireAuth>} />
      <Route path="/queue" element={<RequireAuth perm="kds"><RequireFeature feature="queue"><QueuePage /></RequireFeature></RequireAuth>} />
      <Route path="/display" element={<RequireAuth perm="pos"><RequireFeature feature="queue"><DisplayPage /></RequireFeature></RequireAuth>} />
      <Route path="/admin" element={<RequireAuth><AdminLayout /></RequireAuth>}>
        <Route index element={<Dashboard />} />
        <Route path="orders" element={<RequireAuth perm="pos"><OrdersPage /></RequireAuth>} />
        <Route path="shifts" element={<RequireAuth perm="shift.manage"><ShiftsPage /></RequireAuth>} />
        <Route path="menu" element={<RequireAuth perm="menu.manage"><MenuPage /></RequireAuth>} />
        <Route path="tables" element={<RequireAuth perm="tables.manage"><TablesPage /></RequireAuth>} />
        <Route path="channels" element={<RequireAuth perm="settings.manage"><ChannelsPage /></RequireAuth>} />
        <Route path="users" element={<RequireAuth perm="users.manage"><UsersPage /></RequireAuth>} />
        <Route path="settings" element={<RequireAuth perm="settings.manage"><SettingsPage /></RequireAuth>} />
        <Route path="billing" element={<RequireAuth perm="billing.manage"><BillingPage /></RequireAuth>} />
        <Route path="stock" element={<RequireAuth perm="stock.manage"><RequireFeature feature="stock"><StockPage /></RequireFeature></RequireAuth>} />
        <Route path="recipes" element={<RequireAuth perm="stock.manage"><RequireFeature feature="stock"><RecipesPage /></RequireFeature></RequireAuth>} />
        <Route path="reports" element={<RequireAuth perm="reports.view"><ReportsPage /></RequireAuth>} />
        <Route path="expenses" element={<RequireAuth perm="reports.view"><ExpensesPage /></RequireAuth>} />
        <Route path="customers" element={<RequireAuth perm="pos"><CustomersPage /></RequireAuth>} />
        <Route path="branches" element={<RequireAuth perm="settings.manage"><BranchesPage /></RequireAuth>} />
        <Route path="areas" element={<RequireAuth perm="settings.manage"><AreasPage /></RequireAuth>} />
        <Route path="promotions" element={<RequireAuth perm="menu.manage"><RequireFeature feature="promotions"><PromotionsPage /></RequireFeature></RequireAuth>} />
        <Route path="timeclock" element={<RequireAuth perm="users.manage"><RequireFeature feature="timeclock"><TimeClockPage /></RequireFeature></RequireAuth>} />
        <Route path="guide" element={<GuidePage />} />
        <Route path="queue-desk" element={<RequireAuth perm="pos"><RequireFeature feature="queue"><QueueDeskPage /></RequireFeature></RequireAuth>} />
      </Route>
      <Route path="*" element={<Navigate to="/home" replace />} />
    </Routes>
  );
}
