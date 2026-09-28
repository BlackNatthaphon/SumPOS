import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ROLE_LABELS } from "../../../shared/permissions";
import { api } from "../../lib/api";
import type { StaffUser } from "../../lib/types";
import { Badge, Button, ErrorText, Field, Input, Modal, PageHeader, Select } from "../../components/ui";

type EditableRole = "owner" | "manager" | "cashier" | "kitchen";
const ROLE_HELP: Record<EditableRole, string> = {
  owner: "ทำได้ทุกอย่าง รวมถึงตั้งค่าร้านและจัดการพนักงาน",
  manager: "ขาย ยกเลิกบิล ให้ส่วนลด จัดการเมนู/สต็อก ดูรายงาน",
  cashier: "รับออเดอร์ รับชำระเงิน เปิด/ปิดกะ",
  kitchen: "ดูจอครัวเท่านั้น",
};

export function UsersPage() {
  const { data: users } = useQuery({ queryKey: ["users"], queryFn: () => api.get<{ users: StaffUser[] }>("/users").then((r) => r.users) });
  const [edit, setEdit] = useState<StaffUser | "new" | null>(null);
  return (
    <>
      <PageHeader title="พนักงาน" actions={<Button onClick={() => setEdit("new")}>เพิ่มพนักงาน</Button>} />
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
        {users?.map((u) => (
          <li key={u.id}>
            <button onClick={() => setEdit(u)} className="flex w-full items-center justify-between gap-3 p-3 text-left hover:bg-surface-2">
              <span className="min-w-0">
                <span className="font-medium">{u.name}</span> {!u.active && <Badge tone="danger">ปิดใช้งาน</Badge>}
                <span className="block truncate text-sm text-muted">{u.email}</span>
              </span>
              <span className="flex shrink-0 gap-1">
                {u.hasPin && <Badge>PIN</Badge>}
                <Badge tone="brand">{ROLE_LABELS[u.role]}</Badge>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {edit && <UserForm user={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function UserForm({ user, onClose }: { user: StaffUser | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    name: user?.name ?? "",
    email: user?.email ?? "",
    role: (user?.role as EditableRole) ?? "cashier",
    password: "",
    pin: "",
    active: user?.active ?? true,
  });
  const m = useMutation({
    mutationFn: () => {
      const body = { name: f.name, email: f.email, role: f.role, active: f.active, password: f.password || undefined, pin: f.pin || undefined };
      return user ? api.put(`/users/${user.id}`, body) : api.post("/users", body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["users"] });
      onClose();
    },
  });
  return (
    <Modal open onClose={onClose} title={user ? "แก้ไขพนักงาน" : "เพิ่มพนักงาน"}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          m.mutate();
        }}
      >
        <Field label="ชื่อ">
          <Input required autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="อีเมล (ใช้เข้าสู่ระบบ)">
          <Input required type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </Field>
        <Field label="ตำแหน่ง" hint={ROLE_HELP[f.role]}>
          <Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as EditableRole })}>
            {(Object.keys(ROLE_HELP) as EditableRole[]).map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={user ? "รหัสผ่านใหม่ (เว้นว่างถ้าไม่เปลี่ยน)" : "รหัสผ่าน"} hint="อย่างน้อย 8 ตัว">
          <Input type="password" autoComplete="new-password" minLength={8} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        </Field>
        <Field label={user?.hasPin ? "PIN ใหม่ (เว้นว่างถ้าไม่เปลี่ยน)" : "PIN สำหรับสลับผู้ใช้ที่หน้าร้าน"} hint="ตัวเลข 4–6 หลัก">
          <Input inputMode="numeric" pattern="\d{4,6}" value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value.replace(/\D/g, "").slice(0, 6) })} />
        </Field>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="h-4 w-4 accent-brand" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
          เปิดใช้งาน
        </label>
        <ErrorText error={m.error} />
        <Button type="submit" className="w-full" loading={m.isPending}>
          บันทึก
        </Button>
      </form>
    </Modal>
  );
}
