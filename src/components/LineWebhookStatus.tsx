import { fmtDateTime } from "../lib/format";
import { t } from "../lib/i18n";

export type WebhookStatus = { at: number; result: "ok" | "bad_signature" | "no_secret"; events: number } | null;

/** What LINE's last call to our webhook looked like, so setup problems are visible. */
export function LineWebhookStatus({ status, recipients, hint }: { status: WebhookStatus | undefined; recipients: number; hint?: string }) {
  const [tone, text] = !status
    ? ["text-warn", t("LINE ยังไม่เคยเรียก Webhook — ตรวจว่าใส่ Webhook URL, กด Verify และเปิด Use webhook แล้ว")]
    : status.result === "bad_signature"
      ? ["text-danger", t("LINE เรียกมาแต่ลายเซ็นไม่ถูก — Channel secret ไม่ตรงกับ channel นี้ ใส่ใหม่แล้วบันทึก")]
      : status.result === "no_secret"
        ? ["text-danger", t("LINE เรียกมาแต่ยังไม่ได้ใส่ Channel secret")]
        : ["text-ok", t("Webhook ใช้งานได้ (ล่าสุด {0})", fmtDateTime(status.at))];
  return (
    <div className="space-y-1 text-sm">
      <p className={tone}>{text}</p>
      <p>
        {t("ผู้รับตอนนี้: {0}", recipients ? t("{0} ราย", recipients) : t("ยังไม่มี"))}
        {!recipients && <span className="text-muted"> — {hint ?? t("ส่งข้อความอะไรก็ได้หาบอทใน LINE 1 ครั้ง (หรือเชิญบอทเข้ากลุ่ม) บอทจะตอบว่าเชื่อมต่อแล้ว")}</span>}
      </p>
    </div>
  );
}
