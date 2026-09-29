import { useEffect, useState } from "react";
import QRCode from "qrcode";
import type { Settings } from "../lib/types";
import { printNode } from "../lib/print";
import { Button, Card } from "./ui";
import { t } from "../lib/i18n";

/** Data URL of a QR code for `text` (null while it renders). */
export function useQrDataUrl(text: string | null, width = 240) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!text) return setUrl(null);
    let alive = true;
    QRCode.toDataURL(text, { width, margin: 1 }).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [text, width]);
  return url;
}

/** Counter/table poster: scan to add the shop on LINE, then type your phone to join. */
function Poster({ settings, qr }: { settings: Settings; qr: string }) {
  return (
    <div className="print-area mx-auto w-[80mm] bg-white p-4 text-center font-sans text-black">
      <div className="text-[18px] font-bold">{settings.shopName}</div>
      <div className="mt-1 text-[16px] font-bold">{t("สะสมแต้มผ่าน LINE")}</div>
      <img src={qr} alt="" className="mx-auto my-3 w-[60mm]" />
      <ol className="space-y-1 text-left text-[13px]">
        <li>1. {t("สแกนเพื่อเพิ่มเพื่อน")}</li>
        <li>2. {t("พิมพ์เบอร์โทรเพื่อสมัครสมาชิก")}</li>
        <li>3. {t("พิมพ์ “แต้ม” เพื่อดูแต้มได้ทุกเมื่อ")}</li>
      </ol>
      <div className="mt-2 text-[12px]">{t("ทุก ฿{0} ได้ 1 แต้ม", settings.loyaltyEarnBaht)}</div>
    </div>
  );
}

/** Card on the members page: the QR customers scan to join through the shop's LINE. */
export function LineJoinCard({ settings }: { settings: Settings }) {
  const qr = useQrDataUrl(settings.lineAddFriendUrl);
  if (!settings.loyaltyEnabled) return null;
  if (!settings.lineAddFriendUrl) {
    return (
      <Card className="mb-4 text-sm">
        <div className="font-semibold">{t("ให้ลูกค้าสมัครสมาชิกและเช็คแต้มเองผ่าน LINE")}</div>
        <p className="mt-1 text-muted">{t("เชื่อม LINE Official Account ของร้านที่ “ตั้งค่าร้าน → แจ้งเตือนทาง LINE” ก่อน แล้ว QR สำหรับลูกค้าจะแสดงที่นี่")}</p>
      </Card>
    );
  }
  return (
    <Card className="mb-4 flex flex-wrap items-center gap-4">
      {qr && <img src={qr} alt={t("QR เพิ่มเพื่อน LINE ของร้าน")} className="h-28 w-28 rounded-lg bg-white p-1" />}
      <div className="min-w-0 flex-1 space-y-1 text-sm">
        <div className="font-semibold">{t("สมัครสมาชิก / เช็คแต้มผ่าน LINE")}</div>
        <p className="text-muted">{t("ลูกค้าสแกน → เพิ่มเพื่อน → พิมพ์เบอร์โทร = เป็นสมาชิกทันที · พิมพ์ “แต้ม” เพื่อดูแต้ม · ได้แต้มแล้วมีข้อความแจ้งใน LINE")}</p>
        <a href={settings.lineAddFriendUrl} target="_blank" rel="noreferrer" className="break-all text-brand underline">
          {settings.lineAddFriendUrl}
        </a>
      </div>
      <Button variant="secondary" disabled={!qr} onClick={() => qr && printNode(<Poster settings={settings} qr={qr} />)}>
        {t("พิมพ์ป้าย QR")}
      </Button>
    </Card>
  );
}
