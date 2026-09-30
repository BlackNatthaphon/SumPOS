import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { useFloor } from "../../lib/queries";
import { TableQr } from "./TableQr";
import type { DiningTable, Zone } from "../../lib/types";
import { Button, Card, ErrorText, Field, Input, Modal, PageHeader, Select } from "../../components/ui";
import { t } from "../../lib/i18n";
import { confirmThen } from "../../components/Dialogs";

export function TablesPage() {
  const { data } = useFloor();
  const [editTable, setEditTable] = useState<DiningTable | "new" | null>(null);
  const [editZone, setEditZone] = useState<Zone | "new" | null>(null);
  const zones = data?.zones ?? [];
  const groups = [...zones.map((z) => ({ zone: z as Zone | null, id: z.id })), { zone: null, id: "none" }];

  return (
    <>
      <PageHeader
        title={t("โต๊ะ")}
        actions={
          <>
            <Button variant="secondary" onClick={() => setEditZone("new")}>
              {t("เพิ่มโซน")}
            </Button>
            <Button onClick={() => setEditTable("new")}>{t("เพิ่มโต๊ะ")}</Button>
          </>
        }
      />
      <div className="space-y-4">
        {groups.map(({ zone, id }) => {
          const tables = data?.tables.filter((it) => (it.zoneId ?? "none") === id) ?? [];
          if (!zone && !tables.length) return null;
          return (
            <Card key={id}>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-semibold">{zone?.name ?? t("ไม่ระบุโซน")}</h2>
                {zone && (
                  <Button size="sm" variant="ghost" onClick={() => setEditZone(zone)}>
                    {t("แก้ไขโซน")}
                  </Button>
                )}
              </div>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2">
                {tables.map((it) => (
                  <button key={it.id} onClick={() => setEditTable(it)} className={`rounded-xl border border-line p-3 text-center hover:border-brand ${it.active ? "" : "opacity-50"}`}>
                    <div className="text-lg font-bold">{it.name}</div>
                    <div className="text-xs text-muted">{it.seats}{" "}{t("ที่นั่ง")}</div>
                  </button>
                ))}
              </div>
            </Card>
          );
        })}
      </div>
      {editTable && <TableForm table={editTable === "new" ? null : editTable} zones={zones} onClose={() => setEditTable(null)} />}
      {editZone && <ZoneForm zone={editZone === "new" ? null : editZone} onClose={() => setEditZone(null)} />}
    </>
  );
}

function useFloorMutation(onDone: () => void) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ method, path, body }: { method: "post" | "put" | "del"; path: string; body?: unknown }) =>
      method === "del" ? api.del(path) : api[method](path, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["floor"] });
      onDone();
    },
  });
}

function TableForm({ table, zones, onClose }: { table: DiningTable | null; zones: Zone[]; onClose: () => void }) {
  const m = useFloorMutation(onClose);
  const [f, setF] = useState({ name: table?.name ?? "", zoneId: table?.zoneId ?? zones[0]?.id ?? "", seats: table?.seats ?? 4, sort: table?.sort ?? 0, active: table?.active ?? true });
  return (
    <Modal open onClose={onClose} title={table ? t("โต๊ะ {0}", table.name) : t("เพิ่มโต๊ะ")}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate({ method: table ? "put" : "post", path: table ? `/floor/tables/${table.id}` : "/floor/tables", body: { ...f, zoneId: f.zoneId || null } });
        }}
      >
        <Field label={t("ชื่อ/เลขโต๊ะ")}>
          <Input required autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label={t("โซน")}>
          <Select value={f.zoneId} onChange={(e) => setF({ ...f, zoneId: e.target.value })}>
            <option value="">{t("— ไม่ระบุ —")}</option>
            {zones.map((z) => (
              <option key={z.id} value={z.id}>
                {z.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("จำนวนที่นั่ง")}>
            <Input type="number" min={1} value={f.seats} onChange={(e) => setF({ ...f, seats: Number(e.target.value) })} />
          </Field>
          <Field label={t("ลำดับ")}>
            <Input type="number" value={f.sort} onChange={(e) => setF({ ...f, sort: Number(e.target.value) })} />
          </Field>
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-4 w-4 accent-brand" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
          {t("เปิดใช้งาน")}
        </label>
        {table && (
          <div className="rounded-lg border border-line p-3">
            <div className="mb-2 text-sm font-medium">{t("QR สั่งอาหารที่โต๊ะ")}</div>
            <TableQr table={table} />
          </div>
        )}
        <ErrorText error={m.error} />
        <div className="flex gap-2">
          {table && (
            <Button type="button" variant="ghost" className="text-danger" onClick={() => confirmThen(t("ลบโต๊ะนี้?"), () => m.mutate({ method: "del", path: `/floor/tables/${table.id}` }), { danger: true })}>
              {t("ลบ")}
            </Button>
          )}
          <Button type="submit" className="flex-1" loading={m.isPending}>
            {t("บันทึก")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function ZoneForm({ zone, onClose }: { zone: Zone | null; onClose: () => void }) {
  const m = useFloorMutation(onClose);
  const [name, setName] = useState(zone?.name ?? "");
  const [sort, setSort] = useState(zone?.sort ?? 0);
  return (
    <Modal open onClose={onClose} title={zone ? t("แก้ไขโซน") : t("เพิ่มโซน")}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate({ method: zone ? "put" : "post", path: zone ? `/floor/zones/${zone.id}` : "/floor/zones", body: { name, sort } });
        }}
      >
        <Field label={t("ชื่อโซน (เช่น ในร้าน, ระเบียง)")}>
          <Input required autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label={t("ลำดับ")}>
          <Input type="number" value={sort} onChange={(e) => setSort(Number(e.target.value))} />
        </Field>
        <ErrorText error={m.error} />
        <div className="flex gap-2">
          {zone && (
            <Button type="button" variant="ghost" className="text-danger" onClick={() => confirmThen(t("ลบโซนนี้? (โต๊ะจะไม่ถูกลบ)"), () => m.mutate({ method: "del", path: `/floor/zones/${zone.id}` }), { danger: true })}>
              {t("ลบ")}
            </Button>
          )}
          <Button type="submit" className="flex-1" loading={m.isPending}>
            {t("บันทึก")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
