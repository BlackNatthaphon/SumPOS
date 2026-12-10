// Food-court (area) owner: sign up / log in, invite shops, manage tables and print their QR codes.
import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router";
import QRCode from "qrcode";
import { api } from "../../lib/api";
import { t } from "../../lib/i18n";
import { baht } from "../../lib/format";
import { FullPageSpinner } from "../../lib/auth";
import { Badge, Button, Card, Empty, ErrorText, Field, Input, Modal, PageHeader, cx } from "../../components/ui";
import { LangSwitch } from "../../components/LangSwitch";
import { MadeBy } from "../../components/MadeBy";
import { confirmThen } from "../../components/Dialogs";

interface Area {
  id: string;
  slug: string;
  name: string;
  active: boolean;
}
interface AreaTable {
  id: string;
  name: string;
  qrToken: string;
  active: boolean;
}
interface AreaShop {
  id: string;
  tenantId: string;
  slug: string;
  name: string;
  status: "invited" | "active";
  today: { orders: number; sales: number };
}
interface AreaDetail {
  area: Area;
  shops: AreaShop[];
  tables: AreaTable[];
}

export const areaTableUrl = (slug: string, token: string) => `${location.origin}/a/${slug}/t/${token}`;

function useAreaMe() {
  return useQuery({
    queryKey: ["area-me"],
    queryFn: () =>
      api
        .get<{ account: { id: string; name: string; email: string }; areas: Area[] }>("/area/me")
        .catch((e) => (e.status === 401 ? null : Promise.reject(e))),
    staleTime: 30_000,
  });
}

function Shell({ children, title }: { children: React.ReactNode; title?: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: me } = useAreaMe();
  const logout = useMutation({
    mutationFn: () => api.post("/area/logout"),
    onSuccess: () => {
      qc.setQueryData(["area-me"], null);
      navigate("/area/login", { replace: true });
    },
  });
  return (
    <div className="min-h-full">
      <header className="flex items-center gap-3 border-b border-line bg-surface px-4 py-3">
        <Link to="/area?all=1" className="min-w-0 flex-1 truncate font-semibold">
          🏬 {title ?? t("ศูนย์อาหาร")}
        </Link>
        {me && (
          <Link to="/area?all=1" className="text-sm font-medium text-brand">
            {t("ศูนย์อาหารทั้งหมด")}
          </Link>
        )}
        <LangSwitch />
        {me && (
          <Button variant="ghost" size="sm" onClick={() => logout.mutate()}>
            {t("ออกจากระบบ")}
          </Button>
        )}
      </header>
      <main className="mx-auto max-w-4xl p-4">{children}</main>
    </div>
  );
}

/** Log in, or create an account together with the first area. */
export function AreaLogin() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: me, isLoading } = useAreaMe();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [f, setF] = useState({ email: "", password: "", ownerName: "", name: "", slug: "" });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const submit = useMutation({
    mutationFn: () => (mode === "login" ? api.post("/area/login", { email: f.email, password: f.password }) : api.post("/area/signup", f)),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["area-me"] });
      navigate("/area", { replace: true });
    },
  });
  if (isLoading) return <FullPageSpinner />;
  if (me) return <Navigate to="/area" replace />;
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit.mutate();
  };
  return (
    <div className="flex min-h-full items-center justify-center p-4">
      <Card className="w-full max-w-sm p-6">
        <div className="mb-1 flex items-center justify-between">
          <h1 className="text-xl font-semibold">🏬 {t("ศูนย์อาหาร")}</h1>
          <LangSwitch />
        </div>
        <p className="mb-4 text-sm text-muted">{t("QR เดียว สั่งได้ทุกร้านในพื้นที่ — ออเดอร์ส่งตรงเข้าครัวแต่ละร้าน")}</p>
        <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1">
          {(["login", "signup"] as const).map((m) => (
            <button key={m} type="button" onClick={() => setMode(m)} className={cx("h-10 rounded-lg text-sm font-medium", mode === m && "bg-surface shadow-sm")}>
              {m === "login" ? t("เข้าสู่ระบบ") : t("สมัครใหม่")}
            </button>
          ))}
        </div>
        <form onSubmit={onSubmit} className="space-y-4">
          {mode === "signup" && (
            <>
              <Field label={t("ชื่อศูนย์อาหาร")}>
                <Input required value={f.name} onChange={set("name")} placeholder={t("เช่น ศูนย์อาหารตลาดเช้า")} />
              </Field>
              <Field label={t("ชื่อในลิงก์ (a-z, 0-9, -)")} hint={`${location.host}/a/${f.slug || "my-foodcourt"}`}>
                <Input required pattern="[a-z0-9][a-z0-9-]{1,30}[a-z0-9]" value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value.toLowerCase() })} placeholder="my-foodcourt" />
              </Field>
              <Field label={t("ชื่อของคุณ")}>
                <Input required value={f.ownerName} onChange={set("ownerName")} />
              </Field>
            </>
          )}
          <Field label={t("อีเมล")}>
            <Input required type="email" autoComplete="username" value={f.email} onChange={set("email")} />
          </Field>
          <Field label={t("รหัสผ่าน")} hint={mode === "signup" ? t("อย่างน้อย 8 ตัวอักษร") : undefined}>
            <Input required type="password" minLength={mode === "signup" ? 8 : 1} autoComplete={mode === "signup" ? "new-password" : "current-password"} value={f.password} onChange={set("password")} />
          </Field>
          <ErrorText error={submit.error} />
          <Button type="submit" className="w-full" loading={submit.isPending}>
            {mode === "login" ? t("เข้าสู่ระบบ") : t("สร้างศูนย์อาหาร")}
          </Button>
        </form>
        <MadeBy className="mt-6 text-center" />
      </Card>
    </div>
  );
}

/** The owner's areas; with one area, goes straight to it. */
export function AreaHome() {
  const { data: me, isLoading } = useAreaMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  // ?all=1 (from the header) shows the list even with one area, so another can be added
  const [params] = useSearchParams();
  const [f, setF] = useState({ name: "", slug: "" });
  const create = useMutation({
    mutationFn: () => api.post<{ id: string }>("/area/areas", f),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: ["area-me"] });
      navigate(`/area/${r.id}`);
    },
  });
  if (isLoading) return <FullPageSpinner />;
  if (!me) return <Navigate to="/area/login" replace />;
  if (me.areas.length === 1 && !adding && !params.has("all")) return <Navigate to={`/area/${me.areas[0].id}`} replace />;
  return (
    <Shell>
      <PageHeader title={t("ศูนย์อาหารของฉัน")} actions={<Button onClick={() => setAdding(true)}>{t("+ เพิ่มพื้นที่")}</Button>} />
      <div className="grid gap-3 sm:grid-cols-2">
        {me.areas.map((a) => (
          <Link key={a.id} to={`/area/${a.id}`}>
            <Card className="p-4 hover:border-brand">
              <div className="font-semibold">{a.name}</div>
              <div className="text-sm text-muted">/a/{a.slug}</div>
            </Card>
          </Link>
        ))}
      </div>
      <Modal open={adding} onClose={() => setAdding(false)} title={t("เพิ่มพื้นที่")}>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <Field label={t("ชื่อศูนย์อาหาร")}>
            <Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field label={t("ชื่อในลิงก์ (a-z, 0-9, -)")}>
            <Input required pattern="[a-z0-9][a-z0-9-]{1,30}[a-z0-9]" value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value.toLowerCase() })} />
          </Field>
          <ErrorText error={create.error} />
          <Button type="submit" className="w-full" loading={create.isPending}>
            {t("บันทึก")}
          </Button>
        </form>
      </Modal>
    </Shell>
  );
}

function QrCard({ areaName, slug, table }: { areaName: string; slug: string; table: AreaTable }) {
  const [img, setImg] = useState<string | null>(null);
  useEffect(() => {
    QRCode.toDataURL(areaTableUrl(slug, table.qrToken), { width: 480, margin: 1 }).then(setImg);
  }, [slug, table.qrToken]);
  return (
    <div className="flex break-inside-avoid flex-col items-center gap-2 bg-white p-4 text-center text-black">
      <div className="text-lg font-bold">{areaName}</div>
      {img && <img src={img} alt={t("QR สั่งอาหาร")} className="h-48 w-48" />}
      <div className="text-2xl font-bold">{t("โต๊ะ {0}", table.name)}</div>
      <div className="text-sm">{t("สแกนเพื่อสั่งอาหารได้ทุกร้าน")}</div>
    </div>
  );
}

/** One area: shops, tables and their QR codes, today's orders per shop. */
export function AreaPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const { data: me, isLoading: meLoading } = useAreaMe();
  const { data, error, isLoading } = useQuery({ queryKey: ["area", id], queryFn: () => api.get<AreaDetail>(`/area/areas/${id}`), enabled: !!me, refetchInterval: 60_000 });
  const refresh = () => qc.invalidateQueries({ queryKey: ["area", id] });
  const [invite, setInvite] = useState("");
  const [tableCount, setTableCount] = useState("10");
  const [qrFor, setQrFor] = useState<AreaTable | null>(null);
  const [printAll, setPrintAll] = useState(false);

  const inviteShop = useMutation({ mutationFn: () => api.post(`/area/areas/${id}/shops`, { slug: invite }), onSuccess: () => (setInvite(""), refresh()) });
  const removeShop = useMutation({ mutationFn: (shopId: string) => api.del(`/area/areas/${id}/shops/${shopId}`), onSuccess: refresh });
  const addTables = useMutation({
    mutationFn: () => {
      const start = (data?.tables.length ?? 0) + 1;
      const n = Math.min(100, Math.max(1, Number(tableCount) || 1));
      return api.post(`/area/areas/${id}/tables`, { names: Array.from({ length: n }, (_, i) => String(start + i)) });
    },
    onSuccess: refresh,
  });
  const updateTable = useMutation({
    mutationFn: (v: { id: string; name?: string; active?: boolean; regenerate?: boolean }) => api.patch(`/area/areas/${id}/tables/${v.id}`, v),
    onSuccess: refresh,
  });
  const removeTable = useMutation({ mutationFn: (tableId: string) => api.del(`/area/areas/${id}/tables/${tableId}`), onSuccess: refresh });

  if (meLoading || isLoading) return <FullPageSpinner />;
  if (!me) return <Navigate to="/area/login" replace />;
  if (error || !data) return <Shell>{error?.message ?? t("ไม่พบข้อมูล")}</Shell>;
  const { area, shops, tables } = data;
  const totals = shops.reduce((s, x) => ({ orders: s.orders + x.today.orders, sales: s.sales + x.today.sales }), { orders: 0, sales: 0 });
  const firstTable = tables.find((x) => x.active);

  return (
    <Shell title={area.name}>
      <div className="mb-4 grid grid-cols-3 gap-3">
        <Card className="p-4">
          <div className="text-sm text-muted">{t("ร้านในพื้นที่")}</div>
          <div className="text-2xl font-bold">{shops.filter((s) => s.status === "active").length}</div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-muted">{t("ออเดอร์ QR วันนี้")}</div>
          <div className="text-2xl font-bold">{totals.orders}</div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-muted">{t("ยอดสั่งวันนี้")}</div>
          <div className="text-2xl font-bold tabular-nums">{baht(totals.sales)}</div>
        </Card>
      </div>

      <Card className="mb-4 p-4">
        <h2 className="mb-1 text-lg font-semibold">{t("ร้านค้า")}</h2>
        <p className="mb-3 text-sm text-muted">{t("ชวนร้านด้วยลิงก์ร้าน (เช่น my-shop) — ร้านกดตอบรับที่ ตั้งค่า > ศูนย์อาหาร แล้วเมนูจะขึ้นใน QR ทันที")}</p>
        <form
          className="mb-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            inviteShop.mutate();
          }}
        >
          <Input required value={invite} onChange={(e) => setInvite(e.target.value)} placeholder={t("ลิงก์หรือชื่อร้าน เช่น my-shop")} />
          <Button type="submit" loading={inviteShop.isPending} className="shrink-0">
            {t("ชวนร้าน")}
          </Button>
        </form>
        <ErrorText error={inviteShop.error} />
        {shops.length === 0 ? (
          <Empty>{t("ยังไม่มีร้าน")}</Empty>
        ) : (
          <ul className="divide-y divide-line">
            {shops.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{s.name}</div>
                  <div className="text-sm text-muted">
                    {s.status === "active" ? t("วันนี้ {0} ออเดอร์ · {1}", s.today.orders, baht(s.today.sales)) : `/s/${s.slug}`}
                  </div>
                </div>
                {s.status === "invited" ? <Badge tone="warn">{t("รอร้านตอบรับ")}</Badge> : <Badge tone="ok">{t("รับออเดอร์")}</Badge>}
                <Button variant="ghost" size="sm" onClick={() => confirmThen(t("เอาร้าน {0} ออกจากพื้นที่?", s.name), () => removeShop.mutate(s.id))}>
                  {t("ลบ")}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h2 className="flex-1 text-lg font-semibold">{t("โต๊ะและ QR")}</h2>
          {firstTable && (
            <a href={areaTableUrl(area.slug, firstTable.qrToken)} target="_blank" rel="noopener" className="text-sm text-brand hover:underline">
              {t("ดูหน้าลูกค้า")}
            </a>
          )}
          {tables.length > 0 && (
            <Button variant="secondary" size="sm" onClick={() => setPrintAll(true)}>
              {t("พิมพ์ QR ทุกโต๊ะ")}
            </Button>
          )}
        </div>
        <form
          className="mb-3 flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            addTables.mutate();
          }}
        >
          <span className="whitespace-nowrap text-sm">{t("เพิ่มโต๊ะ")}</span>
          <div className="w-24 shrink-0">
            <Input type="number" min={1} max={100} value={tableCount} onChange={(e) => setTableCount(e.target.value)} />
          </div>
          <span className="text-sm">{t("โต๊ะ")}</span>
          <Button type="submit" loading={addTables.isPending}>
            {t("เพิ่ม")}
          </Button>
        </form>
        <ErrorText error={addTables.error ?? updateTable.error} />
        {tables.length === 0 ? (
          <Empty>{t("ยังไม่มีโต๊ะ")}</Empty>
        ) : (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {tables.map((x) => (
              <button key={x.id} onClick={() => setQrFor(x)} className={cx("h-16 rounded-xl border border-line bg-surface text-lg font-semibold hover:border-brand", !x.active && "opacity-40")}>
                {x.name}
              </button>
            ))}
          </div>
        )}
      </Card>

      {qrFor && (
        <Modal open onClose={() => setQrFor(null)} title={t("โต๊ะ {0}", qrFor.name)}>
          <div className="print-area">
            <QrCard areaName={area.name} slug={area.slug} table={tables.find((x) => x.id === qrFor.id) ?? qrFor} />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => window.print()}>
              {t("พิมพ์")}
            </Button>
            <Button variant="ghost" onClick={() => confirmThen(t("สร้าง QR ใหม่? QR เดิมที่พิมพ์ไว้จะใช้ไม่ได้"), () => updateTable.mutate({ id: qrFor.id, regenerate: true }))}>
              {t("สร้าง QR ใหม่")}
            </Button>
            <Button variant="ghost" onClick={() => updateTable.mutate({ id: qrFor.id, active: !qrFor.active }, { onSuccess: () => setQrFor(null) })}>
              {qrFor.active ? t("ปิดโต๊ะนี้") : t("เปิดโต๊ะนี้")}
            </Button>
            <Button variant="ghost" onClick={() => confirmThen(t("ลบโต๊ะ {0}?", qrFor.name), () => removeTable.mutate(qrFor.id, { onSuccess: () => setQrFor(null) }))}>
              {t("ลบ")}
            </Button>
          </div>
        </Modal>
      )}

      {printAll && (
        <Modal open onClose={() => setPrintAll(false)} title={t("พิมพ์ QR ทุกโต๊ะ")} wide>
          <Button className="mb-3 w-full" onClick={() => window.print()}>
            {t("พิมพ์")}
          </Button>
          <div className="print-area grid gap-2 sm:grid-cols-2">
            {tables
              .filter((x) => x.active)
              .map((x) => (
                <QrCard key={x.id} areaName={area.name} slug={area.slug} table={x} />
              ))}
          </div>
        </Modal>
      )}
    </Shell>
  );
}
