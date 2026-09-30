import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { currentButton, resumeButton } from "../lib/busy";
import { t } from "../lib/i18n";
import { Button, cx, Input } from "./ui";

/**
 * Styled replacements for the browser's confirm()/prompt()/alert(), which look out of place
 * (and show the site's address as the title). Promise-based, so call sites stay one-liners:
 *
 *   onClick={() => confirmThen(t("ลบโต๊ะนี้?"), () => del.mutate(), { danger: true })}
 */
type Tone = "danger" | "warn" | "info";
interface Base {
  message: string;
  title?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone: Tone;
  origin: HTMLButtonElement | null;
}
type Dialog =
  | (Base & { kind: "confirm"; resolve: (ok: boolean) => void })
  | (Base & { kind: "alert"; resolve: () => void })
  | (Base & { kind: "prompt"; placeholder?: string; defaultValue?: string; resolve: (value: string | null) => void });

let queue: Dialog[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const push = (d: Dialog) => {
  queue = [...queue, d];
  emit();
};
const shift = () => {
  queue = queue.slice(1);
  emit();
};

interface Options {
  title?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** red button + warning icon, for deleting/cancelling things */
  danger?: boolean;
}

/** Yes/no question. Resolves true when confirmed. */
export function ask(message: string, o: Options = {}): Promise<boolean> {
  return new Promise((resolve) => push({ kind: "confirm", message, ...o, tone: o.danger ? "danger" : "warn", origin: currentButton(), resolve }));
}

/**
 * Runs `then` only if the user confirms. Returns nothing on purpose: a Button whose onClick
 * returns a Promise shows a spinner, which shouldn't spin while the question is on screen.
 */
export function confirmThen(message: string, then: () => unknown, o: Options = {}): void {
  void ask(message, o).then((ok) => ok && then());
}

/** Asks for a line of text. Resolves null when cancelled or left empty. */
export function askText(message: string, o: Omit<Options, "danger"> & { placeholder?: string; defaultValue?: string } = {}): Promise<string | null> {
  return new Promise((resolve) => push({ kind: "prompt", message, ...o, tone: "info", origin: currentButton(), resolve }));
}

/** A message with a single OK button. */
export function notify(message: string, o: Omit<Options, "cancelLabel"> = {}): Promise<void> {
  return new Promise((resolve) => push({ kind: "alert", message, ...o, tone: o.danger ? "danger" : "info", origin: null, resolve }));
}

const ICON: Record<Tone, { glyph: string; ring: string }> = {
  danger: { glyph: "!", ring: "bg-danger/15 text-danger" },
  warn: { glyph: "?", ring: "bg-warn/20 text-warn" },
  info: { glyph: "i", ring: "bg-brand/15 text-brand" },
};

/** Rendered once at the app root. */
export function DialogHost() {
  const d = useSyncExternalStore(subscribe, () => queue[0]);
  const [text, setText] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!d) return;
    setText(d.kind === "prompt" ? (d.defaultValue ?? "") : "");
    // focus the answer, so Enter confirms and Escape cancels straight away
    requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>(d.kind === "prompt" ? "input" : "button[type=submit]")?.focus());
  }, [d]);

  if (!d) return null;

  const close = (ok: boolean) => {
    shift();
    if (d.kind === "confirm") {
      if (ok) resumeButton(d.origin);
      d.resolve(ok);
    } else if (d.kind === "prompt") {
      const v = text.trim();
      if (ok && v) resumeButton(d.origin);
      d.resolve(ok && v ? v : null);
    } else d.resolve();
  };
  const icon = ICON[d.tone];
  const single = d.kind === "alert";

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/50 p-0 backdrop-blur-[2px] animate-[fade-in_120ms_ease-out] sm:items-center sm:p-4"
      onMouseDown={() => close(false)}
      onKeyDown={(e) => e.key === "Escape" && close(false)}
    >
      <form
        ref={formRef}
        role={single ? "alertdialog" : "dialog"}
        aria-modal="true"
        aria-labelledby="dialog-title"
        onMouseDown={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          close(true);
        }}
        className="w-full rounded-t-2xl bg-surface p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl animate-[pop-in_160ms_ease-out] sm:max-w-sm sm:rounded-2xl"
      >
        <div className="flex flex-col items-center text-center">
          <div className={cx("mb-3 flex h-12 w-12 items-center justify-center rounded-full text-2xl font-bold", icon.ring)} aria-hidden>
            {icon.glyph}
          </div>
          <h2 id="dialog-title" className="text-lg font-semibold leading-snug">
            {d.title ?? d.message}
          </h2>
          {d.title && <p className="mt-1 whitespace-pre-line text-muted">{d.message}</p>}
        </div>
        {d.kind === "prompt" && <Input className="mt-4" value={text} placeholder={d.placeholder} onChange={(e) => setText(e.target.value)} />}
        <div className={cx("mt-6 grid gap-2", single ? "grid-cols-1" : "grid-cols-2")}>
          {!single && (
            <Button type="button" variant="secondary" onClick={() => close(false)}>
              {d.cancelLabel ?? t("ยกเลิก")}
            </Button>
          )}
          <Button type="submit" variant={d.tone === "danger" ? "danger" : "primary"} disabled={d.kind === "prompt" && !text.trim()}>
            {d.confirmLabel ?? (single ? t("ตกลง") : t("ยืนยัน"))}
          </Button>
        </div>
      </form>
    </div>
  );
}
