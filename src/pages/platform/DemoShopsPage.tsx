import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { api } from "../../lib/api";
import { fmtDateTime } from "../../lib/format";
import { Button, Card, ErrorText, PageHeader } from "../../components/ui";
import { t } from "../../lib/i18n";
import { ROLE_LABELS } from "../../../shared/permissions";

type DemoShop = { kind: string; slug: string; name: string; id: string | null; createdAt: number | null };
type Created = {
  slug: string;
  name: string;
  orders: number;
  login: { email: string; password: string };
  staff: { role: string; name: string; pin: string | null; email: string | null }[];
};

const roleLabel = (r: string) => t((ROLE_LABELS as Record<string, string>)[r] ?? r);

/** Builds (or rebuilds) ready-made shops with a month of sales, for showing customers the system. */
export function DemoShopsPage() {
  const qc = useQueryClient();
  const [created, setCreated] = useState<Record<string, Created>>({});
  const { data } = useQuery({ queryKey: ["admin", "demo-shops"], queryFn: () => api.get<{ shops: DemoShop[] }>("/admin/demo-shops").then((r) => r.shops) });

  const build = useMutation({
    mutationFn: async (shop: DemoShop) => {
      // two requests: wiping a shop and filling one each use many queries
      if (shop.id) await api.del(`/admin/demo-shops/${shop.kind}`);
      return api.post<Created>(`/admin/demo-shops/${shop.kind}`);
    },
    onSuccess: (res, shop) => {
      setCreated((c) => ({ ...c, [shop.kind]: res }));
      qc.invalidateQueries({ queryKey: ["admin"] });
    },
  });

  return (
    <>
      <PageHeader title={t("ร้านตัวอย่าง")} />
      <Card className="mb-4 text-sm text-muted">
        {t("สร้างร้านพร้อมเมนู โต๊ะ พนักงานทุกตำแหน่ง สมาชิก และยอดขายย้อนหลัง 30 วัน ไว้ให้ลูกค้าลองใช้")}
        <br />
        {t("กดรีเซ็ตเมื่อข้อมูลถูกลองจนเลอะ ระบบจะลบร้านเดิมทั้งหมดแล้วสร้างใหม่ และออกรหัสผ่านใหม่")}
      </Card>
      <ErrorText error={build.error} />
      <div className="grid gap-4 md:grid-cols-2">
        {data?.map((shop) => {
          const res = created[shop.kind];
          const busy = build.isPending && build.variables?.kind === shop.kind;
          return (
            <Card key={shop.kind} className="flex flex-col gap-3">
              <div>
                <div className="text-lg font-semibold">{shop.name}</div>
                <div className="text-sm text-muted">
                  /s/{shop.slug} · {shop.createdAt ? t("สร้างเมื่อ {0}", fmtDateTime(shop.createdAt)) : t("ยังไม่ได้สร้าง")}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant={shop.id ? "secondary" : "primary"}
                  loading={busy}
                  disabled={build.isPending}
                  onClick={() => {
                    if (shop.id && !confirm(t("ลบข้อมูลทั้งหมดของร้านนี้แล้วสร้างใหม่?"))) return;
                    build.mutate(shop);
                  }}
                >
                  {shop.id ? t("รีเซ็ตข้อมูล") : t("สร้างร้าน")}
                </Button>
                {shop.id && (
                  <>
                    <a className="inline-flex h-11 items-center rounded-lg border border-line px-4 text-sm font-medium" href={`/s/${shop.slug}/login`} target="_blank" rel="noreferrer">
                      {t("เปิดหน้าเข้าสู่ระบบ")}
                    </a>
                    <Link className="inline-flex h-11 items-center px-2 text-sm font-medium text-brand underline" to={`/platform/tenants/${shop.id}`}>
                      {t("ดูร้าน")}
                    </Link>
                  </>
                )}
              </div>
              {res && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
                  <div className="mb-2 font-semibold">{t("จดไว้ — รหัสผ่านจะแสดงครั้งเดียว")}</div>
                  <div>
                    {t("เจ้าของร้าน")}: <code>{res.login.email}</code> / <code className="font-bold">{res.login.password}</code>
                  </div>
                  <div className="mt-2">{t("พนักงาน (เข้าด้วย PIN บนเครื่องของร้าน)")}:</div>
                  <ul className="ml-4 list-disc">
                    {res.staff
                      .filter((s) => s.pin)
                      .map((s) => (
                        <li key={s.name}>
                          {s.name} — {roleLabel(s.role)} · PIN <code className="font-bold">{s.pin}</code>
                        </li>
                      ))}
                  </ul>
                  <div className="mt-2 text-muted">{t("ยอดขายย้อนหลัง {0} บิล", res.orders.toLocaleString())}</div>
                </div>
              )}
            </Card>
          );
        })}
      </div>
    </>
  );
}
