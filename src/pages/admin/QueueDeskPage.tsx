import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { fmtTime, minutesAgo } from "../../lib/format";
import { printNode } from "../../lib/print";
import { useQrDataUrl } from "../../components/LineJoinQr";
import { useTenant } from "../../lib/auth";
import { Badge, Button, Card, cx, Empty, ErrorText, Field, Input, Modal, PageHeader } from "../../components/ui";
import { t } from "../../lib/i18n";

type Entry = {
  id: string;
  queueNo: string;
  name: string;
  phone: string | null;
  partySize: number;
  status: "waiting" | "called" | "seated" | "cancelled";
  lineLinked: boolean;
  createdAt: number;
  calledAt: number | null;
};

/** Staff side of the walk-in queue: who is waiting, call the next party, seat or cancel. */
export function QueueDeskPage() {
  const qc = useQueryClient();
  const { data: tenant } = useTenant();
  const { data } = useQuery({ queryKey: ["queue-desk"], queryFn: () => api.get<{ entries: Entry[]; joinUrl: string; open: boolean }>("/queue"), refetchInterval: 10_000 });
  const toggle = useMutation({
    mutationFn: (open: boolean) => api.post("/queue/open", { open }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["queue-desk"] });
      qc.invalidateQueries({ queryKey: ["settings"] });
    },
  });
  const [adding, setAdding] = useState(false);
  const act = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "call" | "seat" | "cancel" }) => api.post(`/queue/${id}/${action}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["queue-desk"] }),
  });
  const qr = useQrDataUrl(data?.joinUrl ?? null, 400);
  const waiting = data?.entries.filter((e) => e.status === "waiting") ?? [];
  const called = data?.entries.filter((e) => e.status === "called") ?? [];
  const done = data?.entries.filter((e) => e.status === "seated" || e.status === "cancelled") ?? [];

  const printSign = () =>
    qr &&
    printNode(
      <div className="print-area mx-auto w-[80mm] bg-white p-4 text-center text-black">
        <div className="text-[18px] font-bold">{tenant?.shopName}</div>
        <div className="mt-1 text-[16px] font-bold">{t("สแกนรับบัตรคิว")}</div>
        <img src={qr} alt="" className="mx-auto my-3 w-[60mm]" />
        <div className="text-[13px]">{t("รอที่ไหนก็ได้ หน้าจอจะแจ้งเมื่อถึงคิว")}</div>
      </div>,
    );

  const Row = ({ e }: { e: Entry }) => (
    <li className="flex flex-wrap items-center justify-between gap-3 p-3">
      <div className="flex items-center gap-3">
        <span className="text-2xl font-bold tabular-nums">{e.queueNo}</span>
        <span>
          <span className="font-medium">{e.name}</span> · {t("{0} ท่าน", e.partySize)}
          <span className="block text-xs text-muted">
            {t("รอ {0} นาที", minutesAgo(e.createdAt))}
            {e.phone && ` · ${e.phone}`}
            {e.lineLinked && " · LINE ✓"}
            {e.calledAt && ` · ${t("เรียกเมื่อ {0}", fmtTime(e.calledAt))}`}
          </span>
        </span>
      </div>
      <div className="flex gap-2">
        {e.status === "waiting" && (
          <Button size="sm" onClick={() => act.mutate({ id: e.id, action: "call" })}>
            {t("เรียกคิว")}
          </Button>
        )}
        {e.status === "called" && (
          <Button size="sm" variant="secondary" onClick={() => act.mutate({ id: e.id, action: "call" })}>
            {t("เรียกซ้ำ")}
          </Button>
        )}
        <Button size="sm" variant="secondary" onClick={() => act.mutate({ id: e.id, action: "seat" })}>
          {t("ได้โต๊ะแล้ว")}
        </Button>
        <Button size="sm" variant="ghost" className="text-danger" onClick={() => act.mutate({ id: e.id, action: "cancel" })}>
          {t("ยกเลิก")}
        </Button>
      </div>
    </li>
  );

  return (
    <>
      <PageHeader
        title={t("คิวหน้าร้าน")}
        actions={
          <>
            <Button variant="secondary" onClick={printSign} disabled={!qr}>
              {t("พิมพ์ป้าย QR รับคิว")}
            </Button>
            <Button onClick={() => setAdding(true)}>{t("เพิ่มคิว")}</Button>
          </>
        }
      />
      {data && (
        <div className={cx("mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4", data.open ? "border-ok/40 bg-ok/10" : "border-line bg-surface-2")}>
          <div>
            <div className="font-semibold">{data.open ? t("🟢 เปิดรับบัตรคิวอยู่") : t("⚪ ปิดรับบัตรคิว")}</div>
            <div className="text-sm text-muted">
              {data.open ? t("ลูกค้าสแกน QR รับบัตรคิวเองได้") : t("ลูกค้ารับคิวใหม่ไม่ได้ — คนที่รออยู่ยังเห็นคิวของตัวเองตามปกติ")}
            </div>
          </div>
          <Button variant={data.open ? "secondary" : "primary"} loading={toggle.isPending} onClick={() => toggle.mutate(!data.open)}>
            {data.open ? t("ปิดรับคิว") : t("เปิดรับคิว")}
          </Button>
        </div>
      )}
      <p className="mb-4 text-sm text-muted">{t("ลูกค้าสแกน QR รับบัตรคิวเอง แล้วไปรอที่ไหนก็ได้ — กด “เรียกคิว” แล้วหน้าจอลูกค้าจะเด้ง (และแจ้งทาง LINE ถ้าเชื่อมไว้)")}</p>
      <ErrorText error={act.error} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="p-0">
          <h2 className="border-b border-line p-3 font-semibold">
            {t("รอคิว")} <Badge tone="warn">{waiting.length}</Badge>
          </h2>
          {waiting.length ? <ul className="divide-y divide-line">{waiting.map((e) => <Row key={e.id} e={e} />)}</ul> : <div className="p-4"><Empty>{t("ไม่มีคิวรอ")}</Empty></div>}
        </Card>
        <Card className="p-0">
          <h2 className="border-b border-line p-3 font-semibold">
            {t("เรียกแล้ว")} <Badge tone="ok">{called.length}</Badge>
          </h2>
          {called.length ? <ul className="divide-y divide-line">{called.map((e) => <Row key={e.id} e={e} />)}</ul> : <p className="p-4 text-sm text-muted">—</p>}
        </Card>
      </div>
      {done.length > 0 && (
        <p className="mt-4 text-sm text-muted">
          {t("วันนี้ได้โต๊ะแล้ว {0} · ยกเลิก {1}", done.filter((e) => e.status === "seated").length, done.filter((e) => e.status === "cancelled").length)}
        </p>
      )}
      {adding && <AddWalkIn onClose={() => setAdding(false)} />}
    </>
  );
}

function AddWalkIn({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [size, setSize] = useState("2");
  const m = useMutation({
    mutationFn: () => api.post<{ queueNo: string }>("/queue", { name, partySize: Math.max(1, Number(size) || 1), phone: null }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["queue-desk"] }),
  });
  return (
    <Modal open onClose={onClose} title={t("เพิ่มคิว (ลูกค้าไม่มีมือถือ)")}>
      {m.data ? (
        <div className="space-y-4 text-center">
          <div className="text-6xl font-black">{m.data.queueNo}</div>
          <Button className="w-full" onClick={onClose}>
            {t("เสร็จสิ้น")}
          </Button>
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            m.mutate();
          }}
        >
          <Field label={t("ชื่อ")}>
            <Input required autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label={t("จำนวนคน")}>
            <Input type="number" min={1} max={50} value={size} onChange={(e) => setSize(e.target.value)} className={cx("w-28")} />
          </Field>
          <ErrorText error={m.error} />
          <Button type="submit" className="w-full" loading={m.isPending}>
            {t("ออกบัตรคิว")}
          </Button>
        </form>
      )}
    </Modal>
  );
}
