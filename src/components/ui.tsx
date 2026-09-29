import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type MouseEvent,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { t } from "../lib/i18n";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

type Variant = "primary" | "secondary" | "ghost" | "danger";
const VARIANTS: Record<Variant, string> = {
  primary: "bg-brand text-brand-fg hover:brightness-110",
  secondary: "bg-surface-2 text-fg hover:brightness-95 dark:hover:brightness-125 border border-line",
  ghost: "text-fg hover:bg-surface-2",
  danger: "bg-danger text-white hover:brightness-110",
};

/**
 * Shows a spinner while `loading`, or while a Promise returned by `onClick` is pending.
 * Buttons that start a react-query mutation get the same spinner automatically (lib/busy.ts).
 */
export function Button({
  variant = "primary",
  size = "md",
  className,
  loading,
  children,
  onClick,
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> & {
  variant?: Variant;
  size?: "sm" | "md" | "lg";
  loading?: boolean;
  onClick?: (e: MouseEvent<HTMLButtonElement>) => unknown;
}) {
  const [running, setRunning] = useState(false);
  const busy = !!loading || running;
  const ref = useRef<HTMLButtonElement>(null);
  // the spinner takes the button's text colour, read before it is made transparent
  useLayoutEffect(() => {
    if (busy && ref.current) ref.current.style.setProperty("--busy-color", getComputedStyle(ref.current).color);
  }, [busy]);
  return (
    <button
      {...props}
      ref={ref}
      onClick={(e) => {
        const result = onClick?.(e);
        if (result instanceof Promise) {
          setRunning(true);
          result.finally(() => setRunning(false)).catch(() => {});
        }
      }}
      disabled={props.disabled || busy}
      data-busy={busy || undefined}
      aria-busy={busy || undefined}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
        size === "sm" && "h-8 px-3 text-sm",
        size === "md" && "h-10 px-4",
        size === "lg" && "h-14 px-6 text-lg",
        VARIANTS[variant],
        className,
      )}
    >
      {children}
      {busy && <span className="sr-only">{t("กำลังทำงาน…")}</span>}
    </button>
  );
}

const fieldCls =
  "w-full h-10 rounded-lg border border-line bg-surface px-3 text-fg placeholder:text-muted focus:outline-2 focus:outline-brand focus:-outline-offset-1";

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(fieldCls, className)} />;
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...props} className={cx(fieldCls, className)}>
      {children}
    </select>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("rounded-xl border border-line bg-surface p-4", className)}>{children}</div>;
}

export function Badge({ tone = "neutral", children }: { tone?: "neutral" | "ok" | "warn" | "danger" | "brand"; children: ReactNode }) {
  const tones = {
    neutral: "bg-surface-2 text-muted",
    ok: "bg-ok/15 text-ok",
    warn: "bg-warn/15 text-warn",
    danger: "bg-danger/15 text-danger",
    brand: "bg-brand text-brand-fg",
  };
  return <span className={cx("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium", tones[tone])}>{children}</span>;
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        className={cx("w-full max-h-[92vh] overflow-auto rounded-t-2xl sm:rounded-2xl bg-surface p-5 shadow-xl", wide ? "sm:max-w-3xl" : "sm:max-w-md")}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button onClick={onClose} className="rounded-lg p-1 text-muted hover:bg-surface-2" aria-label={t("ปิด")}>
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  return <p className="text-sm text-danger">{error instanceof Error ? error.message : String(error)}</p>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border border-dashed border-line p-8 text-center text-muted">{children}</div>;
}

export function PageHeader({ title, actions }: { title: string; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export { cx };
