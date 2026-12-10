import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, useIsRestoring } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";
import { BrowserRouter } from "react-router";
import { App } from "./App";
import { APP_BASE, TENANT_SLUG } from "./lib/tenant";
import { startOutboxSync } from "./lib/outbox";
import { CACHE_KEY } from "./lib/cache";
import { installBusyButtons } from "./lib/busy";
import { DialogHost } from "./components/Dialogs";
import { ApprovalHost } from "./components/ApprovalHost";
import "./index.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: true,
      // kept so the persisted copy below can serve the POS while offline
      gcTime: 7 * 24 * 60 * 60 * 1000,
    },
  },
});

// What the POS needs to keep selling without a network. Everything else refetches.
const OFFLINE_KEYS = new Set(["menu", "channels", "settings", "floor", "me", "public-tenant", "shift"]);

function safeStorage() {
  try {
    localStorage.setItem("__probe", "1");
    localStorage.removeItem("__probe");
    return localStorage;
  } catch {
    return undefined;
  }
}

const persister = createSyncStoragePersister({
  storage: safeStorage(),
  key: CACHE_KEY,
  throttleTime: 2000,
});

if (TENANT_SLUG) startOutboxSync();
installBusyButtons(queryClient);

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // offline support is a bonus; the app works without it
    });
  });
}

// Until the saved cache is back, every query looks empty and idle: the sign-in guards would
// send a signed-in user to the login page for a moment on every reload. Wait for it first.
function AfterRestore({ children }: { children: ReactNode }) {
  return useIsRestoring() ? null : <>{children}</>;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister,
        maxAge: 7 * 24 * 60 * 60 * 1000,
        buster: "v1",
        dehydrateOptions: {
          shouldDehydrateQuery: (q) => q.state.status === "success" && OFFLINE_KEYS.has(String(q.queryKey[0])),
        },
      }}
    >
      <AfterRestore>
        <BrowserRouter basename={APP_BASE || undefined}>
          <App />
          <DialogHost />
          <ApprovalHost />
        </BrowserRouter>
      </AfterRestore>
    </PersistQueryClientProvider>
  </StrictMode>,
);
