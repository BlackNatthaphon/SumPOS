// A shop's food-court memberships: accept an invitation (choosing the receiving branch) or leave.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { t } from "../../lib/i18n";
import { Badge, Button, Card, Empty, ErrorText, PageHeader, Select } from "../../components/ui";
import { useBranches } from "../../components/BranchSwitch";
import { confirmThen } from "../../components/Dialogs";

type Membership = { id: string; status: "invited" | "active"; branchId: string | null; areaName: string; areaSlug: string; ownerName: string };

export function AreasPage() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["areas"], queryFn: () => api.get<{ areas: Membership[] }>("/areas").then((r) => r.areas) });
  const { data: branchData } = useBranches();
  const branches = branchData?.branches.filter((b) => b.active) ?? [];
  const [branchFor, setBranchFor] = useState<Record<string, string>>({});
  const refresh = () => qc.invalidateQueries({ queryKey: ["areas"] });
  const accept = useMutation({ mutationFn: (m: Membership) => api.post(`/areas/${m.id}/accept`, { branchId: branchFor[m.id] ?? m.branchId ?? branches[0]?.id }), onSuccess: refresh });
  const leave = useMutation({ mutationFn: (id: string) => api.del(`/areas/${id}`), onSuccess: refresh });

  return (
    <>
      <PageHeader title={t("ศูนย์อาหาร")} />
      <p className="mb-4 text-sm text-muted">
        {t("ร้านที่อยู่ในศูนย์อาหาร ลูกค้าสแกน QR ของศูนย์อาหารแล้วสั่งได้ทุกร้าน ออเดอร์ของร้านเราจะเข้าจอครัวและหน้าขายเหมือนออเดอร์ปกติ (ขึ้นว่า 🏬 โต๊ะ…) ลูกค้าจ่ายเงินที่ร้านเรา")}
      </p>
      <ErrorText error={accept.error ?? leave.error} />
      {!data?.length ? (
        <Empty>{t("ยังไม่มีศูนย์อาหารชวนร้านนี้ — ให้เจ้าของศูนย์อาหารชวนด้วยลิงก์ร้านของคุณ")}</Empty>
      ) : (
        <div className="space-y-3">
          {data.map((m) => (
            <Card key={m.id} className="p-4">
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">🏬 {m.areaName}</div>
                  <div className="text-sm text-muted">{t("ดูแลโดย {0}", m.ownerName)}</div>
                </div>
                {m.status === "active" ? <Badge tone="ok">{t("รับออเดอร์อยู่")}</Badge> : <Badge tone="warn">{t("รอตอบรับ")}</Badge>}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {branches.length > 1 && (
                  <Select value={branchFor[m.id] ?? m.branchId ?? branches[0]?.id} onChange={(e) => setBranchFor({ ...branchFor, [m.id]: e.target.value })} className="w-auto">
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {t("ส่งออเดอร์เข้าสาขา {0}", b.name)}
                      </option>
                    ))}
                  </Select>
                )}
                {(m.status === "invited" || (branchFor[m.id] && branchFor[m.id] !== m.branchId)) && (
                  <Button loading={accept.isPending} onClick={() => accept.mutate(m)}>
                    {m.status === "invited" ? t("ตอบรับ") : t("บันทึก")}
                  </Button>
                )}
                <Button variant="ghost" onClick={() => confirmThen(t("ออกจาก {0}? เมนูของร้านจะไม่แสดงใน QR ของศูนย์อาหารอีก", m.areaName), () => leave.mutate(m.id))}>
                  {m.status === "invited" ? t("ปฏิเสธ") : t("ออกจากศูนย์อาหาร")}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
