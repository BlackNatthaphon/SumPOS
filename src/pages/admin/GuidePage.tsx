import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router";
import type { Permission } from "../../../shared/permissions";
import type { Feature } from "../../../shared/features";
import type { Lang } from "../../../shared/i18n";
import { useCan } from "../../lib/auth";
import { useFeatures } from "../../lib/features";
import { LANG, t } from "../../lib/i18n";
import { cx, Input, PageHeader } from "../../components/ui";
// Long-form help text lives in a content file with both languages side by side,
// so the guide can switch language on the spot without reloading the app.
import guide from "../../content/guide.json";

type Text = Record<Lang, string>;
type List = Record<Lang, string[]>;
interface Topic {
  id: string;
  group: string;
  icon: string;
  path: string;
  perm?: Permission;
  feature?: Feature;
  title: Text;
  intro: Text;
  steps: List;
  tips?: List;
}
const GROUPS = guide.groups as { id: string; title: Text }[];
const TOPICS = guide.topics as Topic[];
const UI = guide.ui as Record<keyof typeof guide.ui, Text>;

/** "คู่มือการใช้งาน": how to use every page, in Thai and English. */
export function GuidePage() {
  const can = useCan();
  const features = useFeatures();
  const { hash } = useLocation();
  const [lang, setLang] = useState<Lang>(LANG);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(hash.slice(1) || null);

  // deep link (/admin/guide#menu): open that topic and scroll to it
  useEffect(() => {
    const id = hash.slice(1);
    if (!id) return;
    setOpen(id);
    requestAnimationFrame(() => document.getElementById(`guide-${id}`)?.scrollIntoView({ block: "start" }));
  }, [hash]);

  const topics = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return TOPICS;
    // search both languages, so a Thai word finds the topic even in the English view
    return TOPICS.filter((x) =>
      [x.title.th, x.title.en, x.intro.th, x.intro.en, ...x.steps.th, ...x.steps.en, ...(x.tips?.th ?? []), ...(x.tips?.en ?? [])].some((s) => s.toLowerCase().includes(needle)),
    );
  }, [q]);

  return (
    <>
      <PageHeader
        title={t("📖 คู่มือการใช้งาน")}
        actions={
          <div className="flex rounded-full border border-line bg-surface p-1" role="group" aria-label={t("ภาษาคู่มือ")}>
            {(["th", "en"] as const).map((l) => (
              <button key={l} onClick={() => setLang(l)} className={cx("h-8 rounded-full px-4 text-sm font-medium", lang === l ? "bg-fg text-bg" : "text-muted")}>
                {UI.langName[l]}
              </button>
            ))}
          </div>
        }
      />
      <Input className="mb-4" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={UI.search[lang]} />

      {!topics.length && <p className="py-10 text-center text-muted">{UI.noResults[lang]}</p>}

      {GROUPS.map((g) => {
        const list = topics.filter((x) => x.group === g.id);
        if (!list.length) return null;
        return (
          <section key={g.id} className="mb-6">
            <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">{g.title[lang]}</h2>
            <ul className="space-y-2">
              {list.map((x) => {
                const isOpen = open === x.id || !!q.trim();
                const locked = x.feature && !features.has(x.feature);
                const allowed = !x.perm || can(x.perm);
                return (
                  <li key={x.id} id={`guide-${x.id}`} className="scroll-mt-4 overflow-hidden rounded-xl border border-line bg-surface">
                    <button onClick={() => setOpen(isOpen && !q.trim() ? null : x.id)} className="flex w-full items-center gap-3 p-4 text-left hover:bg-surface-2" aria-expanded={isOpen}>
                      <span className="text-2xl" aria-hidden>
                        {x.icon}
                      </span>
                      <span className="min-w-0 flex-1 font-semibold">
                        {x.title[lang]}
                        {locked && <span className="ml-2 text-xs font-normal text-muted">🔒 {UI.locked[lang]}</span>}
                      </span>
                      <span className={cx("text-muted transition", isOpen && "rotate-180")} aria-hidden>
                        ▾
                      </span>
                    </button>
                    {isOpen && (
                      <div className="space-y-4 border-t border-line p-4">
                        <p className="text-muted">{x.intro[lang]}</p>
                        <ol className="space-y-2">
                          {x.steps[lang].map((s, i) => (
                            <li key={i} className="flex gap-3">
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-bold text-brand-fg">{i + 1}</span>
                              <span>{s}</span>
                            </li>
                          ))}
                        </ol>
                        {!!x.tips?.[lang].length && (
                          <div className="rounded-lg bg-surface-2 p-3 text-sm">
                            <div className="mb-1 font-semibold">💡 {UI.tips[lang]}</div>
                            <ul className="list-disc space-y-1 pl-5">
                              {x.tips[lang].map((s, i) => (
                                <li key={i}>{s}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {allowed && !locked && (
                          <Link to={x.path} className="inline-flex h-10 items-center rounded-lg bg-brand px-4 font-medium text-brand-fg">
                            {UI.go[lang]}
                          </Link>
                        )}
                        {locked && can("billing.manage") && (
                          <Link to="/admin/billing" className="inline-flex h-10 items-center rounded-lg border border-line px-4 font-medium">
                            {UI.plans[lang]}
                          </Link>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </>
  );
}
