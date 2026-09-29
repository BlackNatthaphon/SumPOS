import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { useChannels } from "../../lib/queries";
import { CHANNEL_LABEL } from "../../lib/format";
import type { Channel, ChannelType } from "../../lib/types";
import { Badge, Button, ErrorText, Field, Input, Modal, PageHeader, Select } from "../../components/ui";
import { t } from "../../lib/i18n";

export function ChannelsPage() {
  const { data: channels } = useChannels();
  const [edit, setEdit] = useState<Channel | "new" | null>(null);
  return (
    <>
      <PageHeader title={t("ช่องทางขาย")} actions={<Button onClick={() => setEdit("new")}>{t("เพิ่มช่องทาง")}</Button>} />
      <p className="mb-4 text-sm text-muted">{t("ตั้งค่า GP ของแอป Delivery เพื่อให้รายงานคำนวณกำไรสุทธิได้ถูกต้อง")}</p>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {channels?.map((c) => (
          <li key={c.id}>
            <button onClick={() => setEdit(c)} className="flex w-full items-center justify-between p-3 text-left hover:bg-surface-2">
              <span>
                <span className="font-medium">{c.name}</span> <Badge>{CHANNEL_LABEL[c.type]}</Badge> {!c.active && <Badge tone="danger">{t("ปิด")}</Badge>}
              </span>
              {c.type === "delivery" && <span className="text-muted">GP {c.gpRate / 100}%</span>}
            </button>
          </li>
        ))}
      </ul>
      {edit && <ChannelForm channel={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function ChannelForm({ channel, onClose }: { channel: Channel | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    name: channel?.name ?? "",
    type: channel?.type ?? ("delivery" as ChannelType),
    gp: channel ? String(channel.gpRate / 100) : "30",
    sort: channel?.sort ?? 10,
    active: channel?.active ?? true,
  });
  const m = useMutation({
    mutationFn: () => {
      const body = { name: f.name, type: f.type, gpRate: f.type === "delivery" ? Math.round(Number(f.gp || 0) * 100) : 0, sort: f.sort, active: f.active };
      return channel ? api.put(`/channels/${channel.id}`, body) : api.post("/channels", body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["channels"] });
      onClose();
    },
  });
  return (
    <Modal open onClose={onClose} title={channel ? t("แก้ไขช่องทาง") : t("เพิ่มช่องทาง")}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <Field label={t("ชื่อ")}>
          <Input required autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label={t("ประเภท")}>
          <Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as ChannelType })} disabled={!!channel}>
            {Object.entries(CHANNEL_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        {f.type === "delivery" && (
          <Field label="GP (%)">
            <Input type="number" min={0} max={100} step="0.01" value={f.gp} onChange={(e) => setF({ ...f, gp: e.target.value })} />
          </Field>
        )}
        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-4 w-4 accent-brand" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
          {t("เปิดใช้งาน")}
        </label>
        <ErrorText error={m.error} />
        <Button type="submit" className="w-full" loading={m.isPending}>
          {t("บันทึก")}
        </Button>
      </form>
    </Modal>
  );
}
