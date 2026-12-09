import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { api } from "../../lib/api";
import { useRealtime } from "../../lib/realtime";
import { useOnline } from "../../lib/online";
import { useChannels, useCurrentShift, useFloor, useTodayOrders } from "../../lib/queries";
import { baht, CHANNEL_LABEL, minutesAgo } from "../../lib/format";
import type { Channel, DiningTable } from "../../lib/types";
import { Button, cx, ErrorText, Field, Input, Modal } from "../../components/ui";
import { OpenShiftModal } from "../../components/ShiftModals";
import { PosHeader } from "./PosHeader";
import { useCan } from "../../lib/auth";
import { t } from "../../lib/i18n";
import { DeliveryLogo, deliveryBrand } from "../../components/DeliveryLogo";

export function FloorPage() {
  const connected = useRealtime();
  const online = useOnline();
  const navigate = useNavigate();
  const can = useCan();
  const canPay = can("order.pay");
  const floor = useFloor();
  const { data: channels } = useChannels();
  const { data: openOrders } = useTodayOrders("open");
  const { data: shift, isLoading: shiftLoading } = useCurrentShift();
  const [zone, setZone] = useState<string | "all">("all");
  const [shiftModal, setShiftModal] = useState(false);
  const [newFor, setNewFor] = useState<Channel | null>(null);
  const [bills, setBills] = useState<DiningTable | null>(null);

  const dineIn = channels?.find((c) => c.type === "dine_in" && c.active);
  const delivery = channels?.filter((c) => c.active && c.type === "delivery") ?? [];
  const channelOf = (id: string) => channels?.find((c) => c.id === id);
  const create = useMutation({
    mutationFn: (body: { channelId: string; tableId?: string; customerName?: string; externalRef?: string }) =>
      api.post<{ id: string }>("/orders", body),
    onSuccess: (r) => navigate(`/pos/order/${r.id}`),
  });

  const tables = (floor.data?.tables ?? []).filter((it) => it.active && (zone === "all" || it.zoneId === zone));
  const nonTableOrders = openOrders?.filter((o) => !o.tableId) ?? [];

  return (
    <div className="flex h-full flex-col">
      <PosHeader connected={connected}>
        <h1 className="truncate whitespace-nowrap font-semibold">{t("โต๊ะ / ออเดอร์")}</h1>
      </PosHeader>

      {!online && (
        <div className="flex flex-wrap items-center justify-center gap-3 bg-danger/15 px-4 py-2 text-sm">
          {t("ออฟไลน์ — บิลโต๊ะแก้ไขไม่ได้จนกว่าเน็ตจะกลับมา ใช้ “ขายด่วน” เพื่อขายต่อได้")}
          <Button size="sm" onClick={() => navigate("/pos/quick")}>
            {t("ไปขายด่วน")}
          </Button>
        </div>
      )}
      {online && canPay && !shiftLoading && !shift && (
        <div className="flex items-center justify-center gap-3 bg-warn/15 px-4 py-2 text-sm">
          {t("ยังไม่ได้เปิดกะ — ต้องเปิดกะก่อนรับชำระเงิน")}
          <Button size="sm" onClick={() => setShiftModal(true)}>
            {t("เปิดกะ")}
          </Button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <section className="min-h-0 flex-1 overflow-auto p-4">
          <div className="mb-3 flex gap-2 overflow-x-auto">
            <Tab active={zone === "all"} onClick={() => setZone("all")}>
              {t("ทั้งหมด")}
            </Tab>
            {floor.data?.zones.map((z) => (
              <Tab key={z.id} active={zone === z.id} onClick={() => setZone(z.id)}>
                {z.name}
              </Tab>
            ))}
          </div>
          {/* a one-line legend: new staff learn the colours without asking */}
          <p className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
            <span className="flex items-center gap-1.5">
              <span className="h-4 w-4 rounded border-2 border-line bg-surface" /> {t("ว่าง — แตะเพื่อเปิดโต๊ะ")}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-4 w-4 rounded bg-brand" /> {t("มีลูกค้า — แตะเพื่อสั่งเพิ่ม/เก็บเงิน")}
            </span>
          </p>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2 sm:grid-cols-[repeat(auto-fill,minmax(120px,1fr))] sm:gap-3">
            {tables.map((it) => {
              const o = it.openOrder;
              return (
                <button
                  key={it.id}
                  disabled={create.isPending}
                  onClick={() =>
                    (it.openOrders?.length ?? 0) > 1 ? setBills(it) : o ? navigate(`/pos/order/${o.id}`) : dineIn && create.mutate({ channelId: dineIn.id, tableId: it.id })
                  }
                  className={cx(
                    "flex aspect-square flex-col items-center justify-center rounded-2xl border-2 p-2 transition",
                    o ? "border-brand bg-brand text-brand-fg" : "border-line bg-surface hover:border-brand",
                  )}
                >
                  <span className="text-2xl font-bold">{it.name}</span>
                  {o ? (
                    <>
                      <span className="tabular-nums">{baht((it.openOrders ?? [o]).reduce((s, b) => s + b.total, 0))}</span>
                      {(it.openOrders?.length ?? 0) > 1 && <span className="text-xs font-semibold">{t("{0} บิล", it.openOrders.length)}</span>}
                      <span className="text-xs opacity-80">{minutesAgo(o.createdAt)}{" "}{t("นาที")}</span>
                      {o.pendingQr > 0 && <span className="mt-1 animate-pulse rounded-full bg-warn px-2 text-xs font-semibold text-black">{t("QR รอยืนยัน {0}", o.pendingQr)}</span>}
                    </>
                  ) : (
                    <span className="text-xs text-muted">{it.seats}{" "}{t("ที่นั่ง")}</span>
                  )}
                </button>
              );
            })}
          </div>
          <ErrorText error={create.error} />
        </section>

        <aside className="order-first w-full shrink-0 border-b border-line bg-surface p-3 lg:order-none lg:w-80 lg:border-b-0 lg:border-l lg:p-4">
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-1">
            {channels
              ?.filter((c) => c.active && c.type === "takeaway")
              .map((c) => (
                <BigAction key={c.id} icon="🛍️" title={c.name} hint={t("สั่งแล้วรอรับ / ห่อกลับ")} onClick={() => create.mutate({ channelId: c.id })} />
              ))}
            {canPay && <BigAction icon="⚡" title={t("ขายด่วน")} hint={t("ขายหน้าเคาน์เตอร์ · เน็ตหลุดก็ขายได้")} onClick={() => navigate("/pos/quick")} secondary />}
          </div>
          {!!delivery.length && (
            <>
              <h2 className="mb-2 mt-4 text-sm font-semibold text-muted">{t("🛵 ออเดอร์เดลิเวอรี")}</h2>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-1">
                {delivery.map((c) => {
                  const brand = deliveryBrand(c.name);
                  return (
                    <button
                      key={c.id}
                      onClick={() => setNewFor(c)}
                      className="flex h-14 items-center gap-2 rounded-xl border-2 bg-surface px-3 text-left font-semibold transition hover:brightness-95"
                      style={brand ? { borderColor: brand.bg } : undefined}
                    >
                      <DeliveryLogo name={c.name} className="h-8 w-8" />
                      <span className="min-w-0 truncate">{c.name}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
          <h2 className={cx("mb-2 mt-5 font-semibold", !nonTableOrders.length && "hidden lg:block")}>{t("ออเดอร์ที่ยังไม่ปิด (ไม่มีโต๊ะ)")}</h2>
          <ul className={cx("space-y-2", !nonTableOrders.length && "hidden lg:block")}>
            {nonTableOrders.map((o) => {
              const ch = channelOf(o.channelId);
              return (
                <li key={o.id}>
                  <button onClick={() => navigate(`/pos/order/${o.id}`)} className="flex w-full items-center gap-3 rounded-lg border border-line p-3 text-left hover:border-brand">
                    {o.channelType === "delivery" && <DeliveryLogo name={ch?.name ?? ""} className="h-8 w-8" />}
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold">#{o.orderNo}</span> {o.customerName}
                      <span className="block truncate text-xs text-muted">
                        {ch?.name ?? CHANNEL_LABEL[o.channelType]}
                        {o.externalRef && ` · ${o.externalRef}`}
                        {" · "}
                        {minutesAgo(o.createdAt)} {t("นาที")}
                      </span>
                    </span>
                    <span className="tabular-nums">{baht(o.total)}</span>
                  </button>
                </li>
              );
            })}
            {nonTableOrders.length === 0 && <li className="text-sm text-muted">{t("ไม่มี")}</li>}
          </ul>
        </aside>
      </div>

      <OpenShiftModal open={shiftModal} onClose={() => setShiftModal(false)} />
      {bills && (
        <Modal open onClose={() => setBills(null)} title={t("โต๊ะ {0} — เลือกบิล", bills.name)}>
          <ul className="space-y-2">
            {bills.openOrders.map((b) => (
              <li key={b.id}>
                <button onClick={() => navigate(`/pos/order/${b.id}`)} className="flex w-full items-center justify-between rounded-lg border border-line p-3 text-left hover:border-brand">
                  <span className="font-semibold">#{b.orderNo}</span>
                  <span className="tabular-nums">{baht(b.total)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      )}
      {newFor && (
        <DeliveryOrderModal
          channel={newFor}
          pending={create.isPending}
          onClose={() => setNewFor(null)}
          onCreate={(customerName, externalRef) => create.mutate({ channelId: newFor.id, customerName, externalRef })}
        />
      )}
    </div>
  );
}

/** A large, labelled action tile: what it is in big text, when to use it underneath. */
function BigAction({ icon, title, hint, onClick, secondary }: { icon: string; title: string; hint: string; onClick: () => void; secondary?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={cx(
        "flex min-h-16 items-center gap-3 rounded-xl px-3 py-2 text-left transition active:scale-[.98]",
        secondary ? "border-2 border-line bg-surface hover:border-brand" : "bg-brand text-brand-fg hover:brightness-110",
      )}
    >
      <span className="text-2xl" aria-hidden>
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-lg font-bold leading-tight">{title}</span>
        <span className={cx("block text-xs leading-tight", secondary ? "text-muted" : "opacity-85")}>{hint}</span>
      </span>
    </button>
  );
}

function Tab({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={cx("h-10 shrink-0 rounded-full px-4", active ? "bg-fg text-bg" : "bg-surface border border-line")}>
      {children}
    </button>
  );
}

function DeliveryOrderModal({
  channel,
  pending,
  onClose,
  onCreate,
}: {
  channel: Channel;
  pending: boolean;
  onClose: () => void;
  onCreate: (customerName?: string, externalRef?: string) => void;
}) {
  const [name, setName] = useState("");
  const [ref, setRef] = useState("");
  const brand = deliveryBrand(channel.name);
  return (
    <Modal open onClose={onClose} title={t("ออเดอร์ {0}", channel.name)}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onCreate(name.trim() || undefined, ref.trim() || undefined);
        }}
      >
        {/* the app's order number comes first: it's what the rider asks for and what reconciliation matches on */}
        <Field label={t("เลขออเดอร์จากแอป")} hint={t("ใช้กระทบยอดกับแอปภายหลัง — พิมพ์เฉพาะตัวท้ายก็ได้")}>
          <Input value={ref} onChange={(e) => setRef(e.target.value)} autoFocus maxLength={100} inputMode="text" className="h-12 text-lg font-semibold tracking-wide" placeholder={t("เช่น 1234")} />
        </Field>
        <Field label={t("ชื่อลูกค้า / ไรเดอร์ (ไม่บังคับ)")}>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
        </Field>
        {(channel.priceMarkup || Object.keys(channel.prices ?? {}).length > 0) && (
          <p className="rounded-lg bg-surface-2 p-2 text-sm text-muted">{t("💡 บิลนี้ใช้ราคาบน {0} อัตโนมัติ", channel.name)}</p>
        )}
        <Button type="submit" size="lg" className="w-full" loading={pending} style={brand ? { background: brand.bg, color: brand.fg } : undefined}>
          {t("สร้างออเดอร์แล้วเลือกเมนู →")}
        </Button>
      </form>
    </Modal>
  );
}
