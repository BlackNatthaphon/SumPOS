import type { Mutation, QueryClient } from "@tanstack/react-query";

/**
 * Every button shows a spinner and ignores further presses while the request it started is
 * running — without each call site having to pass `loading`.
 *
 * A click (or form submit) marks its button as the "current" one for the rest of that task.
 * Mutations start synchronously inside the handler, so each new mutation is tied to the
 * button that started it; the button is busy until all of its mutations settle.
 */
let current: HTMLButtonElement | null = null;
const owner = new Map<Mutation<unknown, unknown, unknown, unknown>, HTMLButtonElement>();
const pending = new Map<HTMLButtonElement, number>();

function setCurrent(btn: HTMLButtonElement | null) {
  if (!btn || btn.disabled) return;
  current = btn;
  // cleared once the click/submit task is over (form submit runs after the click handlers)
  setTimeout(() => {
    if (current === btn) current = null;
  }, 0);
}

/**
 * For confirm dialogs: remember which button opened the dialog, then hand the spinner back
 * to it when the user presses OK (instead of the dialog's own OK button, which disappears).
 */
export const currentButton = () => current;
export const resumeButton = (btn: HTMLButtonElement | null) => setCurrent(btn);

export function markBusy(btn: HTMLElement, busy: boolean) {
  if (busy) {
    btn.style.setProperty("--busy-color", getComputedStyle(btn).color);
    btn.setAttribute("data-busy", "");
    btn.setAttribute("aria-busy", "true");
  } else {
    btn.removeAttribute("data-busy");
    btn.removeAttribute("aria-busy");
  }
}

function release(m: Mutation<unknown, unknown, unknown, unknown>) {
  const btn = owner.get(m);
  if (!btn) return;
  owner.delete(m);
  const left = (pending.get(btn) ?? 1) - 1;
  if (left > 0) pending.set(btn, left);
  else {
    pending.delete(btn);
    markBusy(btn, false);
  }
}

export function installBusyButtons(client: QueryClient) {
  document.addEventListener(
    "click",
    (e) => {
      const btn = (e.target as Element | null)?.closest?.("button") ?? null;
      // a busy button ignores presses (keyboard too; the mouse is stopped by CSS already)
      if (btn?.hasAttribute("data-busy")) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      setCurrent(btn);
    },
    true,
  );
  document.addEventListener(
    "submit",
    (e) => {
      const form = e.target as HTMLFormElement;
      setCurrent(((e as SubmitEvent).submitter as HTMLButtonElement | null) ?? form.querySelector<HTMLButtonElement>('button[type="submit"], button:not([type])'));
    },
    true,
  );

  client.getMutationCache().subscribe((event) => {
    const m = event.mutation as Mutation<unknown, unknown, unknown, unknown> | undefined;
    if (!m) return;
    if (event.type === "added" && current && m.state.status !== "success" && m.state.status !== "error") {
      owner.set(m, current);
      pending.set(current, (pending.get(current) ?? 0) + 1);
      markBusy(current, true);
      return;
    }
    if (event.type === "removed" || (event.type === "updated" && (m.state.status === "success" || m.state.status === "error"))) release(m);
  });
}
