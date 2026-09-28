import { useEffect } from "react";
import { Navigate, Route, Routes } from "react-router";
import { FullPageSpinner, RequireAuth, useTenant } from "./lib/auth";
import { applyTheme } from "./lib/theme";
import { Landing } from "./pages/platform/Landing";
import { Login } from "./pages/Login";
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
import { KdsPage } from "./pages/kds/KdsPage";

export function App() {
  const { data: tenant, isLoading, error } = useTenant();

  useEffect(() => {
    if (tenant) {
      applyTheme({ primaryColor: tenant.primaryColor, themeMode: tenant.themeMode, title: tenant.shopName, iconUrl: tenant.logoUrl });
    } else if (tenant === null) {
      applyTheme({ themeMode: "system", title: "POS Cloud — ระบบ POS ร้านอาหาร" });
    }
  }, [tenant]);

  if (isLoading) return <FullPageSpinner />;
  if (error) return <div className="p-10 text-center">{error.message}</div>;

  // Platform (root domain): marketing + signup. Super-admin comes in Phase 4.
  if (!tenant) {
    return (
      <Routes>
        <Route path="*" element={<Landing />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/pos" element={<RequireAuth perm="pos"><FloorPage /></RequireAuth>} />
      <Route path="/pos/order/:id" element={<RequireAuth perm="pos"><OrderPage /></RequireAuth>} />
      <Route path="/kds" element={<RequireAuth perm="kds"><KdsPage /></RequireAuth>} />
      <Route path="/admin" element={<RequireAuth><AdminLayout /></RequireAuth>}>
        <Route index element={<Dashboard />} />
        <Route path="orders" element={<RequireAuth perm="pos"><OrdersPage /></RequireAuth>} />
        <Route path="shifts" element={<RequireAuth perm="shift.manage"><ShiftsPage /></RequireAuth>} />
        <Route path="menu" element={<RequireAuth perm="menu.manage"><MenuPage /></RequireAuth>} />
        <Route path="tables" element={<RequireAuth perm="tables.manage"><TablesPage /></RequireAuth>} />
        <Route path="channels" element={<RequireAuth perm="settings.manage"><ChannelsPage /></RequireAuth>} />
        <Route path="users" element={<RequireAuth perm="users.manage"><UsersPage /></RequireAuth>} />
        <Route path="settings" element={<RequireAuth perm="settings.manage"><SettingsPage /></RequireAuth>} />
      </Route>
      <Route path="*" element={<Navigate to="/admin" replace />} />
    </Routes>
  );
}
