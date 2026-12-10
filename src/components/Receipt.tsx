import type { Order, Refund, Settings } from "../lib/types";
import { fmtDateTime, formatMoney, PAY_LABEL } from "../lib/format";
import { ln, lnVariant, t } from "../lib/i18n";
import { useQrDataUrl } from "./LineJoinQr";
import { APP_BASE } from "../lib/tenant";
import { stampBar } from "../../shared/stamps";

/** "สำนักงานใหญ่" or "สาขาที่ 00001", as printed on tax documents. */
export const taxBranchLabel = (code: string | null | undefined) => (!code || code === "00000" ? t("สำนักงานใหญ่") : t("สาขาที่ {0}", code));

const Row = ({ l, r, bold }: { l: string; r: string; bold?: boolean }) => (
  <div className={`flex justify-between gap-2 ${bold ? "font-bold" : ""}`}>
    <span>{l}</span>
    <span className="shrink-0">{r}</span>
  </div>
);

/** Shop header shared by the receipt, the tax invoice and the kitchen ticket. */
function ShopHeader({ order, settings }: { order: Order; settings: Settings }) {
  // a branch's own address/phone wins over the shop's
  const address = order.branch?.address || settings.address;
  const phone = order.branch?.phone || settings.phone;
  return (
    <>
      {settings.logoUrl && <img src={settings.logoUrl} alt="" className="mx-auto mb-1 h-14 w-14 object-contain grayscale" />}
      <div className="text-[14px] font-bold">{settings.shopName}</div>
      {order.branch && <div>{order.branch.name}</div>}
      {address && <div>{address}</div>}
      {phone && <div>{t("โทร")} {phone}</div>}
      {settings.taxId && (
        <div>
          {t("เลขประจำตัวผู้เสียภาษี")} {settings.taxId} ({taxBranchLabel(order.branch?.taxBranchCode)})
        </div>
      )}
    </>
  );
}

function Items({ order }: { order: Order }) {
  return (
    <>
      {order.items
        .filter((i) => i.kitchenStatus !== "void")
        .map((i) => (
          <div key={i.id} className="mb-1">
            <Row l={`${i.qty} x ${ln(i)}${lnVariant(i) ? ` (${lnVariant(i)})` : ""}`} r={formatMoney(i.lineTotal)} />
            {i.modifiers.length > 0 && <div className="pl-4">+ {i.modifiers.map((m) => ln(m)).join(", ")}</div>}
          </div>
        ))}
    </>
  );
}

function Discounts({ order }: { order: Order }) {
  return (
    <>
      {order.promotions?.map((p) => <Row key={p.id} l={p.name} r={`-${formatMoney(p.amount)}`} />)}
      {order.discount > 0 && <Row l={t("ส่วนลด")} r={`-${formatMoney(order.discount)}`} />}
      {!!order.stampDiscount && <Row l={t("ของฟรีจากบัตรสะสม")} r={`-${formatMoney(order.stampDiscount)}`} />}
      {!!order.loyaltyDiscount && <Row l={t("ใช้แต้ม {0} แต้ม", order.pointsRedeemed)} r={`-${formatMoney(order.loyaltyDiscount)}`} />}
    </>
  );
}

const Rule = () => <div className="my-2 border-t border-dashed border-black" />;

/** 80mm receipt. Wrapped in .print-area so window.print() prints only this. */
export function Receipt({ order, settings }: { order: Order; settings: Settings }) {
  const payment = order.payments[0];
  return (
    <div className="print-area mx-auto w-[80mm] bg-white p-3 font-mono text-[12px] leading-snug text-black">
      <div className="text-center">
        <ShopHeader order={order} settings={settings} />
        {settings.receiptHeader && <div className="mt-1 whitespace-pre-line">{settings.receiptHeader}</div>}
        <div className="mt-1 font-bold">{settings.vatMode !== "none" ? t("ใบเสร็จรับเงิน/ใบกำกับภาษีอย่างย่อ") : t("ใบเสร็จรับเงิน")}</div>
      </div>
      <Rule />
      <Row l={t("เลขที่ {0}", order.receiptNo ?? t("รอออกเลข (ใบรับเงินชั่วคราว)"))} r={`#${order.orderNo}`} />
      <Row l={fmtDateTime(order.paidAt ?? order.createdAt)} r={order.tableName ? t("โต๊ะ {0}", order.tableName) : (order.channel?.name ?? "")} />
      <Rule />
      <Items order={order} />
      <Rule />
      <Row l={t("รวม")} r={formatMoney(order.subtotal)} />
      <Discounts order={order} />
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
          <Rule />
          <Row
            l={t("สมาชิก {0}", order.customer.name ?? `***${order.customer.phone.slice(-4)}`)}
            r={settings.loyaltyEnabled ? t("+{0} แต้ม", order.pointsEarned ?? 0) : ""}
          />
          {settings.loyaltyEnabled && <Row l={t("แต้มคงเหลือ")} r={String(order.customer.points)} />}
          {settings.stampEnabled && order.customer.stamps !== undefined && (
            <>
              <Row l={t("บัตรสะสม (+{0})", order.stampsEarned ?? 0)} r={`${order.customer.stamps}/${settings.stampGoal}`} />
              <div className="text-center tracking-widest">{stampBar(order.customer.stamps, settings.stampGoal)}</div>
              {!!order.customer.stampRewards && <div className="text-center font-bold">{t("🎁 มีสิทธิ์รับ{0} {1} ครั้ง", settings.stampRewardName || t("ของฟรี 1 รายการ"), order.customer.stampRewards)}</div>}
            </>
          )}
        </>
      )}
      {order.taxInvoice && <div className="mt-1 text-center">{t("ออกใบกำกับภาษีเต็มรูปแล้ว เลขที่ {0}", order.taxInvoice.invoiceNo)}</div>}
      <Rule />
      <div className="text-center whitespace-pre-line">{settings.receiptFooter || t("ขอบคุณที่ใช้บริการ")}</div>
      <PointsQr order={order} settings={settings} />
    </div>
  );
}

/**
 * Foot of the receipt: a bill paid without a member gets a one-time "scan to collect N points"
 * QR; otherwise the shop's LINE (join / check points), when set up.
 */
function PointsQr({ order, settings }: { order: Order; settings: Settings }) {
  const rewardsOn = settings.loyaltyEnabled || settings.stampEnabled;
  const points = settings.loyaltyEnabled ? Math.floor(order.total / 100 / settings.loyaltyEarnBaht) : 0;
  const claimable = rewardsOn && !order.customer && !!order.claimToken && (points > 0 || settings.stampEnabled);
  // pick-up orders still being made: the same page shows live status and "tell me when ready"
  const trackable = !!order.claimToken && order.channelType !== "dine_in" && order.items.some((i) => i.kitchenStatus !== "served" && i.kitchenStatus !== "void");
  const url = claimable || trackable ? `${location.origin}${APP_BASE}/c/${order.claimToken}` : rewardsOn ? settings.lineAddFriendUrl : null;
  const qr = useQrDataUrl(url, 160);
  if (!qr) return null;
  return (
    <div className="mt-2 text-center">
      <img src={qr} alt="" className="mx-auto h-28 w-28" />
      {trackable && <div className="font-bold">{t("สแกนดูสถานะออเดอร์ · แจ้งเตือนเมื่อพร้อม")}</div>}
      {claimable ? (
        <>
          <div className="font-bold">{points > 0 ? t("สแกนรับ {0} แต้ม", points) : t("สแกนสะสมดวง")}</div>
          <div>{t("ผ่าน LINE หรือกรอกเบอร์โทร · ภายใน 3 วัน · ใช้ได้ครั้งเดียว")}</div>
        </>
      ) : (
        !trackable && <div>{t("สแกนสะสมแต้ม / เช็คแต้มผ่าน LINE")}</div>
      )}
    </div>
  );
}

/** Full tax invoice (ใบกำกับภาษีเต็มรูป) on 80mm paper, with the buyer's details. */
export function TaxInvoiceDoc({ order, settings }: { order: Order; settings: Settings }) {
  const inv = order.taxInvoice!;
  // VAT is always shown separately on a full tax invoice (the total includes it in both VAT modes)
  const beforeVat = order.total - order.vat;
  return (
    <div className="print-area mx-auto w-[80mm] bg-white p-3 font-mono text-[12px] leading-snug text-black">
      <div className="text-center">
        <ShopHeader order={order} settings={settings} />
        <div className="mt-2 text-[14px] font-bold">{t("ใบกำกับภาษี / ใบเสร็จรับเงิน")}</div>
        <div>{t("(ต้นฉบับ)")}</div>
      </div>
      <Rule />
      <Row l={t("เลขที่ {0}", inv.invoiceNo)} r={fmtDateTime(inv.createdAt)} />
      <Row l={t("อ้างอิงใบเสร็จ {0}", order.receiptNo ?? "-")} r={fmtDateTime(order.paidAt ?? order.createdAt)} />
      <Rule />
      <div className="font-bold">{t("ผู้ซื้อ")}</div>
      <div>{inv.buyerName}</div>
      <div className="whitespace-pre-line">{inv.buyerAddress}</div>
      <div>
        {t("เลขประจำตัวผู้เสียภาษี")} {inv.buyerTaxId} ({taxBranchLabel(inv.buyerBranch)})
      </div>
      <Rule />
      <Items order={order} />
      <Rule />
      <Row l={t("รวม")} r={formatMoney(order.subtotal)} />
      <Discounts order={order} />
      {order.serviceCharge > 0 && <Row l={`Service charge ${settings.serviceChargeRate / 100}%`} r={formatMoney(order.serviceCharge)} />}
      <Row l={t("มูลค่าสินค้า/บริการ (ก่อน VAT)")} r={formatMoney(beforeVat)} />
      <Row l={`VAT ${settings.vatRate / 100}%`} r={formatMoney(order.vat)} />
      <Row l={t("รวมทั้งสิ้น")} r={formatMoney(order.total)} bold />
      <div className="mt-8 grid grid-cols-2 gap-4 text-center">
        <div className="border-t border-black pt-1">{t("ผู้รับเงิน")}</div>
        <div className="border-t border-black pt-1">{t("ผู้รับสินค้า/บริการ")}</div>
      </div>
    </div>
  );
}

/**
 * Slip for a return after payment. Against a full tax invoice it is a credit note (ใบลดหนี้),
 * otherwise a return/refund slip; the original receipt stays unchanged.
 */
export function RefundSlip({ order, refund, settings }: { order: Order; refund: Refund; settings: Settings }) {
  const names = order.staffNames ?? {};
  const creditNote = !!order.taxInvoice;
  // the VAT inside the refunded amount, in the same share as on the original bill
  const vat = order.total > 0 ? Math.round((refund.amount * order.vat) / order.total) : 0;
  return (
    <div className="print-area mx-auto w-[80mm] bg-white p-3 font-mono text-[12px] leading-snug text-black">
      <div className="text-center">
        <ShopHeader order={order} settings={settings} />
        <div className="mt-2 text-[14px] font-bold">{creditNote ? t("ใบลดหนี้") : t("ใบรับคืนสินค้า / ใบคืนเงิน")}</div>
      </div>
      <Rule />
      <Row l={t("เลขที่ {0}", refund.refundNo)} r={fmtDateTime(refund.createdAt)} />
      <Row l={t("อ้างอิงใบเสร็จ {0}", order.receiptNo ?? "-")} r={`#${order.orderNo}`} />
      {creditNote && <Row l={t("อ้างอิงใบกำกับภาษี {0}", order.taxInvoice!.invoiceNo)} r="" />}
      {creditNote && <div>{order.taxInvoice!.buyerName}</div>}
      <Rule />
      {refund.items.map((i) => (
        <Row key={i.itemId} l={`${i.qty} x ${i.name}`} r={formatMoney(i.amount)} />
      ))}
      <Rule />
      {settings.vatMode !== "none" && vat > 0 && (
        <>
          <Row l={t("มูลค่าก่อน VAT")} r={formatMoney(refund.amount - vat)} />
          <Row l={`VAT ${settings.vatRate / 100}%`} r={formatMoney(vat)} />
        </>
      )}
      <Row l={t("ยอดคืนเงิน")} r={formatMoney(refund.amount)} bold />
      <Row l={t("คืนเงินโดย")} r={refund.method === "cash" ? t("เงินสด") : t("โอนคืน")} />
      <Rule />
      <div>{t("เหตุผล: {0}", refund.reason)}</div>
      <div>{t("ผู้ทำรายการ: {0}", names[refund.createdBy] ?? "-")}</div>
      {refund.approvedBy && <div>{t("ผู้อนุมัติ: {0}", names[refund.approvedBy] ?? "-")}</div>}
      {refund.restocked && <div>{t("คืนสินค้าเข้าสต็อกแล้ว")}</div>}
      <div className="mt-8 grid grid-cols-2 gap-4 text-center">
        <div className="border-t border-black pt-1">{t("ผู้คืนเงิน")}</div>
        <div className="border-t border-black pt-1">{t("ผู้รับเงินคืน")}</div>
      </div>
    </div>
  );
}

/** Kitchen/bar ticket for items just sent (for shops printing orders instead of a KDS screen). */
export function KitchenTicket({
  orderNo,
  where,
  station,
  items,
  at,
}: {
  orderNo: string;
  where: string;
  station: "kitchen" | "bar";
  items: { id: string; qty: number; name: string; nameEn?: string | null; variantName: string | null; variantNameEn?: string | null; modifiers: { name: string; nameEn?: string | null }[]; note: string | null }[];
  at: number;
}) {
  return (
    <div className="print-area mx-auto w-[80mm] break-after-page bg-white p-3 font-mono text-[14px] leading-snug text-black">
      <div className="flex items-baseline justify-between">
        <span className="text-[20px] font-bold">#{orderNo}</span>
        <span className="font-bold">{station === "bar" ? t("บาร์") : t("ครัว")}</span>
      </div>
      <div className="text-[16px] font-bold">{where}</div>
      <div>{fmtDateTime(at)}</div>
      <Rule />
      {items.map((i) => (
        <div key={i.id} className="mb-2">
          <div className="text-[16px] font-bold">
            {i.qty} x {ln(i)}
            {lnVariant(i) ? ` (${lnVariant(i)})` : ""}
          </div>
          {i.modifiers.length > 0 && <div className="pl-4">+ {i.modifiers.map((m) => ln(m)).join(", ")}</div>}
          {i.note && <div className="pl-4 font-bold">** {i.note}</div>}
        </div>
      ))}
    </div>
  );
}
