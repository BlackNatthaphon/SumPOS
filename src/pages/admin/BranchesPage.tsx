import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { t } from "../../lib/i18n";
import type { Branch } from "../../lib/types";
import { useBranches } from "../../components/BranchSwitch";
import { Badge, Button, ErrorText, Field, Input, Modal, PageHeader } from "../../components/ui";

export function BranchesPage() {
  const { data } = useBranches();
  const [edit, setEdit] = useState<Branch | "new" | null>(null);
  return (
    <>
      <PageHeader title={t("สาขา")} actions={<Button onClick={() => setEdit("new")}>{t("เพิ่มสาขา")}</Button>} />
      <p className="mb-4 text-sm text-muted">{t("แต่ละสาขามีโต๊ะ กะ สต็อก และรายงานแยกกัน เมนูและพนักงานใช้ร่วมกันทุกสาขา")}</p>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {data?.branches.map((b) => (
          <li key={b.id}>
            <button onClick={() => setEdit(b)} className="flex w-full items-center justify-between gap-3 p-3 text-left hover:bg-surface-2">
              <span className="min-w-0">
                <span className="font-medium">{b.name}</span> {b.id === data.currentId && <Badge tone="brand">{t("กำลังใช้งาน")}</Badge>}{" "}
                {!b.active && <Badge tone="danger">{t("ปิด")}</Badge>}
                {b.address && <span className="block truncate text-sm text-muted">{b.address}</span>}
              </span>
              <span className="shrink-0 text-sm text-muted">{b.phone}</span>
            </button>
          </li>
        ))}
      </ul>
      {edit && <BranchForm branch={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function BranchForm({ branch, onClose }: { branch: Branch | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    name: branch?.name ?? "",
    address: branch?.address ?? "",
    phone: branch?.phone ?? "",
    taxBranchCode: branch?.taxBranchCode ?? "",
    active: branch?.active ?? true,
  });
  const m = useMutation({
    mutationFn: () => {
      const code = f.taxBranchCode.trim();
      const body = {
        name: f.name,
        address: f.address.trim() || null,
        phone: f.phone.trim() || null,
        taxBranchCode: code && code !== "00000" ? code.padStart(5, "0") : null,
        active: f.active,
      };
      return branch ? api.put(`/branches/${branch.id}`, body) : api.post("/branches", body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["branches"] });
      onClose();
    },
  });
  return (
    <Modal open onClose={onClose} title={branch ? t("แก้ไขสาขา") : t("เพิ่มสาขา")}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <Field label={t("ชื่อสาขา")}>
          <Input required autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label={t("ที่อยู่")}>
          <Input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />
        </Field>
        <Field label={t("เบอร์โทร")}>
          <Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </Field>
        <Field label={t("รหัสสาขาตามกรมสรรพากร")} hint={t("เว้นว่าง = สำนักงานใหญ่ (00000) — ใช้บนใบกำกับภาษี")}>
          <Input inputMode="numeric" maxLength={5} placeholder="00001" value={f.taxBranchCode} onChange={(e) => setF({ ...f, taxBranchCode: e.target.value.replace(/\D/g, "") })} />
        </Field>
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
