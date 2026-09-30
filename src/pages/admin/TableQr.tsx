import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import { api } from "../../lib/api";
import { t } from "../../lib/i18n";
import { APP_BASE } from "../../lib/tenant";
import { useTenant } from "../../lib/auth";
import type { DiningTable } from "../../lib/types";
import { Button, ErrorText } from "../../components/ui";
import { confirmThen } from "../../components/Dialogs";

export const qrOrderUrl = (token: string) => `${location.origin}${APP_BASE}/t/${token}`;

/** QR for customers to order from their table; printable as a table card. */
export function TableQr({ table }: { table: DiningTable }) {
  const qc = useQueryClient();
  const { data: tenant } = useTenant();
  const [token, setToken] = useState(table.qrToken);
  const [img, setImg] = useState<string | null>(null);
  const gen = useMutation({
    mutationFn: () => api.post<{ qrToken: string }>(`/floor/tables/${table.id}/qr`),
    onSuccess: (r) => {
      setToken(r.qrToken);
      qc.invalidateQueries({ queryKey: ["floor"] });
    },
  });

  useEffect(() => {
    if (token) QRCode.toDataURL(qrOrderUrl(token), { width: 480, margin: 1 }).then(setImg);
  }, [token]);

  if (!token) {
    return (
      <div className="space-y-2">
        <ErrorText error={gen.error} />
        <Button type="button" variant="secondary" className="w-full" loading={gen.isPending} onClick={() => gen.mutate()}>
          {t("สร้าง QR สั่งอาหาร")}
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div className="print-area flex flex-col items-center gap-2 bg-white p-4 text-center text-black">
        <div className="text-lg font-bold">{tenant?.shopName}</div>
        {img && <img src={img} alt={t("QR สั่งอาหาร")} className="h-48 w-48" />}
        <div className="text-2xl font-bold">{t("โต๊ะ {0}", table.name)}</div>
        <div className="text-sm">{t("สแกนเพื่อดูเมนูและสั่งอาหาร")}</div>
      </div>
      <a href={qrOrderUrl(token)} target="_blank" rel="noopener" className="block break-all text-center text-xs text-muted hover:underline">
        {qrOrderUrl(token)}
      </a>
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="secondary" onClick={() => window.print()}>
          {t("พิมพ์")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          loading={gen.isPending}
          onClick={() => confirmThen(t("สร้าง QR ใหม่? QR เดิมที่พิมพ์ไว้จะใช้ไม่ได้"), () => gen.mutate())}
        >
          {t("สร้าง QR ใหม่")}
        </Button>
      </div>
    </div>
  );
}
