import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import type { BackupFile } from "../../lib/types";
import { fmtDateTime } from "../../lib/format";
import { Button, Card, Empty, ErrorText, PageHeader } from "../../components/ui";
import { t, LOCALE } from "../../lib/i18n";

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** Daily database backups kept in R2 for 30 days (made by the 06:00 cron job). */
export function BackupsPage() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["admin", "backups"], queryFn: () => api.get<{ backups: BackupFile[] }>("/admin/backups").then((r) => r.backups) });
  const run = useMutation({
    mutationFn: () => api.post("/admin/backups"),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "backups"] });
      qc.invalidateQueries({ queryKey: ["admin", "stats"] });
    },
  });
  return (
    <>
      <PageHeader
        title={t("สำรองข้อมูล")}
        actions={
          <Button loading={run.isPending} onClick={() => run.mutate()}>
            {t("สำรองตอนนี้")}
          </Button>
        }
      />
      <Card className="mb-4 text-sm text-muted">
        {t("ระบบสำรองฐานข้อมูลทั้งหมดไปที่ R2 ทุกวันเวลา 06:00 และเก็บย้อนหลัง 30 วัน")}
        <br />
        {t("กู้คืน: ดาวน์โหลดไฟล์ แล้วรัน")} <code className="rounded bg-surface-2 px-1 text-fg">node scripts/restore-backup.mjs &lt;file&gt; &gt; restore.sql</code>{" "}
        {t("จากนั้น")} <code className="rounded bg-surface-2 px-1 text-fg">wrangler d1 execute sum-pos-db --remote --file restore.sql</code>
      </Card>
      <ErrorText error={run.error} />
      {!data?.length ? (
        <Empty>{t("ยังไม่มีไฟล์สำรอง")}</Empty>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
          {data.map((b) => (
            <li key={b.name} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <span>
                <span className="font-medium">{b.name}</span>
                <span className="block text-sm text-muted">
                  {fmtDateTime(b.uploaded)} · {size(b.size)} · {t("{0} แถว", b.rows.toLocaleString(LOCALE))}
                </span>
              </span>
              <a className="text-sm font-medium text-brand underline" href={`/api/admin/backups/${b.name}`} download>
                {t("ดาวน์โหลด")}
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
