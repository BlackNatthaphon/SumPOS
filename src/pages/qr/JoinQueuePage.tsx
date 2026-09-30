import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { api } from "../../lib/api";
import { Button, Card, ErrorText, Field, Input } from "../../components/ui";
import { LangSwitch } from "../../components/LangSwitch";
import { t } from "../../lib/i18n";
import { confirmThen } from "../../components/Dialogs";

interface QueueStatus {
  shop: { name: string; logoUrl: string | null };
  queueNo: string;
  name: string;
  partySize: number;
  status: "waiting" | "called" | "seated" | "cancelled";
  ahead: number;
  lineLinked: boolean;
  lineUrl: string | null;
}

function buzz() {
  try {
    navigator.vibrate?.([300, 150, 300, 150, 600]);
    const ctx = new AudioContext();
    [784, 988, 1175].forEach((f, i) => {
      const osc = ctx.createOscillator();
      osc.frequency.value = f;
      osc.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.2);
      osc.stop(ctx.currentTime + i * 0.2 + 0.18);
    });
  } catch {
    // needs a tap on the page first
  }
}

/** /q: take a queue number · /q/:token: follow it (live) and get told when it's your turn. */
export function JoinQueuePage() {
  const { token } = useParams();
  return token ? <QueueStatusView token={token} /> : <JoinForm />;
}

function JoinForm() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [size, setSize] = useState(2);
  const { data } = useQuery({ queryKey: ["queue-info"], queryFn: () => api.get<{ shop: { name: string; logoUrl: string | null }; open: boolean }>("/queue-public/info") });
  const join = useMutation({
    mutationFn: () => api.post<{ token: string }>("/queue-public/join", { name, phone: phone.trim() || null, partySize: size, branchId: params.get("b") }),
    onSuccess: (r) => navigate(`/q/${r.token}`, { replace: true }),
  });
  return (
    <div className="mx-auto flex min-h-full max-w-md flex-col gap-4 p-4">
      <header className="flex items-center gap-3">
        {data?.shop.logoUrl && <img src={data.shop.logoUrl} alt="" className="h-12 w-12 rounded-lg object-contain" />}
        <div className="flex-1 text-lg font-semibold">{data?.shop.name}</div>
        <LangSwitch />
      </header>
      <Card className="space-y-4 p-6">
        <h1 className="text-center text-2xl font-bold">{t("รับบัตรคิว")}</h1>
        {data && !data.open ? (
          <div className="space-y-2 py-6 text-center">
            <div className="text-5xl">🕒</div>
            <p className="text-lg">{t("ร้านปิดรับบัตรคิวชั่วคราว")}</p>
            <p className="text-sm text-muted">{t("ติดต่อพนักงานหน้าร้านได้เลย")}</p>
          </div>
        ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            join.mutate();
          }}
        >
          <Field label={t("ชื่อ")}>
            <Input required autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
          </Field>
          <Field label={t("จำนวนคน")}>
            <div className="flex items-center gap-3">
              <Button type="button" variant="secondary" onClick={() => setSize(Math.max(1, size - 1))} aria-label={t("ลด")}>
                −
              </Button>
              <span className="w-10 text-center text-2xl font-bold tabular-nums">{size}</span>
              <Button type="button" variant="secondary" onClick={() => setSize(Math.min(50, size + 1))} aria-label={t("เพิ่ม")}>
                +
              </Button>
            </div>
          </Field>
          <Field label={t("เบอร์โทร (ไม่บังคับ)")}>
            <Input inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="08x-xxx-xxxx" />
          </Field>
          <ErrorText error={join.error} />
          <Button type="submit" size="lg" className="w-full" loading={join.isPending}>
            {t("รับคิว")}
          </Button>
        </form>
        )}
      </Card>
    </div>
  );
}

function QueueStatusView({ token }: { token: string }) {
  const { data, error } = useQuery({
    queryKey: ["queue", token],
    queryFn: () => api.get<QueueStatus>(`/queue-public/${token}`),
    refetchInterval: (q) => (q.state.data?.status === "waiting" ? 8000 : q.state.data?.status === "called" ? 30000 : false),
  });
  const qc = useQueryClient();
  const cancel = useMutation({ mutationFn: () => api.post(`/queue-public/${token}/cancel`), onSuccess: () => qc.invalidateQueries({ queryKey: ["queue", token] }) });
  const prev = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (prev.current === "waiting" && data?.status === "called") buzz();
    prev.current = data?.status;
  }, [data?.status]);

  if (error) return <div className="p-10 text-center">{error.message}</div>;
  if (!data) return <div className="p-10 text-center text-muted">{t("กำลังโหลด…")}</div>;
  const called = data.status === "called";
  return (
    <div className="mx-auto flex min-h-full max-w-md flex-col gap-4 p-4">
      <header className="flex items-center gap-3">
        {data.shop.logoUrl && <img src={data.shop.logoUrl} alt="" className="h-12 w-12 rounded-lg object-contain" />}
        <div className="flex-1 text-lg font-semibold">{data.shop.name}</div>
        <LangSwitch />
      </header>
      <Card className={`space-y-3 p-8 text-center ${called ? "border-ok bg-ok/10" : ""}`}>
        <div className="text-sm text-muted">{t("หมายเลขคิวของคุณ")}</div>
        <div className="text-7xl font-black tabular-nums">{data.queueNo}</div>
        <div className="text-muted">
          {data.name} · {t("{0} ท่าน", data.partySize)}
        </div>
        {data.status === "waiting" && <div className="text-2xl font-semibold">{data.ahead === 0 ? t("คิวถัดไปคือคุณ!") : t("รออีก {0} คิว", data.ahead)}</div>}
        {called && <div className="text-3xl font-bold text-ok">{t("📣 ถึงคิวแล้ว! เชิญที่หน้าร้าน")}</div>}
        {data.status === "seated" && <div className="text-xl text-ok">{t("ได้โต๊ะแล้ว ทานให้อร่อยนะคะ 🍽")}</div>}
        {data.status === "cancelled" && <div className="text-xl text-muted">{t("ยกเลิกคิวแล้ว")}</div>}
      </Card>
      {data.status === "waiting" && (
        <>
          {data.lineUrl && !data.lineLinked && (
            <a href={data.lineUrl} className="flex h-12 items-center justify-center rounded-lg bg-[#06c755] font-semibold text-white">
              {t("🔔 แจ้งเตือนทาง LINE เมื่อถึงคิว")}
            </a>
          )}
          {data.lineLinked && <p className="text-center text-sm text-ok">{t("เชื่อม LINE แล้ว — จะแจ้งเมื่อถึงคิว")}</p>}
          <p className="text-center text-xs text-muted">{t("ไปเดินเล่นได้ — หน้านี้อัปเดตเองและมีเสียงเมื่อถึงคิว")}</p>
          <Button variant="ghost" className="text-danger" loading={cancel.isPending} onClick={() => confirmThen(t("ยกเลิกคิว?"), () => cancel.mutate(), { danger: true })}>
            {t("ยกเลิกคิว")}
          </Button>
        </>
      )}
    </div>
  );
}
