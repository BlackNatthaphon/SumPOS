import { useSyncExternalStore } from "react";

// navigator.onLine only knows about the local link; a failed fetch tells us the server is
// unreachable even when Wi-Fi is up. Either signal flips us offline.
let serverReachable = true;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function reportServerReachable(ok: boolean) {
  if (ok !== serverReachable) {
    serverReachable = ok;
    emit();
  }
}

export const isOnline = () => navigator.onLine && serverReachable;

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onChange = () => {
    // coming back online: assume reachable until a request proves otherwise
    if (navigator.onLine) serverReachable = true;
    cb();
  };
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

export const onOnlineChange = subscribe;

export function useOnline() {
  return useSyncExternalStore(subscribe, isOnline, () => true);
}
