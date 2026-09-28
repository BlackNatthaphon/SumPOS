import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import type { Channel, DiningTable, Menu, Order, OrderSummary, Settings, Shift, Zone } from "./types";

export const useMenu = () => useQuery({ queryKey: ["menu"], queryFn: () => api.get<Menu>("/menu") });

export const useFloor = () =>
  useQuery({ queryKey: ["floor"], queryFn: () => api.get<{ zones: Zone[]; tables: DiningTable[] }>("/floor") });

export const useChannels = () =>
  useQuery({ queryKey: ["channels"], queryFn: () => api.get<{ channels: Channel[] }>("/channels").then((r) => r.channels) });

export const useSettings = () =>
  useQuery({ queryKey: ["settings"], queryFn: () => api.get<{ settings: Settings }>("/settings").then((r) => r.settings) });

export const useOrder = (id: string | undefined) =>
  useQuery({
    queryKey: ["order", id],
    queryFn: () => api.get<{ order: Order }>(`/orders/${id}`).then((r) => r.order),
    enabled: !!id,
  });

export const useTodayOrders = (status?: "open") =>
  useQuery({
    queryKey: ["orders", status ?? "today"],
    queryFn: () => api.get<{ orders: OrderSummary[] }>(`/orders${status ? `?status=${status}` : ""}`).then((r) => r.orders),
  });

export const useCurrentShift = (enabled = true) =>
  useQuery({
    queryKey: ["shift", "current"],
    queryFn: () => api.get<{ shift: Shift | null }>("/shifts/current").then((r) => r.shift),
    enabled,
  });
