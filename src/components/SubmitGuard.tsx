"use client";
import { useEffect } from "react";

/**
 * Stops double submits everywhere: once a form is sent, its buttons show "Saving…" and
 * further clicks are ignored until the page changes or the form shows a result.
 */
export function SubmitGuard({ saving }: { saving: string }) {
  useEffect(() => {
    const release = (form: HTMLFormElement) => {
      if (!form.dataset.busy) return;
      delete form.dataset.busy;
      form.querySelectorAll<HTMLButtonElement>("button[data-label]").forEach((b) => {
        b.innerHTML = b.dataset.label ?? b.innerHTML; delete b.dataset.label; b.classList.remove("is-saving"); b.removeAttribute("aria-busy");
      });
    };
    const onSubmit = (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement;
      if (!(form instanceof HTMLFormElement) || (form.method || "get").toLowerCase() === "get" && !form.getAttribute("action")?.startsWith("javascript")) {
        // plain GET filters (reports) aren't guarded
        if ((form.getAttribute("method") ?? "").toLowerCase() === "get") return;
      }
      if (form.dataset.busy) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      form.dataset.busy = "1";
      const btns = new Set<HTMLButtonElement>();
      if (e.submitter instanceof HTMLButtonElement) btns.add(e.submitter);
      form.querySelectorAll<HTMLButtonElement>("button:not([type=button]):not([type=reset])").forEach((b) => btns.add(b));
      // buttons outside the form that submit it (form="id")
      if (form.id) document.querySelectorAll<HTMLButtonElement>(`button[form="${form.id}"]`).forEach((b) => btns.add(b));
      btns.forEach((b) => {
        b.dataset.label = b.innerHTML; b.classList.add("is-saving"); b.setAttribute("aria-busy", "true");
        const short = (b.textContent ?? "").trim().length <= 2;
        b.innerHTML = short ? '<span class="spin"></span>' : `<span class="spin"></span> ${saving}`;
      });
      // the form stays on screen (e.g. an error came back) → let it be used again
      const t0 = Date.now();
      const errs = () => location.href + "|" + Array.from(document.querySelectorAll(".alert")).map((x) => x.textContent).join("¦");
      const before = errs();
      const tick = setInterval(() => {
        if (!form.isConnected || !form.dataset.busy) { clearInterval(tick); return; }
        if (errs() !== before || Date.now() - t0 > 30000) { clearInterval(tick); release(form); }
      }, 250);
    };
    const onShow = () => document.querySelectorAll<HTMLFormElement>("form[data-busy]").forEach(release);
    document.addEventListener("submit", onSubmit, true);
    window.addEventListener("pageshow", onShow);
    return () => { document.removeEventListener("submit", onSubmit, true); window.removeEventListener("pageshow", onShow); };
  }, [saving]);
  return null;
}
