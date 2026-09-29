import type { Order, Settings } from "../lib/types";
import { fmtDateTime, formatMoney, PAY_LABEL } from "../lib/format";
import { t } from "../lib/i18n";

/** 80mm receipt. Wrapped in .print-area so window.print() prints only this. */
export function Receipt({ order, settings }: { order: Order; settings: Settings }) {
  const items = order.items.filter((i) => i.kitchenStatus !== "void");
  const payment = order.payments[0];
  const Row = ({ l, r, bold }: { l: string; r: string; bold?: boolean }) => (
    <div className={`flex justify-between ${bold ? "font-bold" : ""}`}>
      <span>{l}</span>
      <span>{r}</span>
    </div>
  );

  return (
    <div className="print-area mx-auto w-[80mm] bg-white p-3 font-mono text-[12px] leading-snug text-black">
      <div className="text-center">
        {settings.logoUrl && <img src={settings.logoUrl} alt="" className="mx-auto mb-1 h-14 w-14 object-contain grayscale" />}
        <div className="text-[14px] font-bold">{settings.shopName}</div>
        {settings.address && <div>{settings.address}</div>}
        {settings.phone && <div>{t("โทร")}{" "}{settings.phone}</div>}
        {settings.taxId && <div>{t("เลขประจำตัวผู้เสียภาษี")}{" "}{settings.taxId}</div>}
        {settings.receiptHeader && <div className="mt-1 whitespace-pre-line">{settings.receiptHeader}</div>}
        <div className="mt-1 font-bold">{settings.vatMode !== "none" ? t("ใบเสร็จรับเงิน/ใบกำกับภาษีอย่างย่อ") : t("ใบเสร็จรับเงิน")}</div>
      </div>
      <div className="my-2 border-t border-dashed border-black" />
      <Row l={t("เลขที่ {0}", order.receiptNo ?? t("รอออกเลข (ใบรับเงินชั่วคราว)"))} r={`#${order.orderNo}`} />
      <Row l={fmtDateTime(order.paidAt ?? order.createdAt)} r={order.tableName ? t("โต๊ะ {0}", order.tableName) : (order.channel?.name ?? "")} />
      <div className="my-2 border-t border-dashed border-black" />
      {items.map((i) => (
        <div key={i.id} className="mb-1">
          <Row l={`${i.qty} x ${i.name}${i.variantName ? ` (${i.variantName})` : ""}`} r={formatMoney(i.lineTotal)} />
          {i.modifiers.length > 0 && <div className="pl-4">+ {i.modifiers.map((m) => m.name).join(", ")}</div>}
        </div>
      ))}
      <div className="my-2 border-t border-dashed border-black" />
      <Row l={t("รวม")} r={formatMoney(order.subtotal)} />
      {order.discount > 0 && <Row l={t("ส่วนลด")} r={`-${formatMoney(order.discount)}`} />}
      {!!order.loyaltyDiscount && <Row l={t("ใช้แต้ม {0} แต้ม", order.pointsRedeemed)} r={`-${formatMoney(order.loyaltyDiscount)}`} />}
      {order.serviceCharge > 0 && <Row l={`Service charge ${settings.serviceChargeRate / 100}%`} r={formatMoney(order.serviceCharge)} />}
      {settings.vatMode === "excluded" && <Row l={`VAT ${settings.vatRate / 100}%`} r={formatMoney(order.vat)} />}
      <Row l={t("ยอดสุทธิ")} r={formatMoney(order.total)} bold />
      {settings.vatMode === "included" && <Row l={t("(รวม VAT {0}%)", settings.vatRate / 100)} r={formatMoney(order.vat)} />}
      {payment && (
        <>
          <Row l={PAY_LABEL[payment.method]} r={formatMoney(payment.received ?? payment.amount)} />
          {!!payment.change && <Row l={t("เงินทอน")} r={formatMoney(payment.change)} />}
        </>
      )}
      {order.customer && (
        <>
          <div className="my-2 border-t border-dashed border-black" />
          <Row l={t("สมาชิก {0}", order.customer.name ?? `***${order.customer.phone.slice(-4)}`)} r={t("+{0} แต้ม", order.pointsEarned ?? 0)} />
          <Row l={t("แต้มคงเหลือ")} r={String(order.customer.points)} />
        </>
      )}
      <div className="my-2 border-t border-dashed border-black" />
      <div className="text-center whitespace-pre-line">{settings.receiptFooter || t("ขอบคุณที่ใช้บริการ")}</div>
    </div>
  );
}
