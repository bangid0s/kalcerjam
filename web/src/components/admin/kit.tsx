"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./icons";

// ── Toasts ───────────────────────────────────────────────────────────────────────

type ToastKind = "ok" | "err" | "info";
type Toast = { id: number; kind: ToastKind; msg: string; action?: { label: string; run: () => void } };
type ToastFn = (kind: ToastKind, msg: string, action?: Toast["action"]) => void;

const ToastCtx = createContext<ToastFn>(() => {});
export const useToast = () => useContext(ToastCtx);

export function Toaster({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const seq = useRef(0);
  const drop = (id: number) => setItems((t) => t.filter((x) => x.id !== id));
  const push = useCallback<ToastFn>((kind, msg, action) => {
    const id = ++seq.current;
    setItems((t) => [...t.slice(-2), { id, kind, msg, action }]);
    setTimeout(() => drop(id), kind === "err" ? 9000 : action ? 7000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[70] flex flex-col items-center gap-2 p-4 pb-20 sm:bottom-2 sm:pb-4" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} role={t.kind === "err" ? "alert" : "status"}
            className={`kj-pop pointer-events-auto flex max-w-[min(32rem,100%)] items-center gap-3 rounded-xl py-2.5 pl-3.5 pr-2 text-sm font-semibold shadow-[0_10px_30px_-10px_rgba(0,0,0,.5)] ${t.kind === "err" ? "bg-stamp text-white" : "bg-ink text-paper"}`}>
            <Icon name={t.kind === "err" ? "alert" : t.kind === "ok" ? "check" : "info"} className={`h-4 w-4 ${t.kind === "ok" ? "text-kj" : ""}`} strokeWidth={2.4} />
            <span className="min-w-0 flex-1">{t.msg}</span>
            {t.action && (
              <button onClick={() => { t.action!.run(); drop(t.id); }} className="rounded-md bg-kj px-2.5 py-1 text-xs font-bold text-ink hover:bg-paper">{t.action.label}</button>
            )}
            <button onClick={() => drop(t.id)} aria-label="Dismiss" className="grid h-7 w-7 place-items-center rounded-md opacity-60 hover:bg-white/10 hover:opacity-100"><Icon name="x" className="h-3.5 w-3.5" /></button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ── Confirm dialog (replaces window.confirm) ────────────────────────────────────

type Ask = { title: string; body?: ReactNode; confirm: string; danger?: boolean };
const ConfirmCtx = createContext<(a: Ask) => Promise<boolean>>(async () => false);
export const useConfirm = () => useContext(ConfirmCtx);

export function ConfirmHost({ children }: { children: ReactNode }) {
  const [ask, setAsk] = useState<(Ask & { resolve: (v: boolean) => void }) | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  const open = useCallback((a: Ask) => new Promise<boolean>((resolve) => setAsk({ ...a, resolve })), []);
  useEffect(() => { if (ask) ref.current?.showModal(); }, [ask]);
  const close = (v: boolean) => { ask?.resolve(v); ref.current?.close(); setAsk(null); };
  return (
    <ConfirmCtx.Provider value={open}>
      {children}
      {ask && (
        <dialog ref={ref} onCancel={(e) => { e.preventDefault(); close(false); }} onClick={(e) => { if (e.target === ref.current) close(false); }}
          className="kj-pop m-auto w-[min(26rem,calc(100%-2rem))] rounded-2xl bg-white p-0 text-ink shadow-2xl backdrop:bg-ink/50 backdrop:backdrop-blur-[2px]">
          <div className="p-6">
            <h2 className="text-lg font-bold leading-snug">{ask.title}</h2>
            {ask.body && <div className="mt-2 text-sm text-ink/65">{ask.body}</div>}
          </div>
          <div className="flex justify-end gap-2 border-t border-ink/10 bg-paper/60 px-6 py-3">
            <button onClick={() => close(false)} className="rounded-lg px-4 py-2 text-sm font-semibold hover:bg-ink/10">Cancel</button>
            <button autoFocus onClick={() => close(true)} className={`rounded-lg px-4 py-2 text-sm font-bold ${ask.danger ? "bg-stamp text-white hover:bg-ink" : "bg-ink text-paper hover:bg-kj hover:text-ink"}`}>{ask.confirm}</button>
          </div>
        </dialog>
      )}
    </ConfirmCtx.Provider>
  );
}

// ── Small controls ─────────────────────────────────────────────────────────────

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${checked ? "bg-ink" : "bg-ink/20"}`}>
      <span className={`inline-block h-5 w-5 rounded-full shadow transition-transform ${checked ? "translate-x-[22px] bg-kj" : "translate-x-0.5 bg-white"}`} />
    </button>
  );
}

export function Kbd({ children, dark = false }: { children: ReactNode; dark?: boolean }) {
  return <kbd className={`rounded border px-1.5 py-px font-sans text-[11px] font-semibold ${dark ? "border-paper/20 text-paper/60" : "border-ink/20 text-ink/50"}`}>{children}</kbd>;
}

/** ⌘ on Apple keyboards, Ctrl elsewhere. */
export function useModKey() {
  const [mod, setMod] = useState("Ctrl");
  useEffect(() => { const t = setTimeout(() => { if (/Mac|iPhone|iPad/.test(navigator.platform)) setMod("⌘"); }, 0); return () => clearTimeout(t); }, []);
  return mod;
}

/** Time the view mounted: a stable "now" for relative dates during render. */
export function useNow() {
  const [now] = useState(() => Date.now());
  return now;
}
