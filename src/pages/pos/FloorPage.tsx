import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { api } from "../../lib/api";
import { useRealtime } from "../../lib/realtime";
import { useOnline } from "../../lib/online";
import { useChannels, useCurrentShift, useFloor, useTodayOrders } from "../../lib/queries";
import { baht, CHANNEL_LABEL, minutesAgo } from "../../lib/format";
import type { Channel, DiningTable } from "../../lib/types";
import { Badge, Button, cx, ErrorText, Field, Input, Modal } from "../../components/ui";
import { OpenShiftModal } from "../../components/ShiftModals";
import { PosHeader } from "./PosHeader";
import { t } from "../../lib/i18n";

export function FloorPage() {
  const connected = useRealtime();
  const online = useOnline();
  const navigate = useNavigate();
  const floor = useFloor();
  const { data: channels } = useChannels();
  const { data: openOrders } = useTodayOrders("open");
  const { data: shift, isLoading: shiftLoading } = useCurrentShift();
  const [zone, setZone] = useState<string | "all">("all");
  const [shiftModal, setShiftModal] = useState(false);
  const [newFor, setNewFor] = useState<Channel | null>(null);
  const [bills, setBills] = useState<DiningTable | null>(null);

  const dineIn = channels?.find((c) => c.type === "dine_in" && c.active);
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
        <h1 className="font-semibold">{t("โต๊ะ / ออเดอร์")}</h1>
      </PosHeader>

      {!online && (
        <div className="flex flex-wrap items-center justify-center gap-3 bg-danger/15 px-4 py-2 text-sm">
          {t("ออฟไลน์ — บิลโต๊ะแก้ไขไม่ได้จนกว่าเน็ตจะกลับมา ใช้ “ขายด่วน” เพื่อขายต่อได้")}
          <Button size="sm" onClick={() => navigate("/pos/quick")}>
            {t("ไปขายด่วน")}
          </Button>
        </div>
      )}
      {online && !shiftLoading && !shift && (
        <div className="flex items-center justify-center gap-3 bg-warn/15 px-4 py-2 text-sm">
          {t("ยังไม่ได้เปิดกะ — ต้องเปิดกะก่อนรับชำระเงิน")}
          <Button size="sm" onClick={() => setShiftModal(true)}>
            {t("เปิดกะ")}
          </Button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <section className="min-h-0 flex-1 overflow-auto p-4">
          <div className="mb-4 flex gap-2 overflow-x-auto">
            <Tab active={zone === "all"} onClick={() => setZone("all")}>
              {t("ทั้งหมด")}
            </Tab>
            {floor.data?.zones.map((z) => (
              <Tab key={z.id} active={zone === z.id} onClick={() => setZone(z.id)}>
                {z.name}
              </Tab>
            ))}
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-3">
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

        <aside className="w-full shrink-0 border-t border-line bg-surface p-4 lg:w-80 lg:border-l lg:border-t-0">
          <Button size="lg" className="mb-2 w-full" onClick={() => navigate("/pos/quick")}>
            {t("ขายด่วน (หน้าเคาน์เตอร์ / ออฟไลน์ได้)")}
          </Button>
          <div className="grid grid-cols-2 gap-2">
            {channels
              ?.filter((c) => c.active && c.type !== "dine_in")
              .map((c) => (
                <Button
                  key={c.id}
                  variant={c.type === "takeaway" ? "primary" : "secondary"}
                  size="lg"
                  className="text-base"
                  onClick={() => (c.type === "delivery" ? setNewFor(c) : create.mutate({ channelId: c.id }))}
                >
                  {c.name}
                </Button>
              ))}
          </div>
          <h2 className="mb-2 mt-6 font-semibold">{t("ออเดอร์ที่ยังไม่ปิด (ไม่มีโต๊ะ)")}</h2>
          <ul className="space-y-2">
            {nonTableOrders.map((o) => (
              <li key={o.id}>
                <button onClick={() => navigate(`/pos/order/${o.id}`)} className="flex w-full items-center justify-between rounded-lg border border-line p-3 text-left hover:border-brand">
                  <span>
                    <span className="font-semibold">#{o.orderNo}</span> {o.customerName}
                    <span className="ml-2">
                      <Badge>{CHANNEL_LABEL[o.channelType]}</Badge>
                    </span>
                  </span>
                  <span className="tabular-nums">{baht(o.total)}</span>
                </button>
              </li>
            ))}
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
  return (
    <Modal open onClose={onClose} title={t("ออเดอร์ {0}", channel.name)}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onCreate(name.trim() || undefined, ref.trim() || undefined);
        }}
      >
        <Field label={t("ชื่อลูกค้า / ไรเดอร์")}>
          <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={100} />
        </Field>
        <Field label={t("เลขออเดอร์จากแอป")}>
          <Input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={100} />
        </Field>
        <Button type="submit" className="w-full" loading={pending}>
          {t("สร้างออเดอร์")}
        </Button>
      </form>
    </Modal>
  );
}
