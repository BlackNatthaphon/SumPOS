import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { fmtDateTime } from "../../lib/format";
import { Badge, Button, Card, Empty, ErrorText, PageHeader } from "../../components/ui";
import { t } from "../../lib/i18n";

type AreaRow = { id: string; slug: string; name: string; active: boolean; createdAt: number; ownerName: string; ownerEmail: string; shops: number; tables: number };

/** Every food court on the platform; a super admin can switch one off. */
export function AreasAdminPage() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["admin", "areas"], queryFn: () => api.get<{ areas: AreaRow[] }>("/admin/areas").then((r) => r.areas) });
  const toggle = useMutation({ mutationFn: (a: AreaRow) => api.patch(`/admin/areas/${a.id}`, { active: !a.active }), onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "areas"] }) });
  return (
    <>
      <PageHeader title={t("ศูนย์อาหาร")} />
      <p className="mb-4 text-sm text-muted">{t("เจ้าของศูนย์อาหารสมัครเองที่ {0}", `${location.host}/area`)}</p>
      <ErrorText error={toggle.error} />
      {!data?.length ? (
        <Empty>{t("ยังไม่มีศูนย์อาหาร")}</Empty>
      ) : (
        <div className="space-y-2">
          {data.map((a) => (
            <Card key={a.id} className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <div className="font-semibold">
                  {a.name} <span className="text-sm font-normal text-muted">/a/{a.slug}</span>
                </div>
                <div className="text-sm text-muted">
                  {a.ownerName} · {a.ownerEmail} · {fmtDateTime(a.createdAt)}
                </div>
              </div>
              <Badge>{t("{0} ร้าน · {1} โต๊ะ", a.shops, a.tables)}</Badge>
              {!a.active && <Badge tone="danger">{t("ปิดอยู่")}</Badge>}
              <Button variant="ghost" size="sm" onClick={() => toggle.mutate(a)}>
                {a.active ? t("ปิด") : t("เปิด")}
              </Button>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
