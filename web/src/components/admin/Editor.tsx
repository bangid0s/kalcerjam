"use client";

import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import type { ContentKey } from "@/lib/content";
import { MEDIA_BUCKET } from "@/lib/supabase-env";
import { Icon } from "./icons";
import { Switch, useToast } from "./kit";
import { at, fieldId, groupsFor, isT, labelFor, same, setAt, type Json, type Obj, type Path } from "./sections";
import { sb } from "./supabase";

// Form for any JSON-shaped content section. Shapes it understands:
//   {en, id}        → English / Bahasa pair (side by side, or one language at a time)
//   string          → text field (image picker for photo/image/logo keys, growing textarea for long copy)
//   number/boolean  → number (slider for overlay) / switch
//   array           → reorderable list: drag, move, duplicate, remove with undo
//   object          → group of the above, in a two-column grid on wide screens

export type LangMode = "both" | "en" | "id";
export type { Json };

const isImageKey = (k: string) => /(photo|image|logo)$/i.test(k);
const isLongKey = (k: string) => /(body|blurb|intro|description|paragraph|^a$|caption|note|info)/i.test(k);
const isLinkKey = (k: string) => /(url|path|video|link)$/i.test(k);
const isDateKey = (k: string) => /^(date|startDate|endDate)$/.test(k);

const FIELD_HELP: Record<string, string> = {
  logo: "Main logo: header, footer, sign-in screens, dashboards and the big screen. Transparent PNG/WebP or SVG works best. Empty = built-in logo.",
  lightLogo: "Optional dark version for light backgrounds (sign-in, big screen in light mode). Empty = the main logo turned solid black.",
  heroLogo: "The large logo in the home banner. Empty = the main logo.",
  heroLogoBlack: "On: the hero logo is drawn in solid black over the lime banner. Turn off for a full-colour logo.",
  heroYear: "The huge number behind the hero logo, e.g. 2027. Empty hides it.",
  crewLogo: "Organizer mark in the footer and on the About page. Empty = built-in Anak Kalcer logo.",
  faviconImage: "Icon in the browser tab and on phone home screens. Square PNG, 512×512. Empty = built-in icon.",
  shareImage: "Picture shown when the site is shared on WhatsApp, Instagram, X. 1200×630. Empty = the generated card with dates and city.",
  eventName: "Used in page titles (“Rules — Kalcer Jam 2027”) and search results.",
  seeAllPhotos: "{n} is replaced by the number of photos.",
  start: "When the countdown hits zero. Format 2027-07-26T10:00:00+07:00 (WIB is +07:00).",
  dates: "How the dates read on the site, e.g. 26—27.07.2027",
  path: "A page on this site, e.g. /2027/rules",
  day: "Which event day this category runs on",
  n: "Matches the Day number on categories",
  size: "How big the photo sits in the grid",
  venueMapUrl: "Google Maps → Share → Embed a map → copy only the src link",
  streamUrl: "YouTube embed link, e.g. https://www.youtube.com/embed/VIDEO_ID",
  rsvpOpen: "Off shows the “closed” message on the RSVP form instead of saving sign-ups.",
  googleLogin: "Shows “Continue with Google” on sign-in. Turn on the Google provider in Supabase Auth first.",
  showOnHome: "Show this tier's logos in the home page “Backed by” strip",
  statusButtonUrl: "Leave empty to keep the button disabled. /dashboard is where dancers sign up.",
  paymentInfo: "Shown to dancers on their dashboard next to the fee: bank, QRIS or PayPal details",
  qrisImage: "Your QRIS code as an image. Shown on the payment step so dancers can scan it straight away. Leave empty to hide.",
  paymentCheckNote: "Tells dancers how long checking a payment takes, under the Send button.",
  url: "Optional",
  video: "YouTube link (watch, youtu.be, shorts or embed). Plays muted on loop behind the hero. Empty = image only.",
  videoStart: "Second the video starts at, and loops back to (34 = 0:34). 0 = use the link's ?t= time, or the beginning.",
  overlay: "How much Kalcer green covers the hero media. Higher is easier to read.",
  slug: "Used in links and to match registrations. Changing it detaches existing entries.",
};
const LIMIT: Record<string, number> = { siteTitle: 60, siteDescription: 160 };
const limitFor = (k: string, path: Path) => LIMIT[k] ?? (path.includes("meta") ? (k === "title" ? 60 : k === "description" ? 160 : 0) : 0);

const SINGULAR: Record<string, string> = { people: "person", next: "battle", history: "year", rundown: "slot", main: "link", more: "link", battle: "rule", conduct: "rule", years: "year", groups: "group" };
const singular = (k: string) => SINGULAR[k] ?? labelFor(k).toLowerCase().replace(/ies$/, "y").replace(/s$/, "");

/** Empty copy of a value's shape, used as the template for a new list item. */
function blank(v: Json): Json {
  if (typeof v === "string") return "";
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return false;
  if (Array.isArray(v)) return [];
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, blank(x)]));
  return null;
}

/** Like at(), but falls back to an array's first item so list templates can come from the defaults. */
function sampleAt(root: Json, path: Path): Json | undefined {
  let cur: Json | undefined = root;
  for (const p of path) {
    if (cur == null || typeof cur !== "object") return undefined;
    cur = (cur as Obj)[p as string] ?? (Array.isArray(cur) ? (cur as Json[])[0] : undefined);
  }
  return cur;
}

function summary(v: Json, i: number): string {
  if (typeof v === "string") return v || `Item ${i + 1}`;
  if (isT(v)) return v.en || v.id || `Item ${i + 1}`;
  if (v && typeof v === "object" && !Array.isArray(v)) {
    const parts: string[] = [];
    for (const k of ["time", "date", "year", "code", "name", "title", "q", "tier", "group", "label", "what", "a", "alt", "value"]) {
      const f = (v as Obj)[k];
      const s = typeof f === "string" ? f : isT(f) ? f.en || f.id : "";
      if (s) parts.push(s);
      if (parts.length === 2) break;
    }
    if (parts.length) return parts.join("  ·  ");
  }
  return `Item ${i + 1}`;
}
const thumbOf = (v: Json) => (v && typeof v === "object" && !Array.isArray(v) ? (Object.entries(v).find(([k, x]) => isImageKey(k) && typeof x === "string" && x)?.[1] as string | undefined) : undefined);

type Ctx = { lang: LangMode; orig: Json; defaults: Json; set: (p: Path, v: Json) => void; focus?: Path };
const EdCtx = createContext<Ctx>(null as unknown as Ctx);

const inputCls = "w-full rounded-lg border border-ink/20 bg-white px-3 py-2 text-[15px] text-ink placeholder:text-ink/35 transition-colors hover:border-ink/40 focus:border-ink focus:outline-none focus:ring-2 focus:ring-kj";

export function Editor({ section, value, orig, defaults, onChange, lang, focus }: {
  section: ContentKey; value: Json; orig: Json; defaults: Json; onChange: (v: Json) => void; lang: LangMode; focus?: Path;
}) {
  const set = (path: Path, v: Json) => onChange(setAt(value, path, v));
  const groups = groupsFor(section, value);
  const obj = value as Obj;
  return (
    <EdCtx.Provider value={{ lang, orig, defaults, set, focus }}>
      <div className="space-y-5">
        {groups.map((g) => {
          const edits = g.keys.reduce((n, k) => n + countChanges(obj[k], at(orig, [k])), 0);
          return (
            <section key={g.id} id={`g-${g.id}`} data-group={g.id} className="scroll-mt-36 rounded-2xl border border-ink/10 bg-white">
              <header className="flex items-center gap-2 border-b border-ink/10 px-4 py-3 md:px-6">
                <h2 className="text-[15px] font-bold">{g.title}</h2>
                {edits > 0 && <span className="rounded-full bg-kj px-2 py-px text-[11px] font-bold">{edits} edited</span>}
              </header>
              <div className="grid gap-x-5 gap-y-5 px-4 py-5 md:grid-cols-2 md:px-6">
                {g.keys.map((k) => <Node key={k} k={k} v={obj[k]} path={[k]} bare={g.keys.length === 1} />)}
              </div>
            </section>
          );
        })}
      </div>
    </EdCtx.Provider>
  );
}

/** Number of leaf fields that differ from the saved version. */
export function countChanges(a: Json | undefined, b: Json | undefined): number {
  if (same(a, b)) return 0;
  if (isT(a) || a === null || typeof a !== "object" || b === null || typeof b !== "object" || b === undefined) return 1;
  if (Array.isArray(a) !== Array.isArray(b)) return 1;
  // Items added, removed or reordered: count the list as one edit rather than every shifted item.
  if (Array.isArray(a)) return a.length !== (b as Json[]).length ? 1 : a.reduce<number>((n, x, i) => n + countChanges(x, (b as Json[])[i]), 0);
  const keys = new Set([...Object.keys(a), ...Object.keys(b as Obj)]);
  let n = 0;
  for (const k of keys) n += countChanges((a as Obj)[k], (b as Obj)[k]);
  return n;
}

/** Whether a node should take the full row in the two-column grid. */
function wide(k: string, v: Json) {
  if (isT(v)) return true;
  if (typeof v === "string") return isImageKey(k) || isLongKey(k) || isLinkKey(k) || v.length > 48;
  return typeof v === "object" && v !== null;
}

/** bare: the card title already names this node, so don't repeat its label. */
function Node({ k, v, path, bare = false }: { k: string; v: Json; path: Path; bare?: boolean }) {
  const { orig, set } = useContext(EdCtx);
  const before = at(orig, path);
  const leaf = v === null || typeof v !== "object" || isT(v);
  const changed = leaf && before !== undefined && !same(v, before);
  const revert = changed ? () => set(path, before as Json) : undefined;
  const span = wide(k, v) ? "md:col-span-2" : "";
  const label = k ? labelFor(k) : "";
  const help = FIELD_HELP[k];

  if (isT(v)) return <Wrap id={path} span={span} changed={changed}><TField label={label} help={help} k={k} v={v} path={path} revert={revert} /></Wrap>;

  if (typeof v === "string") {
    if (isImageKey(k)) return <Wrap id={path} span={span} changed={changed}><ImageField label={label} value={v} onChange={(nv) => set(path, nv)} revert={revert} /></Wrap>;
    return (
      <Wrap id={path} span={span} changed={changed}>
        <Label label={label} help={help} revert={revert} count={limitFor(k, path) ? { n: v.length, max: limitFor(k, path) } : undefined} />
        <StringInput k={k} v={v} onChange={(nv) => set(path, nv)} label={label} />
      </Wrap>
    );
  }

  if (typeof v === "number") {
    return (
      <Wrap id={path} span={k === "overlay" ? "md:col-span-2" : span} changed={changed}>
        <Label label={label} help={help} revert={revert} />
        {k === "overlay" ? (
          <div className="flex items-center gap-4">
            <input type="range" min={0} max={100} value={v} aria-label={label} onChange={(e) => set(path, Number(e.target.value))} className="h-2 flex-1 cursor-pointer accent-ink" />
            <span className="w-14 rounded-lg bg-paper px-2 py-1 text-center text-sm font-bold tabular-nums">{v}%</span>
          </div>
        ) : (
          <input type="number" value={v} aria-label={label} onChange={(e) => set(path, Number(e.target.value))} className={`${inputCls} max-w-36 tabular-nums`} />
        )}
      </Wrap>
    );
  }

  if (typeof v === "boolean") {
    return (
      <Wrap id={path} span="md:col-span-2" changed={changed}>
        <div className="flex items-start justify-between gap-4 rounded-xl bg-paper/70 px-4 py-3">
          <div>
            <p className="text-sm font-semibold">{label} <span className={`ml-1 text-xs font-bold ${v ? "text-ink" : "text-ink/40"}`}>{v ? "On" : "Off"}</span></p>
            {help && <p className="mt-0.5 text-xs text-ink/55">{help}</p>}
          </div>
          <div className="flex items-center gap-2">
            {revert && <RevertBtn onClick={revert} />}
            <Switch checked={v} onChange={(nv) => set(path, nv)} label={label} />
          </div>
        </div>
      </Wrap>
    );
  }

  if (Array.isArray(v)) return <div className="md:col-span-2" id={fieldId(path)}><ListNode k={k} v={v} path={path} bare={bare} /></div>;

  if (v && typeof v === "object") {
    const fields = Object.entries(v);
    const grid = (
      <div className="grid gap-x-5 gap-y-4 md:grid-cols-2">
        {fields.map(([ck, cv]) => <Node key={ck} k={ck} v={cv} path={[...path, ck]} />)}
      </div>
    );
    if (!label || bare) return <div id={fieldId(path)} className="md:col-span-2">{grid}</div>;
    return (
      <fieldset id={fieldId(path)} className="rounded-xl border border-ink/10 bg-paper/40 p-4 md:col-span-2">
        <legend className="px-1 text-sm font-bold">{label}</legend>
        {grid}
      </fieldset>
    );
  }
  return null;
}

function Wrap({ id, span, changed, children }: { id: Path; span: string; changed: boolean; children: ReactNode }) {
  return <div id={fieldId(id)} className={`min-w-0 scroll-mt-40 ${span} ${changed ? "kj-changed" : ""}`}>{children}</div>;
}

function Label({ label, help, revert, count, extra }: { label: string; help?: string; revert?: () => void; count?: { n: number; max: number }; extra?: ReactNode }) {
  if (!label && !revert) return null;
  return (
    <div className="mb-1.5 flex items-end justify-between gap-3">
      <span className="min-w-0">
        <span className="text-sm font-semibold">{label}</span>
        {help && <span className="block text-xs leading-snug text-ink/55">{help}</span>}
      </span>
      <span className="flex shrink-0 items-center gap-2">
        {extra}
        {count && <span className={`text-xs tabular-nums ${count.n > count.max ? "font-bold text-stamp" : "text-ink/40"}`}>{count.n}/{count.max}</span>}
        {revert && <RevertBtn onClick={revert} />}
      </span>
    </div>
  );
}

function RevertBtn({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} title="Undo this edit" className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold text-ink/55 hover:bg-ink/10 hover:text-ink">
      <Icon name="undo" className="h-3.5 w-3.5" /> Revert
    </button>
  );
}

function StringInput({ k, v, onChange, label, placeholder }: { k: string; v: string; onChange: (v: string) => void; label: string; placeholder?: string }) {
  if (k === "size") {
    return (
      <div className="inline-flex rounded-lg bg-paper p-1" role="radiogroup" aria-label={label}>
        {["normal", "tall", "wide"].map((s) => (
          <button key={s} type="button" role="radio" aria-checked={v === s} onClick={() => onChange(s)}
            className={`rounded-md px-3 py-1.5 text-sm font-semibold capitalize ${v === s ? "bg-ink text-paper" : "text-ink/60 hover:text-ink"}`}>{s}</button>
        ))}
      </div>
    );
  }
  if (isDateKey(k) && (v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v))) {
    return <input type="date" value={v} aria-label={label} onChange={(e) => onChange(e.target.value)} className={`${inputCls} max-w-52`} />;
  }
  if (isLinkKey(k)) {
    const href = /^(https?:\/\/|\/)/.test(v) ? v : "";
    return (
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Icon name="link" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/35" />
          <input value={v} aria-label={label} placeholder={placeholder ?? (k === "path" ? "/page" : "https://…")} onChange={(e) => onChange(e.target.value)} className={`${inputCls} pl-9`} />
        </div>
        {href && <a href={href} target="_blank" rel="noreferrer" title="Open link" className="grid w-10 place-items-center rounded-lg border border-ink/20 text-ink/60 hover:border-ink hover:text-ink"><Icon name="external" /></a>}
      </div>
    );
  }
  if (isLongKey(k) || v.length > 90) return <textarea value={v} aria-label={label} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={`${inputCls} kj-grow resize-y leading-relaxed`} />;
  return <input value={v} aria-label={label} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={inputCls} />;
}

function TField({ label, help, k, v, path, revert }: { label: string; help?: string; k: string; v: { en: string; id: string }; path: Path; revert?: () => void }) {
  const { lang, set } = useContext(EdCtx);
  const long = isLongKey(k) || v.en.length > 60 || v.id.length > 60;
  const missing = !!v.en.trim() !== !!v.id.trim() ? (v.en.trim() ? "id" : "en") : null;
  const max = limitFor(k, path);
  const shown = lang === "both" ? (["en", "id"] as const) : ([lang] as const);
  const field = (l: "en" | "id") => {
    const props = {
      value: v[l],
      "aria-label": `${label || "Text"} (${l === "en" ? "English" : "Bahasa Indonesia"})`,
      placeholder: lang !== "both" && l === "id" ? v.en : lang !== "both" && l === "en" ? v.id : undefined,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(path, { ...v, [l]: e.target.value }),
      className: `${inputCls} pl-11 ${long ? "kj-grow resize-y leading-relaxed" : ""} ${missing === l ? "border-gold bg-gold/10" : ""}`,
    };
    return (
      <label key={l} className="relative block">
        <span className={`pointer-events-none absolute left-2 top-2 rounded px-1.5 py-0.5 text-[10px] font-bold ${l === "en" ? "bg-ink text-paper" : "bg-kj text-ink"}`}>{l.toUpperCase()}</span>
        {long ? <textarea {...props} /> : <input {...props} />}
      </label>
    );
  };
  return (
    <>
      <Label label={label} help={help} revert={revert}
        count={max ? { n: Math.max(v.en.length, v.id.length), max } : undefined}
        extra={missing ? <span className="inline-flex items-center gap-1 rounded-md bg-gold/25 px-1.5 py-0.5 text-[11px] font-bold"><Icon name="alert" className="h-3 w-3" />{missing === "id" ? "No Indonesian" : "No English"}</span> : undefined} />
      <div className={`grid gap-2 ${lang === "both" ? "lg:grid-cols-2" : ""}`}>{shown.map(field)}</div>
      {lang === "id" && v.en && <p className="mt-1 truncate text-xs text-ink/45">EN: {v.en}</p>}
    </>
  );
}

function ListNode({ k, v, path, bare }: { k: string; v: Json[]; path: Path; bare?: boolean }) {
  const { set, defaults, orig, focus } = useContext(EdCtx);
  const toast = useToast();
  const [open, setOpen] = useState<Set<number>>(() => {
    // Open the item a jump-to target lives in, or the only item.
    const hit = focus && focus.length > path.length && path.every((p, i) => focus[i] === p) ? focus[path.length] : undefined;
    return new Set(typeof hit === "number" ? [hit] : v.length === 1 ? [0] : []);
  });
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const armed = useRef(false);
  const simple = v.every((x) => typeof x === "string" || isT(x));
  const before = at(orig, path);
  const listChanged = before !== undefined && !same(v, before);

  const template = (): Json => {
    const sample = v[0] ?? sampleAt(defaults, [...path, 0]);
    return sample === undefined ? "" : blank(sample);
  };
  const reorder = (from: number, to: number) => {
    if (from === to || to < 0 || to >= v.length) return;
    const copy = [...v];
    const [it] = copy.splice(from, 1);
    copy.splice(to, 0, it);
    set(path, copy);
    setOpen((o) => new Set([...o].map((i) => (i === from ? to : from < i && i <= to ? i - 1 : to <= i && i < from ? i + 1 : i))));
  };
  const remove = (i: number) => {
    const snapshot = v;
    set(path, v.filter((_, x) => x !== i));
    setOpen(new Set());
    toast("info", `Removed “${summary(v[i], i).slice(0, 40)}”`, { label: "Undo", run: () => set(path, snapshot) });
  };
  const duplicate = (i: number) => {
    const copy = [...v];
    copy.splice(i + 1, 0, structuredClone(v[i]));
    set(path, copy);
    setOpen(new Set([i + 1]));
  };
  const add = () => {
    set(path, [...v, template()]);
    setOpen((o) => new Set([...o, v.length]));
    setTimeout(() => document.getElementById(fieldId([...path, v.length]))?.querySelector<HTMLElement>("input,textarea")?.focus(), 50);
  };
  const toggle = (i: number) => setOpen((o) => { const n = new Set(o); if (n.has(i)) n.delete(i); else n.add(i); return n; });

  return (
    <div className={listChanged && simple ? "kj-changed" : ""}>
      {k && (
        <div className="mb-2 flex items-center justify-between gap-3">
          <span className="text-sm font-semibold">{bare ? `${v.length} ${v.length === 1 ? singular(k) : labelFor(k).toLowerCase()}` : labelFor(k)} {!bare && <span className="ml-1 rounded-full bg-ink/10 px-1.5 py-px text-xs font-bold text-ink/60">{v.length}</span>}
            {FIELD_HELP[k] && <span className="block text-xs font-normal text-ink/55">{FIELD_HELP[k]}</span>}</span>
          <span className="flex items-center gap-1">
            {listChanged && <RevertBtn onClick={() => set(path, before as Json)} />}
            {!simple && v.length > 1 && (
              <button type="button" onClick={() => setOpen(open.size ? new Set() : new Set(v.map((_, i) => i)))} className="rounded-md px-2 py-1 text-xs font-semibold text-ink/55 hover:bg-ink/10 hover:text-ink">
                {open.size ? "Collapse all" : "Expand all"}
              </button>
            )}
          </span>
        </div>
      )}
      {v.length === 0 && <p className="rounded-xl border border-dashed border-ink/20 px-4 py-5 text-center text-sm text-ink/50">Nothing here yet. Add the first {singular(k)}.</p>}
      <ol className="space-y-1.5">
        {v.map((item, i) => {
          const isOpen = open.has(i);
          const thumb = thumbOf(item);
          const itemChanged = before !== undefined && !same(item, at(orig, [...path, i]));
          return (
            <li key={i} id={fieldId([...path, i])} draggable
              onDragStart={(e) => { if (!armed.current) { e.preventDefault(); return; } e.dataTransfer.effectAllowed = "move"; setDrag({ from: i, over: i }); }}
              onDragOver={(e) => { if (!drag) return; e.preventDefault(); if (drag.over !== i) setDrag({ ...drag, over: i }); }}
              onDrop={(e) => { e.preventDefault(); if (drag) reorder(drag.from, i); setDrag(null); }}
              onDragEnd={() => { setDrag(null); armed.current = false; }}
              className={`group scroll-mt-40 rounded-xl border bg-white transition-shadow ${isOpen ? "border-ink/25 shadow-[0_6px_20px_-12px_rgba(0,0,0,.35)]" : "border-ink/12"} ${drag?.from === i ? "opacity-40" : ""} ${drag && drag.over === i && drag.from !== i ? "ring-2 ring-kj" : ""}`}>
              <div className={`flex items-center gap-1 px-1.5 py-1.5 ${simple ? "flex-wrap sm:flex-nowrap" : ""}`}>
                <span title="Drag to reorder" onPointerDown={() => (armed.current = true)} onPointerUp={() => (armed.current = false)}
                  className="grid h-8 w-6 shrink-0 cursor-grab place-items-center text-ink/30 hover:text-ink active:cursor-grabbing"><Icon name="grip" strokeWidth={3} /></span>
                {simple ? (
                  <div className="order-first w-full min-w-0 px-1 py-0.5 sm:order-none sm:w-auto sm:flex-1 sm:px-0"><SimpleItem v={item} path={[...path, i]} /></div>
                ) : (
                  <button type="button" onClick={() => toggle(i)} aria-expanded={isOpen} className="flex min-w-0 flex-1 items-center gap-2.5 py-1 text-left">
                    <Icon name="chevron" className={`h-3.5 w-3.5 text-ink/40 transition-transform ${isOpen ? "rotate-90" : ""}`} strokeWidth={2.4} />
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {thumb && <img src={thumb} alt="" className="h-7 w-7 rounded object-cover" />}
                    <span className="truncate text-sm font-semibold">{summary(item, i)}</span>
                    {itemChanged && <span className="h-2 w-2 shrink-0 rounded-full bg-kj ring-1 ring-ink/20" title="Edited" />}
                  </button>
                )}
                <span className="ml-auto flex shrink-0 items-center opacity-100 md:opacity-40 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                  <IconBtn label="Move up" icon="up" onClick={() => reorder(i, i - 1)} disabled={i === 0} />
                  <IconBtn label="Move down" icon="down" onClick={() => reorder(i, i + 1)} disabled={i === v.length - 1} />
                  {!simple && <IconBtn label="Duplicate" icon="copy" onClick={() => duplicate(i)} />}
                  <IconBtn label="Remove" icon="trash" onClick={() => remove(i)} danger />
                </span>
              </div>
              {!simple && isOpen && (
                <div className="border-t border-ink/10 px-4 py-4 md:px-5">
                  <Node k="" v={item} path={[...path, i]} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <button type="button" onClick={add} className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-ink/30 px-3 py-2 text-sm font-semibold text-ink/70 hover:border-ink hover:bg-kj hover:text-ink">
        <Icon name="plus" strokeWidth={2.4} /> Add {singular(k || "item")}
      </button>
    </div>
  );
}

function SimpleItem({ v, path }: { v: Json; path: Path }) {
  const { set, lang } = useContext(EdCtx);
  if (typeof v === "string") return <input value={v} aria-label="Item" onChange={(e) => set(path, e.target.value)} className={inputCls} />;
  if (!isT(v)) return null;
  const shown = lang === "both" ? (["en", "id"] as const) : ([lang] as const);
  return (
    <div className={`grid gap-1.5 ${lang === "both" ? "lg:grid-cols-2" : ""}`}>
      {shown.map((l) => {
        const long = v.en.length > 70 || v.id.length > 70;
        const props = {
          value: v[l], "aria-label": l === "en" ? "English" : "Bahasa Indonesia", placeholder: lang !== "both" ? (l === "id" ? v.en : v.id) : undefined,
          onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(path, { ...v, [l]: e.target.value }),
          className: `${inputCls} pl-11 ${long ? "kj-grow min-h-0 resize-y leading-relaxed" : ""} ${!!v.en.trim() !== !!v.id.trim() && !v[l].trim() ? "border-gold bg-gold/10" : ""}`,
        };
        return (
          <label key={l} className="relative block">
            <span className={`pointer-events-none absolute left-2 top-2 rounded px-1.5 py-0.5 text-[10px] font-bold ${l === "en" ? "bg-ink text-paper" : "bg-kj text-ink"}`}>{l.toUpperCase()}</span>
            {long ? <textarea {...props} /> : <input {...props} />}
          </label>
        );
      })}
    </div>
  );
}

function IconBtn({ icon, label, onClick, disabled, danger }: { icon: "up" | "down" | "copy" | "trash"; label: string; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled}
      className={`grid h-8 w-8 place-items-center rounded-md text-ink/70 disabled:opacity-20 ${danger ? "hover:bg-stamp hover:text-white" : "hover:bg-ink/10 hover:text-ink"}`}>
      <Icon name={icon} />
    </button>
  );
}

function ImageField({ label, value, onChange, revert }: { label: string; value: string; onChange: (v: string) => void; revert?: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const toast = useToast();
  const upload = async (file: File) => {
    if (!file.type.startsWith("image/")) { toast("err", "That file isn't an image. Use JPG, PNG, WebP or GIF."); return; }
    if (file.size > 10 * 1024 * 1024) { toast("err", "Images can be 10 MB at most. Export a smaller one and try again."); return; }
    setBusy(true);
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "jpg";
    const name = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${ext}`;
    const { error } = await sb().storage.from(MEDIA_BUCKET).upload(name, file, { cacheControl: "31536000", contentType: file.type });
    if (error) toast("err", `Upload failed: ${error.message}`);
    else { onChange(sb().storage.from(MEDIA_BUCKET).getPublicUrl(name).data.publicUrl); toast("ok", "Image uploaded"); }
    setBusy(false);
  };
  return (
    <div>
      <Label label={label} help="Drop an image here, upload one (10 MB max) or paste a link" revert={revert} />
      <div onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { const f = e.dataTransfer.files?.[0]; if (f) { e.preventDefault(); upload(f); } setOver(false); }}
        className={`flex flex-col gap-3 rounded-xl border-2 border-dashed p-3 transition-colors sm:flex-row sm:items-center ${over ? "border-ink bg-kj/30" : "border-ink/15"}`}>
        <button type="button" onClick={() => fileRef.current?.click()} className="relative grid h-28 w-full shrink-0 place-items-center overflow-hidden rounded-lg bg-paper-2 sm:w-40" aria-label="Choose image">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {value ? <img src={value} alt="" className="h-full w-full object-cover" /> : <span className="flex flex-col items-center gap-1 text-xs font-semibold text-ink/45"><Icon name="image" className="h-6 w-6" />No image</span>}
          {busy && <span className="absolute inset-0 grid place-items-center bg-white/80 text-xs font-bold">Uploading…</span>}
        </button>
        <div className="min-w-0 flex-1 space-y-2">
          <input value={value} placeholder="https://…" aria-label={`${label} link`} onChange={(e) => onChange(e.target.value)} className={inputCls} />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1.5 rounded-lg bg-ink px-3 py-1.5 text-sm font-semibold text-paper hover:bg-kj hover:text-ink disabled:opacity-50">
              <Icon name="upload" /> {busy ? "Uploading…" : value ? "Replace" : "Upload image"}
            </button>
            {value && <button type="button" onClick={() => onChange("")} className="rounded-lg px-3 py-1.5 text-sm font-semibold text-ink/60 hover:bg-ink/10 hover:text-ink">Remove</button>}
          </div>
        </div>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }} />
      </div>
    </div>
  );
}
