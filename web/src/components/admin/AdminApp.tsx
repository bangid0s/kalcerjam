"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { contentKeys, defaults, type ContentKey } from "@/lib/content";
import { mergeDeep } from "@/lib/merge";
import { refreshSiteContent } from "@/app/admin/actions";
import { Editor, countChanges, type LangMode } from "./Editor";
import { Icon, type IconName } from "./icons";
import { ConfirmHost, Kbd, Toaster, useConfirm, useModKey, useNow, useToast } from "./kit";
import { Rsvps } from "./Rsvps";
import { SECTIONS, fieldId, fieldIndex, groupsFor, missingTranslations, placeholders, same, timeAgo, trail, type Hit, type Json, type Path } from "./sections";
import { sb } from "./supabase";

type Saved = Partial<Record<ContentKey, { value: Json; updated_at: string; updated_by: string | null }>>;
type Drafts = Partial<Record<ContentKey, Json>>;
type View = ContentKey | "overview" | "rsvp";
type Jump = { path: Path; seq: number } | null;

const store = {
  get<T>(k: string, fallback: T): T { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; } },
  set(k: string, v: unknown) { try { if (v === undefined) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

type BrandLogo = { logo: string; logoOnLight: string; logoOnLightFilter: boolean };
const BrandCtx = createContext<BrandLogo>({ logo: "/brand/kj-letters.webp", logoOnLight: "/brand/kj-letters.webp", logoOnLightFilter: true });

/** Logo on a dark (ink) background, or on a light one. */
function BrandImg({ light = false, alt = "Kalcer Jam", className = "" }: { light?: boolean; alt?: string; className?: string }) {
  const b = useContext(BrandCtx);
  // eslint-disable-next-line @next/next/no-img-element -- CMS image from any host
  return <img src={light ? b.logoOnLight : b.logo} alt={alt} className={`object-contain ${light && b.logoOnLightFilter ? "brightness-0" : ""} ${className}`} />;
}

export function AdminApp(brand: BrandLogo) {
  return <BrandCtx.Provider value={brand}><AdminRoot /></BrandCtx.Provider>;
}

function AdminRoot() {
  return (
    <Toaster>
      <ConfirmHost>
        <Gate />
      </ConfirmHost>
    </Toaster>
  );
}

function Gate() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [adminCheck, setAdminCheck] = useState<{ email: string; ok: boolean } | null>(null);
  const email = (session?.user.email ?? "").toLowerCase();
  const isAdmin = adminCheck && adminCheck.email === email ? adminCheck.ok : null;

  useEffect(() => {
    sb().auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb().auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!email) return;
    sb().from("kj_admins").select("email,super").eq("email", email).then(({ data }) => setAdminCheck({ email, ok: !!data?.[0]?.super }));
  }, [email]);

  if (session === undefined) return <Splash>Loading the editor…</Splash>;
  if (!session) return <Login />;
  if (isAdmin === null) return <Splash>Checking your access…</Splash>;
  if (!isAdmin) {
    return (
      <div className="grid min-h-screen place-items-center bg-ink p-6 text-paper">
        <div className="max-w-md text-center">
          <p className="display text-5xl">Super admins only</p>
          <p className="mt-4 text-paper/70">You&apos;re signed in as <b className="text-paper">{session.user.email}</b>. Only super admins can edit the website. Event admins run the competition from the dashboard.</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/dashboard" className="btn btn-kj">Open dashboard</Link>
            <button onClick={() => sb().auth.signOut()} className="btn border-paper/40 text-paper hover:bg-paper hover:text-ink">Sign out</button>
          </div>
        </div>
      </div>
    );
  }
  return <Studio session={session} />;
}

function Splash({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-screen place-items-center bg-ink text-paper">
      <div className="flex flex-col items-center gap-4">
        <BrandImg className="w-28 animate-pulse" />
        <p className="text-sm text-paper/60">{children}</p>
      </div>
    </div>
  );
}

function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const { error } = await sb().auth.signInWithPassword({ email: email.trim(), password });
    if (error) setErr(error.message === "Invalid login credentials" ? "That email and password don't match. Check both and try again." : error.message);
    setBusy(false);
  };
  const field = "w-full rounded-lg border border-ink/25 px-3 py-2.5 focus:border-ink focus:outline-none focus:ring-2 focus:ring-kj";
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden bg-kj p-12 lg:flex lg:flex-col lg:justify-between">
        <BrandImg light alt="" className="max-h-24 w-44" />
        <p className="display max-w-lg text-[clamp(4rem,8vw,8rem)]">Site editor</p>
        <p className="max-w-sm text-sm font-semibold">Every word, photo and date on kalcerjam.com lives here. Changes go live the moment you save.</p>
      </div>
      <div className="grid place-items-center bg-paper p-6">
        <form onSubmit={submit} className="w-full max-w-sm">
          <BrandImg light className="mb-8 max-h-16 w-32 lg:hidden" />
          <h1 className="display text-5xl">Sign in</h1>
          <p className="mt-2 text-sm text-ink/60">Super admin accounts only.</p>
          <div className="mt-8 space-y-4">
            <label className="block"><span className="mb-1.5 block text-sm font-semibold">Email</span>
              <input type="email" required autoFocus autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={field} /></label>
            <label className="block"><span className="mb-1.5 block text-sm font-semibold">Password</span>
              <span className="relative block">
                <input type={show ? "text" : "password"} required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={`${field} pr-16`} />
                <button type="button" onClick={() => setShow(!show)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-xs font-semibold text-ink/60 hover:bg-ink/10">{show ? "Hide" : "Show"}</button>
              </span></label>
            {err && <p role="alert" className="rounded-lg bg-stamp/10 px-3 py-2 text-sm font-semibold text-stamp">{err}</p>}
            <button disabled={busy} className="btn btn-ink w-full disabled:opacity-50">{busy ? "Signing in…" : "Sign in"}</button>
          </div>
          <p className="mt-6 text-center text-sm text-ink/55">Running the event? <Link href="/dashboard" className="font-semibold text-ink underline">Go to the dashboard</Link></p>
        </form>
      </div>
    </div>
  );
}

// ── The editor ───────────────────────────────────────────────────────────────

function Studio({ session }: { session: Session }) {
  const email = session.user.email ?? "";
  const draftKey = `kj-admin-drafts:${email.toLowerCase()}`;
  const toast = useToast();
  const confirm = useConfirm();
  const mod = useModKey();

  const [view, setView] = useState<View>("overview");
  const [saved, setSaved] = useState<Saved>({});
  const [drafts, setDrafts] = useState<Drafts>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [lang, setLangState] = useState<LangMode>("both");
  const [preview, setPreviewState] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  const [jump, setJump] = useState<Jump>(null);
  const [previewSeq, setPreviewSeq] = useState(0);
  const [rsvpCount, setRsvpCount] = useState<number | null>(null);
  const restored = useRef(false);

  const setLang = (l: LangMode) => { setLangState(l); store.set("kj-admin-lang", l); };
  const setPreview = (p: boolean) => { setPreviewState(p); store.set("kj-admin-preview", p); };
  useEffect(() => {
    const t = setTimeout(() => { setLangState(store.get<LangMode>("kj-admin-lang", "both")); setPreviewState(store.get("kj-admin-preview", false)); }, 0);
    return () => clearTimeout(t);
  }, []);

  const fetchSaved = () => sb().from("kj_content").select("key,value,updated_at,updated_by");
  const apply = useCallback(({ data, error }: Awaited<ReturnType<typeof fetchSaved>>) => {
    if (error) toast("err", `Couldn't load the site content: ${error.message}`);
    else setSaved(Object.fromEntries((data ?? []).map((r) => [r.key, r])) as Saved);
    setLoading(false);
  }, [toast]);
  const load = async () => apply(await fetchSaved());
  useEffect(() => {
    fetchSaved().then(apply);
    sb().from("kj_rsvp").select("id", { count: "exact", head: true }).then(({ count }) => setRsvpCount(count ?? 0));
  }, [apply]);

  const base = useCallback((k: ContentKey): Json => mergeDeep(defaults[k], saved[k]?.value) as unknown as Json, [saved]);
  const current = useCallback((k: ContentKey): Json => drafts[k] ?? base(k), [drafts, base]);
  const dirtyKeys = useMemo(() => contentKeys.filter((k) => drafts[k] !== undefined), [drafts]);

  // Unsaved work survives a reload or a closed tab: drafts are kept in this browser until saved or discarded.
  useEffect(() => {
    if (loading || restored.current) return;
    restored.current = true;
    const kept = store.get<Drafts>(draftKey, {});
    const live = Object.fromEntries(Object.entries(kept).filter(([k, v]) => k in SECTIONS && !same(v as Json, base(k as ContentKey)))) as Drafts;
    const n = Object.keys(live).length;
    if (!n) return;
    const t = setTimeout(() => {
      setDrafts(live);
      toast("info", `Brought back unsaved edits in ${n} section${n > 1 ? "s" : ""} from last time`, { label: "Throw away", run: () => setDrafts({}) });
    }, 0);
    return () => clearTimeout(t);
  }, [loading, base, draftKey, toast]);
  useEffect(() => { if (restored.current) store.set(draftKey, dirtyKeys.length ? drafts : undefined); }, [drafts, dirtyKeys.length, draftKey]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirtyKeys.length) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirtyKeys.length]);

  const edit = (k: ContentKey, v: Json) => setDrafts((d) => {
    const n = { ...d };
    if (same(v, base(k))) delete n[k]; // edited back to what's saved: nothing to save
    else n[k] = v;
    return n;
  });

  const save = async (keys: ContentKey[]) => {
    const rows = keys.filter((k) => drafts[k] !== undefined).map((k) => ({ key: k, value: drafts[k] }));
    if (!rows.length || saving) return;
    setSaving(true);
    const { error } = await sb().from("kj_content").upsert(rows);
    if (error) { setSaving(false); toast("err", `Not saved: ${error.message}. Your edits are still here.`); return; }
    const res = await refreshSiteContent(session.access_token).catch(() => ({ ok: false }));
    setDrafts((d) => { const n = { ...d }; for (const r of rows) delete n[r.key as ContentKey]; return n; });
    await load();
    setSaving(false);
    setPreviewSeq((s) => s + 1);
    const what = rows.length === 1 ? SECTIONS[rows[0].key as ContentKey].label : `${rows.length} sections`;
    toast("ok", res.ok ? `${what} saved. The live site is updated.` : `${what} saved. The live site refreshes within a few minutes.`);
  };

  const discard = async (k: ContentKey) => {
    const n = countChanges(drafts[k], base(k));
    if (!(await confirm({ title: `Throw away ${n} edit${n === 1 ? "" : "s"} in ${SECTIONS[k].label}?`, body: "The section goes back to what's live on the site.", confirm: "Throw away", danger: true }))) return;
    setDrafts((d) => { const c = { ...d }; delete c[k]; return c; });
  };

  const reset = async (k: ContentKey) => {
    if (!(await confirm({ title: `Reset ${SECTIONS[k].label} to the original copy?`, body: "Everything saved for this section is deleted and the site shows the built-in text and images again. This can't be undone.", confirm: "Reset section", danger: true }))) return;
    const { error } = await sb().from("kj_content").delete().eq("key", k);
    if (error) { toast("err", `Couldn't reset: ${error.message}`); return; }
    await refreshSiteContent(session.access_token).catch(() => null);
    setDrafts((d) => { const c = { ...d }; delete c[k]; return c; });
    await load();
    setPreviewSeq((s) => s + 1);
    toast("ok", `${SECTIONS[k].label} reset to the original copy`);
  };

  const go = (v: View, path?: Path) => {
    setView(v);
    setMenuOpen(false);
    setPalette(false);
    setJump(path ? { path, seq: Date.now() } : null);
    if (!path) window.scrollTo(0, 0);
  };

  // After a jump: scroll to the field, flash it and put the cursor in it.
  useEffect(() => {
    if (!jump) return;
    const t = setTimeout(() => {
      const el = document.getElementById(fieldId(jump.path));
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.animate([{ backgroundColor: "rgb(182 240 4 / .5)" }, { backgroundColor: "transparent" }], { duration: 1400, easing: "ease-out" });
      el.querySelector<HTMLElement>("input,textarea,button[role=switch]")?.focus({ preventScroll: true });
    }, 80);
    return () => clearTimeout(t);
  }, [jump]);

  // Keyboard: Mod+S saves, Mod+K jumps.
  const saveRef = useRef(save);
  useEffect(() => { saveRef.current = save; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((p) => !p); }
      if (e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (view !== "overview" && view !== "rsvp" && drafts[view] !== undefined) saveRef.current([view]);
        else if (dirtyKeys.length) saveRef.current(dirtyKeys);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view, drafts, dirtyKeys]);

  const isSection = view !== "overview" && view !== "rsvp";
  const title = view === "overview" ? "Overview" : view === "rsvp" ? "Spectator RSVPs" : SECTIONS[view].label;
  const crumb = view === "overview" ? "Site editor" : view === "rsvp" ? "Data" : SECTIONS[view].group;
  const settingsNow = current("settings") as { rsvpOpen?: boolean; start?: string };

  return (
    <div className="min-h-screen bg-paper lg:grid lg:grid-cols-[16.5rem_1fr]">
      {menuOpen && <div className="fixed inset-0 z-40 bg-ink/50 lg:hidden" onClick={() => setMenuOpen(false)} />}
      <Sidebar open={menuOpen} view={view} go={go} drafts={drafts} email={email} mod={mod} rsvpCount={rsvpCount}
        onClose={() => setMenuOpen(false)} onSearch={() => { setMenuOpen(false); setPalette(true); }}
        dirty={dirtyKeys.length} saving={saving} onSaveAll={() => save(dirtyKeys)} />

      <div className="min-w-0">
        <header className="sticky top-0 z-30 border-b border-ink/10 bg-paper/90 backdrop-blur">
          <div className="flex items-center gap-3 px-4 py-3 md:px-8">
            <button className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-ink text-paper lg:hidden" onClick={() => setMenuOpen(true)} aria-label="Open sections"><Icon name="menu" /></button>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-ink/50">{crumb}</p>
              <h1 className="display truncate text-3xl md:text-4xl">{title}</h1>
            </div>
            {isSection && (
              <div className="flex shrink-0 items-center gap-2">
                <SaveState draft={drafts[view]} base={base(view)} saved={saved[view]} />
                <LangSwitch lang={lang} setLang={setLang} />
                <button onClick={() => setPreview(!preview)} aria-pressed={preview} title="Show the live page beside the editor"
                  className={`hidden h-10 items-center gap-2 rounded-lg px-3 text-sm font-semibold xl:inline-flex ${preview ? "bg-ink text-paper" : "border border-ink/15 bg-white hover:border-ink"}`}>
                  <Icon name="eye" /> Preview
                </button>
                <a href={previewHref(SECTIONS[view].preview, lang)} target="_blank" rel="noreferrer" title="Open the live page" className="grid h-10 w-10 place-items-center rounded-lg border border-ink/15 bg-white hover:border-ink xl:hidden"><Icon name="external" /></a>
                {drafts[view] !== undefined && <button onClick={() => discard(view)} className="hidden h-10 rounded-lg px-3 text-sm font-semibold text-ink/60 hover:bg-ink/10 hover:text-ink sm:block">Discard</button>}
                <button onClick={() => save([view])} disabled={drafts[view] === undefined || saving}
                  className="hidden h-10 items-center gap-2 rounded-lg bg-ink px-4 text-sm font-bold text-paper hover:bg-kj hover:text-ink disabled:bg-ink/15 disabled:text-ink/40 sm:inline-flex">
                  {saving ? "Saving…" : "Save"} {drafts[view] !== undefined && !saving && <Kbd dark>{mod} S</Kbd>}
                </button>
              </div>
            )}
          </div>
        </header>

        {view === "overview" ? (
          <div className="mx-auto max-w-5xl px-4 py-6 md:px-8 md:py-8">
            <Overview loading={loading} saved={saved} drafts={drafts} current={current} base={base} go={go} rsvpCount={rsvpCount}
              settings={settingsNow} dirtyKeys={dirtyKeys} saving={saving} onSaveAll={() => save(dirtyKeys)} mod={mod} openPalette={() => setPalette(true)} />
          </div>
        ) : view === "rsvp" ? (
          <div className="mx-auto max-w-5xl px-4 py-6 md:px-8 md:py-8">
            <Rsvps rsvpOpen={!!settingsNow.rsvpOpen} onOpenSettings={() => go("settings", ["rsvpOpen"])} />
          </div>
        ) : loading ? (
          <div className="mx-auto max-w-3xl space-y-4 px-4 py-8 md:px-8" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="h-40 animate-pulse rounded-2xl bg-ink/5" />)}</div>
        ) : (
          <div className={`flex gap-8 px-4 py-6 md:px-8 ${preview ? "xl:pr-0" : ""}`}>
            <div className={`min-w-0 flex-1 ${preview ? "max-w-3xl" : "mx-auto max-w-3xl"}`}>
              <SectionIntro k={view} saved={saved[view]} onReset={() => reset(view)} hits={placeholders(current(view))} go={(p) => go(view, p)} />
              <Editor key={`${view}:${jump?.seq ?? 0}`} section={view} value={current(view)} orig={base(view)} defaults={defaults[view] as unknown as Json}
                onChange={(v) => edit(view, v)} lang={lang} focus={jump?.path} />
              <div className="h-24" />
            </div>
            {preview ? (
              <PreviewPane path={SECTIONS[view].preview} lang={lang} seq={previewSeq} dirty={drafts[view] !== undefined} onClose={() => setPreview(false)} />
            ) : (
              <Outline k={view} value={current(view)} base={base(view)} />
            )}
          </div>
        )}

        {/* Phone save bar */}
        {isSection && drafts[view] !== undefined && (
          <div className="kj-pop fixed inset-x-0 bottom-0 z-30 flex items-center gap-2 border-t border-ink/10 bg-white/95 p-3 backdrop-blur sm:hidden">
            <p className="flex-1 text-sm font-semibold">{countChanges(drafts[view], base(view))} unsaved edits</p>
            <button onClick={() => discard(view)} className="rounded-lg px-3 py-2.5 text-sm font-semibold text-ink/60">Discard</button>
            <button onClick={() => save([view])} disabled={saving} className="rounded-lg bg-ink px-5 py-2.5 text-sm font-bold text-paper">{saving ? "Saving…" : "Save"}</button>
          </div>
        )}
      </div>

      {palette && <Palette onClose={() => setPalette(false)} go={go} current={current} />}
    </div>
  );
}

const previewHref = (path: string, lang: LangMode) => (lang === "id" ? `/id${path === "/" ? "" : path}` : path);

// ── Sidebar ─────────────────────────────────────────────────────────────────

function Sidebar({ open, view, go, drafts, email, mod, rsvpCount, onClose, onSearch, dirty, saving, onSaveAll }: {
  open: boolean; view: View; go: (v: View) => void; drafts: Drafts; email: string; mod: string; rsvpCount: number | null;
  onClose: () => void; onSearch: () => void; dirty: number; saving: boolean; onSaveAll: () => void;
}) {
  const item = (v: View, icon: IconName, label: string, right?: ReactNode) => (
    <button key={v} onClick={() => go(v)} aria-current={view === v ? "page" : undefined}
      className={`group flex w-full items-center gap-3 rounded-lg px-3 py-[7px] text-left text-sm font-semibold transition-colors ${view === v ? "bg-kj text-ink" : "text-paper/70 hover:bg-paper/10 hover:text-paper"}`}>
      <Icon name={icon} className={`h-[18px] w-[18px] ${view === v ? "" : "text-paper/45 group-hover:text-paper/80"}`} />
      <span className="flex-1 truncate">{label}</span>
      {right}
    </button>
  );
  const sectionItem = (k: ContentKey) => item(k, SECTIONS[k].icon, SECTIONS[k].label,
    drafts[k] !== undefined ? <span className={`h-2 w-2 rounded-full ${view === k ? "bg-ink" : "bg-kj"}`} title="Unsaved edits" /> : null);

  return (
    <aside className={`${open ? "translate-x-0" : "-translate-x-full"} kj-scroll fixed inset-y-0 left-0 z-50 flex w-[17rem] flex-col overflow-y-auto bg-ink text-paper transition-transform lg:sticky lg:top-0 lg:z-0 lg:h-screen lg:w-auto lg:translate-x-0`}>
      <div className="flex items-center justify-between px-5 pb-2 pt-5">
        <div>
          <BrandImg className="max-h-10 w-24" />
          <p className="mt-1 text-xs font-semibold text-paper/45">Site editor</p>
        </div>
        <button className="grid h-9 w-9 place-items-center rounded-lg hover:bg-paper/10 lg:hidden" onClick={onClose} aria-label="Close menu"><Icon name="x" /></button>
      </div>
      <div className="px-3 pt-3">
        <button onClick={onSearch} className="flex w-full items-center gap-2.5 rounded-lg border border-paper/15 px-3 py-2 text-sm text-paper/55 hover:border-paper/40 hover:text-paper">
          <Icon name="search" /> <span className="flex-1 text-left">Jump to…</span> <Kbd dark>{mod} K</Kbd>
        </button>
      </div>
      <nav className="flex-1 space-y-5 px-3 py-4" aria-label="Sections">
        <div className="space-y-0.5">{item("overview", "dashboard", "Overview")}</div>
        {(["Site", "Pages"] as const).map((g) => (
          <div key={g}>
            <p className="mb-1 px-3 text-xs font-semibold text-paper/35">{g}</p>
            <div className="space-y-0.5">{contentKeys.filter((k) => SECTIONS[k].group === g).map(sectionItem)}</div>
          </div>
        ))}
        <div>
          <p className="mb-1 px-3 text-xs font-semibold text-paper/35">Data</p>
          {item("rsvp", "inbox", "Spectator RSVPs", rsvpCount ? <span className={`text-xs tabular-nums ${view === "rsvp" ? "text-ink/60" : "text-paper/40"}`}>{rsvpCount}</span> : null)}
        </div>
      </nav>
      {dirty > 0 && (
        <div className="mx-3 mb-3 rounded-xl bg-paper/10 p-3">
          <p className="text-sm font-semibold">{dirty} section{dirty > 1 ? "s" : ""} with unsaved edits</p>
          <button onClick={onSaveAll} disabled={saving} className="mt-2 w-full rounded-lg bg-kj py-2 text-sm font-bold text-ink hover:bg-paper disabled:opacity-50">{saving ? "Saving…" : "Save all"}</button>
        </div>
      )}
      <div className="border-t border-paper/10 px-3 py-3 text-sm">
        <a href="/" target="_blank" className="flex items-center gap-3 rounded-lg px-3 py-2 font-semibold text-paper/70 hover:bg-paper/10 hover:text-paper"><Icon name="external" className="h-[18px] w-[18px] text-paper/45" /> View site</a>
        <Link href="/dashboard" className="flex items-center gap-3 rounded-lg px-3 py-2 font-semibold text-paper/70 hover:bg-paper/10 hover:text-paper"><Icon name="trophy" className="h-[18px] w-[18px] text-paper/45" /> Event dashboard</Link>
        <div className="mt-2 flex items-center gap-3 rounded-lg px-3 py-2">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-kj text-sm font-bold uppercase text-ink">{email.charAt(0)}</span>
          <span className="min-w-0 flex-1 truncate text-xs text-paper/55">{email}</span>
          <button onClick={() => sb().auth.signOut()} title="Sign out" aria-label="Sign out" className="grid h-8 w-8 place-items-center rounded-lg text-paper/55 hover:bg-paper/10 hover:text-paper"><Icon name="logout" /></button>
        </div>
      </div>
    </aside>
  );
}

// ── Header bits ─────────────────────────────────────────────────────────────

function SaveState({ draft, base, saved }: { draft: Json | undefined; base: Json; saved?: { updated_at: string; updated_by: string | null } }) {
  const n = draft === undefined ? 0 : countChanges(draft, base);
  if (n) return <span className="hidden items-center gap-2 whitespace-nowrap text-sm font-semibold md:inline-flex"><span className="h-2 w-2 rounded-full bg-kj ring-2 ring-ink/15" />{n} unsaved edit{n > 1 ? "s" : ""}</span>;
  return (
    <span className="hidden items-center gap-1.5 whitespace-nowrap text-sm text-ink/50 2xl:inline-flex" title={saved ? new Date(saved.updated_at).toLocaleString() : undefined}>
      <Icon name="check" strokeWidth={2.4} /> {saved ? `Saved ${timeAgo(saved.updated_at)}` : "Original copy"}
    </span>
  );
}

function LangSwitch({ lang, setLang }: { lang: LangMode; setLang: (l: LangMode) => void }) {
  const opts: [LangMode, string, string][] = [["both", "EN + ID", "Both languages side by side"], ["en", "EN", "English only"], ["id", "ID", "Bahasa Indonesia only, English shown as a guide"]];
  return (
    <div className="hidden h-10 items-center rounded-lg border border-ink/15 bg-white p-1 md:inline-flex" role="radiogroup" aria-label="Languages shown">
      {opts.map(([v, l, tip]) => (
        <button key={v} role="radio" aria-checked={lang === v} title={tip} onClick={() => setLang(v)}
          className={`h-full rounded-md px-2.5 text-xs font-bold ${lang === v ? "bg-ink text-paper" : "text-ink/55 hover:text-ink"}`}>{l}</button>
      ))}
    </div>
  );
}

function SectionIntro({ k, saved, onReset, hits, go }: { k: ContentKey; saved?: { updated_at: string; updated_by: string | null }; onReset: () => void; hits: Hit[]; go: (p: Path) => void }) {
  return (
    <div className="mb-5 space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
        <p className="text-ink/65">{SECTIONS[k].hint ?? "Edit the fields, then save. EN is English, ID is Bahasa Indonesia."}</p>
        <p className="text-xs text-ink/45">
          {saved ? <>Saved {timeAgo(saved.updated_at)}{saved.updated_by ? ` by ${saved.updated_by.split("@")[0]}` : ""} · <button onClick={onReset} className="underline hover:text-stamp">Reset to original</button></> : "Showing the original copy"}
        </p>
      </div>
      {hits.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-gold/20 px-4 py-2.5 text-sm">
          <Icon name="alert" />
          <span className="font-semibold">{hits.length} field{hits.length > 1 ? "s" : ""} still hold{hits.length > 1 ? "" : "s"} placeholder text</span>
          <button onClick={() => go(hits[0].path)} className="font-semibold underline">Go to the first</button>
        </div>
      )}
    </div>
  );
}

/** "On this page" rail with scroll-spy. */
function Outline({ k, value, base }: { k: ContentKey; value: Json; base: Json }) {
  const groups = groupsFor(k, value);
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    const els = [...document.querySelectorAll<HTMLElement>("[data-group]")];
    const io = new IntersectionObserver((entries) => {
      const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (top) setActive(top.target.getAttribute("data-group"));
    }, { rootMargin: "-140px 0px -55% 0px" });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [k, groups.length]);
  if (groups.length < 2) return null;
  const obj = value as Record<string, Json>;
  const b = base as Record<string, Json>;
  return (
    <nav aria-label="On this page" className="sticky top-28 hidden max-h-[calc(100vh-8rem)] w-52 shrink-0 self-start overflow-y-auto xl:block">
      <p className="mb-2 text-xs font-semibold text-ink/45">On this page</p>
      <ul className="space-y-0.5 border-l border-ink/10">
        {groups.map((g) => {
          const edited = g.keys.some((key) => !same(obj[key], b?.[key]));
          return (
            <li key={g.id}>
              <a href={`#g-${g.id}`} onClick={(e) => { e.preventDefault(); document.getElementById(`g-${g.id}`)?.scrollIntoView({ behavior: "smooth" }); }}
                className={`-ml-px flex items-center gap-2 border-l-2 py-1 pl-3 text-sm ${active === g.id ? "border-ink font-semibold text-ink" : "border-transparent text-ink/55 hover:text-ink"}`}>
                <span className="truncate">{g.title}</span>
                {edited && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-kj ring-1 ring-ink/25" />}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function PreviewPane({ path, lang, seq, dirty, onClose }: { path: string; lang: LangMode; seq: number; dirty: boolean; onClose: () => void }) {
  const [device, setDevice] = useState<"desktop" | "phone">("desktop");
  const [reload, setReload] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  const src = previewHref(path, lang);
  const frameKey = `${src}:${seq}:${reload}`;
  const [loaded, setLoaded] = useState("");
  const frameW = device === "desktop" ? 1280 : 390;
  const scale = Math.min(1, w / frameW);
  return (
    <aside className="sticky top-[73px] hidden h-[calc(100vh-73px)] min-w-0 flex-1 flex-col border-l border-ink/10 bg-paper-2/60 xl:flex">
      <div className="flex items-center gap-2 border-b border-ink/10 px-4 py-2">
        <p className="min-w-0 flex-1 truncate text-xs text-ink/55"><b className="text-ink">Live page</b> {dirty ? "· save to see your edits here" : ""}</p>
        <div className="inline-flex rounded-lg bg-white p-0.5">
          {(["desktop", "phone"] as const).map((d) => (
            <button key={d} onClick={() => setDevice(d)} aria-pressed={device === d} title={d === "desktop" ? "Desktop" : "Phone"} className={`grid h-7 w-8 place-items-center rounded-md ${device === d ? "bg-ink text-paper" : "text-ink/50 hover:text-ink"}`}><Icon name={d} /></button>
          ))}
        </div>
        <button onClick={() => setReload((r) => r + 1)} title="Reload" className="grid h-8 w-8 place-items-center rounded-md text-ink/55 hover:bg-ink/10 hover:text-ink"><Icon name="refresh" /></button>
        <a href={src} target="_blank" rel="noreferrer" title="Open in a new tab" className="grid h-8 w-8 place-items-center rounded-md text-ink/55 hover:bg-ink/10 hover:text-ink"><Icon name="external" /></a>
        <button onClick={onClose} title="Close preview" className="grid h-8 w-8 place-items-center rounded-md text-ink/55 hover:bg-ink/10 hover:text-ink"><Icon name="x" /></button>
      </div>
      <div ref={box} className="relative flex-1 overflow-hidden p-0">
        <div className="absolute left-1/2 top-0 origin-top" style={{ width: frameW, height: `${100 / scale}%`, transform: `translateX(-50%) scale(${scale})` }}>
          <iframe key={frameKey} src={src} title="Live page preview" onLoad={() => setLoaded(frameKey)} className={`h-full w-full bg-white ${device === "phone" ? "border-x border-ink/10" : ""}`} />
        </div>
        {loaded !== frameKey && <div className="absolute inset-0 grid place-items-center bg-paper-2/80 text-sm font-semibold text-ink/55">Loading the page…</div>}
      </div>
    </aside>
  );
}

// ── Overview ───────────────────────────────────────────────────────────────

function Overview({ loading, saved, drafts, current, base, go, rsvpCount, settings, dirtyKeys, saving, onSaveAll, mod, openPalette }: {
  loading: boolean; saved: Saved; drafts: Drafts; current: (k: ContentKey) => Json; base: (k: ContentKey) => Json; go: (v: View, p?: Path) => void;
  rsvpCount: number | null; settings: { rsvpOpen?: boolean; start?: string }; dirtyKeys: ContentKey[]; saving: boolean; onSaveAll: () => void; mod: string; openPalette: () => void;
}) {
  const now = useNow();
  const scan = useMemo(() => contentKeys.map((k) => ({ k, hits: placeholders(current(k)), missing: missingTranslations(current(k)) })), [current]);
  if (loading) return <div className="space-y-4" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="h-32 animate-pulse rounded-2xl bg-ink/5" />)}</div>;

  const clean = scan.filter((s) => !s.hits.length).length;
  const todo = scan.filter((s) => s.hits.length).sort((a, b) => b.hits.length - a.hits.length);
  const totalHits = todo.reduce((n, s) => n + s.hits.length, 0);
  const missing = scan.filter((s) => s.missing.length);
  const days = settings.start ? Math.ceil((new Date(settings.start).getTime() - now) / 86400000) : null;
  const recent = contentKeys.filter((k) => saved[k]).sort((a, b) => saved[b]!.updated_at.localeCompare(saved[a]!.updated_at)).slice(0, 5);

  return (
    <div className="space-y-6">
      {/* Status strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <button onClick={() => go("settings", ["rsvpOpen"])} className="rounded-2xl border border-ink/10 bg-white px-5 py-4 text-left hover:border-ink/40">
          <p className="text-xs font-semibold text-ink/55">RSVP form</p>
          <p className="mt-1 flex items-center gap-2 text-xl font-bold"><span className={`h-2.5 w-2.5 rounded-full ${settings.rsvpOpen ? "bg-kj ring-2 ring-ink/20" : "bg-stamp"}`} />{settings.rsvpOpen ? "Open" : "Closed"}</p>
          <p className="mt-1 text-xs text-ink/50">Change in Event settings</p>
        </button>
        <button onClick={() => go("rsvp")} className="rounded-2xl border border-ink/10 bg-white px-5 py-4 text-left hover:border-ink/40">
          <p className="text-xs font-semibold text-ink/55">Spectator RSVPs</p>
          <p className="display mt-1 text-4xl tabular-nums">{rsvpCount ?? "–"}</p>
        </button>
        <button onClick={() => go("settings", ["start"])} className="col-span-2 rounded-2xl bg-ink sm:col-span-1 px-5 py-4 text-left text-paper hover:bg-ink-2">
          <p className="text-xs font-semibold text-paper/55">Floor opens in</p>
          <p className="display mt-1 text-4xl tabular-nums text-kj">{days === null || Number.isNaN(days) ? "–" : days > 0 ? `${days} days` : days === 0 ? "Today" : "Done"}</p>
        </button>
      </div>

      {dirtyKeys.length > 0 && (
        <section className="rounded-2xl bg-kj p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">Unsaved edits</h2>
              <p className="text-sm">Only you can see these until they&apos;re saved.</p>
            </div>
            <button onClick={onSaveAll} disabled={saving} className="rounded-lg bg-ink px-4 py-2.5 text-sm font-bold text-paper hover:bg-paper hover:text-ink disabled:opacity-50">{saving ? "Saving…" : `Save all ${dirtyKeys.length}`}</button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {dirtyKeys.map((k) => (
              <button key={k} onClick={() => go(k)} className="inline-flex items-center gap-2 rounded-lg bg-white/70 px-3 py-1.5 text-sm font-semibold hover:bg-white">
                <Icon name={SECTIONS[k].icon} /> {SECTIONS[k].label} <span className="text-ink/50">{countChanges(drafts[k], base(k))}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Launch readiness: the thing worth checking every visit */}
      <section className="overflow-hidden rounded-2xl border border-ink/10 bg-white">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-ink/10 px-5 py-5 md:px-6">
          <div>
            <h2 className="text-lg font-bold">Placeholder copy left</h2>
            <p className="text-sm text-ink/60">{totalHits ? `Fields with lorem ipsum, TBA or placeholder notes. Replace them before the site goes big.` : "No placeholder text anywhere. The site reads finished."}</p>
          </div>
          <div className="text-right">
            <p className="display text-5xl tabular-nums">{clean}<span className="text-ink/30">/{contentKeys.length}</span></p>
            <p className="text-xs font-semibold text-ink/55">sections clean</p>
          </div>
        </div>
        <div className="h-1.5 bg-paper"><div className="h-full bg-ink" style={{ width: `${(clean / contentKeys.length) * 100}%` }} /></div>
        {todo.length > 0 && (
          <ul className="divide-y divide-ink/8">
            {todo.map(({ k, hits }) => (
              <li key={k} className="px-5 py-3 md:px-6">
                <div className="flex items-center gap-3">
                  <Icon name={SECTIONS[k].icon} className="h-[18px] w-[18px] text-ink/45" />
                  <button onClick={() => go(k)} className="font-semibold hover:underline">{SECTIONS[k].label}</button>
                  <span className="rounded-full bg-gold/30 px-2 py-px text-xs font-bold">{hits.length}</span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5 pl-[30px]">
                  {hits.slice(0, 4).map((h) => (
                    <button key={h.path.join(".")} onClick={() => go(k, h.path)} title={h.text}
                      className="max-w-full truncate rounded-md bg-paper px-2 py-1 text-left text-xs text-ink/70 hover:bg-ink hover:text-paper sm:max-w-[16rem]">
                      <b className="font-semibold">{trail(h.path)}</b>
                    </button>
                  ))}
                  {hits.length > 4 && <button onClick={() => go(k, hits[4].path)} className="rounded-md px-2 py-1 text-xs font-semibold text-ink/50 hover:text-ink">+{hits.length - 4} more</button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <section className="rounded-2xl border border-ink/10 bg-white p-5 md:p-6">
          <h2 className="text-lg font-bold">Recently saved</h2>
          {recent.length === 0 ? <p className="mt-2 text-sm text-ink/55">Nothing saved yet. Every page still shows its original copy.</p> : (
            <ul className="mt-3 space-y-1">
              {recent.map((k) => (
                <li key={k}>
                  <button onClick={() => go(k)} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-paper">
                    <Icon name={SECTIONS[k].icon} className="h-[18px] w-[18px] text-ink/45" />
                    <span className="flex-1 font-semibold">{SECTIONS[k].label}</span>
                    <span className="text-xs text-ink/50">{timeAgo(saved[k]!.updated_at)}{saved[k]!.updated_by ? ` · ${saved[k]!.updated_by!.split("@")[0]}` : ""}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="rounded-2xl border border-ink/10 bg-white p-5 md:p-6">
          <h2 className="text-lg font-bold">Missing translations</h2>
          {missing.length === 0 ? <p className="mt-2 flex items-center gap-2 text-sm text-ink/55"><Icon name="check" strokeWidth={2.4} />Every field has both English and Indonesian.</p> : (
            <ul className="mt-3 space-y-1">
              {missing.map(({ k, missing: m }) => (
                <li key={k}>
                  <button onClick={() => go(k, m[0].path)} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-paper">
                    <Icon name={SECTIONS[k].icon} className="h-[18px] w-[18px] text-ink/45" />
                    <span className="flex-1 font-semibold">{SECTIONS[k].label}</span>
                    <span className="text-xs text-ink/50">{m.length} field{m.length > 1 ? "s" : ""}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">All sections</h2>
          <button onClick={openPalette} className="hidden items-center gap-2 text-sm text-ink/55 hover:text-ink sm:inline-flex"><Icon name="search" />Find any field <Kbd>{mod} K</Kbd></button>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {contentKeys.map((k) => (
            <button key={k} onClick={() => go(k)} className="flex items-center gap-3 rounded-xl border border-ink/10 bg-white px-4 py-3 text-left hover:border-ink">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-paper"><Icon name={SECTIONS[k].icon} /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{SECTIONS[k].label}</span>
                <span className="block truncate text-xs text-ink/50">{drafts[k] !== undefined ? "Unsaved edits" : saved[k] ? `Saved ${timeAgo(saved[k]!.updated_at)}` : "Original copy"}</span>
              </span>
              {drafts[k] !== undefined && <span className="h-2 w-2 rounded-full bg-kj ring-2 ring-ink/15" />}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

// ── Jump-to palette ─────────────────────────────────────────────────────────

type Hitem = { id: string; view: View; path?: Path; title: string; sub: string; icon: IconName };

function Palette({ onClose, go, current }: { onClose: () => void; go: (v: View, p?: Path) => void; current: (k: ContentKey) => Json }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const ref = useRef<HTMLDialogElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);

  const all = useMemo<Hitem[]>(() => {
    const nav: Hitem[] = [
      { id: "overview", view: "overview", title: "Overview", sub: "Site editor", icon: "dashboard" },
      ...contentKeys.map((k) => ({ id: k, view: k as View, title: SECTIONS[k].label, sub: SECTIONS[k].group, icon: SECTIONS[k].icon })),
      { id: "rsvp", view: "rsvp", title: "Spectator RSVPs", sub: "Data", icon: "inbox" },
    ];
    const fields = contentKeys.flatMap((k) => fieldIndex(current(k)).map((f) => ({
      id: `${k}:${f.path.join(".")}`, view: k as View, path: f.path, title: `${f.label}${f.text ? `: ${f.text}` : ""}`, sub: `${SECTIONS[k].label} › ${trail(f.path)}`, icon: SECTIONS[k].icon,
    })));
    return [...nav, ...fields];
  }, [current]);

  const results = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return all.slice(0, contentKeys.length + 2);
    return all.filter((h) => { const hay = `${h.title} ${h.sub}`.toLowerCase(); return words.every((w) => hay.includes(w)); }).slice(0, 50);
  }, [q, all]);

  const pick = (h: Hitem) => go(h.view, h.path);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(results.length - 1, s + 1)); }
    if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    if (e.key === "Enter" && results[sel]) { e.preventDefault(); pick(results[sel]); }
  };
  useEffect(() => { listRef.current?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: "nearest" }); }, [sel]);

  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className="kj-pop mx-auto mt-[12vh] w-[min(38rem,calc(100%-1.5rem))] overflow-hidden rounded-2xl bg-white p-0 text-ink shadow-2xl backdrop:bg-ink/50 backdrop:backdrop-blur-[2px]">
      <div className="flex items-center gap-3 border-b border-ink/10 px-4">
        <Icon name="search" className="h-5 w-5 text-ink/40" />
        <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }} onKeyDown={onKey}
          placeholder="Jump to a page or find any text…" aria-label="Search" className="h-14 flex-1 bg-transparent text-base outline-none placeholder:text-ink/40" />
        <Kbd>Esc</Kbd>
      </div>
      <ul ref={listRef} className="max-h-[55vh] overflow-y-auto p-2" role="listbox">
        {results.length === 0 && <li className="px-3 py-8 text-center text-sm text-ink/50">Nothing matches “{q}”. Try a word from the page.</li>}
        {results.map((h, i) => (
          <li key={h.id} data-i={i} role="option" aria-selected={i === sel}>
            <button onClick={() => pick(h)} onMouseMove={() => setSel(i)}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left ${i === sel ? "bg-ink text-paper" : ""}`}>
              <Icon name={h.icon} className={`h-[18px] w-[18px] ${i === sel ? "text-kj" : "text-ink/40"}`} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{h.title}</span>
                <span className={`block truncate text-xs ${i === sel ? "text-paper/60" : "text-ink/50"}`}>{h.sub}</span>
              </span>
              {i === sel && <Kbd dark>↵</Kbd>}
            </button>
          </li>
        ))}
      </ul>
    </dialog>
  );
}
