"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import type { Lang, T } from "@/lib/i18n";
import { errMsg, must, sb, type Profile, type Role } from "./data";
import { tr } from "./i18n";
import { Btn, Notice, inputCls } from "./ui";
import { Dancer } from "./Dancer";
import { Spectator } from "./Spectator";
import { Judge } from "./Judge";
import { Mc } from "./Mc";
import { Team } from "./Team";
import { captureJoin, pendingJoin, useJoinPreview } from "./join";

/** Bits of CMS content the dashboards need, passed in from the server page. */
export type Site = {
  feeIdr: string;
  feeUsd: string;
  paymentInfo: T;
  qrisImage: string;
  paymentCheckNote: T;
  rsvpOpen: boolean;
  googleLogin: boolean;
  categories: { slug: string; name: string; day: number; unit: T; prize: T; eligibility: T }[];
  days: { n: number; date: string; title: T; rundown: { time: string; what: T }[] }[];
  /** Logo & brand from /admin (fallbacks already applied). */
  brand: { name: string; logo: string; logoOnLight: string; logoOnLightFilter: boolean };
};

type View = Role;
const VIEW_LABEL: Record<View, string> = { participant: "Dancer", spectator: "Spectator", judge: "Judge", mc: "MC", team: "Team" };

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem("kj-lang");
    if (saved === "en" || saved === "id") return saved;
  } catch {}
  return typeof navigator !== "undefined" && navigator.language.toLowerCase().startsWith("id") ? "id" : "en";
}

export function MeApp({ site }: { site: Site }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [lang, setLangState] = useState<Lang>("en");
  useEffect(() => {
    captureJoin();
    const t = setTimeout(() => setLangState(initialLang()), 0);
    sb().auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb().auth.onAuthStateChange((_e, s) => setSession(s));
    return () => { clearTimeout(t); data.subscription.unsubscribe(); };
  }, []);
  const setLang = (l: Lang) => {
    setLangState(l);
    try { localStorage.setItem("kj-lang", l); } catch {}
  };
  const t = tr(lang);

  if (session === undefined) return <Center>{t("loading")}</Center>;
  if (!session) return <Login lang={lang} setLang={setLang} google={site.googleLogin} brand={site.brand} />;
  return <Signed key={session.user.id} session={session} site={site} lang={lang} setLang={setLang} />;
}

function Signed({ session, site, lang, setLang }: { session: Session; site: Site; lang: Lang; setLang: (l: Lang) => void }) {
  const t = tr(lang);
  const uid = session.user.id;
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isSuper, setIsSuper] = useState(false);
  const [view, setView] = useState<View | null>(null);
  const [err, setErr] = useState("");
  const [welcomed, setWelcomed] = useState(true);
  const autoDancer = useRef(false);
  useEffect(() => { const f = setTimeout(() => { try { setWelcomed(!!localStorage.getItem(`kj-welcomed-${uid}`)); } catch {} }, 0); return () => clearTimeout(f); }, [uid]);
  const markWelcomed = () => { try { localStorage.setItem(`kj-welcomed-${uid}`, "1"); } catch {} setWelcomed(true); };

  const loadProfile = useCallback(async () => {
    try {
      let rows = (await must(sb().from("kj_profiles").select("*").eq("id", uid))) as Profile[];
      if (!rows.length) {
        // Accounts created before the competition migration: make the profile now.
        await must(sb().from("kj_profiles").insert({ id: uid, email: session.user.email?.toLowerCase() }));
        rows = (await must(sb().from("kj_profiles").select("*").eq("id", uid))) as Profile[];
      }
      setProfile(rows[0]);
    } catch (e) {
      setErr(errMsg(e));
    }
  }, [uid, session.user.email]);

  useEffect(() => {
    const first = setTimeout(loadProfile, 0);
    const email = (session.user.email ?? "").toLowerCase();
    sb().from("kj_admins").select("email,super").eq("email", email).then(({ data }) => { setIsAdmin(!!data?.length); setIsSuper(!!data?.[0]?.super); });
    return () => clearTimeout(first);
  }, [loadProfile, session.user.email]);

  // Opened a partner invite link: the account has to be a dancer to join.
  useEffect(() => {
    if (profile?.role !== "spectator" || isAdmin || autoDancer.current || !pendingJoin()) return;
    autoDancer.current = true;
    sb().from("kj_profiles").update({ role: "participant" }).eq("id", uid).then(() => loadProfile());
  }, [profile?.role, isAdmin, uid, loadProfile]);

  if (err) return <Center><Notice kind="err">{err}</Notice><p className="mt-4 text-sm text-ink/60">If this says a table is missing, the competition migration hasn&apos;t been applied to Supabase yet.</p></Center>;
  if (!profile) return <Center>{t("loading")}</Center>;

  const current: View = view ?? (isAdmin && (profile.role === "spectator" || profile.role === "participant") ? "team" : profile.role);
  // First visit of a new account: ask "battle or watch?" instead of dropping them on the spectator page.
  const firstVisit = !isAdmin && profile.role === "spectator" && !profile.stage_name && !profile.name && !welcomed;
  const views: View[] = isAdmin ? ["team", "judge", "mc", "participant", "spectator"] : [];

  const setRole = async (role: Role) => {
    try {
      await must(sb().from("kj_profiles").update({ role }).eq("id", uid));
      setView(null);
      await loadProfile();
    } catch (e) {
      setErr(errMsg(e));
    }
  };

  return (
    <div className="min-h-screen pb-16">
      <header className="sticky top-0 z-30 bg-ink text-paper">
        <div className="mx-auto flex max-w-6xl items-center gap-x-3 px-4 py-2.5 sm:gap-x-4">
          <Link href="/" aria-label={t("backToSite")}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={site.brand.logo} alt={site.brand.name} className="max-h-10 w-20 object-contain sm:w-24" />
          </Link>
          {views.length === 0 && <span className="rounded-full bg-kj px-2.5 py-0.5 text-xs font-bold text-ink">{VIEW_LABEL[current]}</span>}
          {views.length > 0 && (
            <label className="flex min-w-0 items-center gap-2 text-xs text-paper/60">
              <span className="sr-only sm:not-sr-only">View as</span>
              <select value={current} onChange={(e) => setView(e.target.value as View)} className="min-h-9 max-w-[7.5rem] rounded bg-ink-2 px-2 py-1 text-sm text-paper sm:max-w-none">
                {views.map((v) => <option key={v} value={v}>{VIEW_LABEL[v]}</option>)}
              </select>
            </label>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-1 text-sm sm:gap-3">
            {isSuper && <Link href="/admin" className="font-semibold text-kj hover:underline">Site editor</Link>}
            <button onClick={() => setLang(lang === "en" ? "id" : "en")} className="min-h-11 px-2 font-semibold text-paper/75 hover:text-paper">{lang === "en" ? "ID" : "EN"}</button>
            <span className="hidden max-w-[14rem] truncate text-paper/50 sm:inline">{session.user.email}</span>
            <button onClick={() => sb().auth.signOut()} className="min-h-11 whitespace-nowrap px-2 font-semibold text-paper/75 hover:text-paper">{t("signOut")}</button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pt-6">
        {firstVisit && current === "spectator" && <Welcome lang={lang} onDancer={() => { markWelcomed(); setRole("participant"); }} onWatch={markWelcomed} />}
        {current === "participant" && <Dancer profile={profile} reloadProfile={loadProfile} site={site} lang={lang} onSpectator={() => setRole("spectator")} />}
        {current === "spectator" && !firstVisit && <Spectator profile={profile} site={site} lang={lang} onDancer={() => setRole("participant")} />}
        {current === "judge" && <Judge uid={uid} lang={lang} preview={profile.role !== "judge"} onBecomeJudge={isAdmin ? () => setRole("judge") : undefined} />}
        {current === "mc" && <Mc lang={lang} />}
        {current === "team" && <Team isAdmin={isAdmin} isSuper={isSuper} site={site} />}
      </main>
    </div>
  );
}

/** First sign-in: two big choices. */
function Welcome({ lang, onDancer, onWatch }: { lang: Lang; onDancer: () => void; onWatch: () => void }) {
  const t = tr(lang);
  const card = "flex min-h-44 w-full flex-col justify-end rounded-3xl p-6 text-left transition-transform active:scale-[.99]";
  return (
    <div className="mx-auto max-w-xl py-6">
      <h1 className="display text-5xl">{t("welcome")}</h1>
      <p className="mt-2 text-lg text-ink/70">{t("pickPath")}</p>
      <div className="mt-6 grid gap-3">
        <button onClick={onDancer} className={`${card} bg-ink text-paper`}>
          <span className="display text-5xl text-kj">{t("imDancing")} →</span>
          <span className="mt-2 text-paper/75">{t("imDancingBody")}</span>
        </button>
        <button onClick={onWatch} className={`${card} bg-white text-ink`}>
          <span className="display text-5xl">{t("imWatching")} →</span>
          <span className="mt-2 text-ink/65">{t("imWatchingBody")}</span>
        </button>
      </div>
    </div>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="grid min-h-screen place-items-center p-6 text-center"><div className="max-w-md">{children}</div></div>;
}

/** Instagram, Facebook, TikTok and LINE open links in their own browser, where email sign-in links land in another app. */
const inAppBrowser = () => typeof navigator !== "undefined" && /Instagram|FBAN|FBAV|FB_IAB|musical_ly|TikTok|BytedanceWebview|Line\//i.test(navigator.userAgent);

function Login({ lang, setLang, google, brand }: { lang: Lang; setLang: (l: Lang) => void; google: boolean; brand: Site["brand"] }) {
  const t = tr(lang);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [mode, setMode] = useState<"link" | "password">("link");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "verifying">("idle");
  const [err, setErr] = useState("");
  const [inApp, setInApp] = useState(false);
  const [join, setJoin] = useState<string | null>(null);
  useEffect(() => { const f = setTimeout(() => { setInApp(inAppBrowser()); setJoin(pendingJoin()); }, 0); return () => clearTimeout(f); }, []);
  const invite = useJoinPreview(join);
  const redirectTo = () => `${window.location.origin}/dashboard`;
  const clean = () => email.trim().toLowerCase();

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setErr("");
    setCode("");
    setState("sending");
    const { error } = await sb().auth.signInWithOtp({ email: clean(), options: { emailRedirectTo: redirectTo() } });
    if (error) { setErr(error.message); setState("idle"); } else setState("sent");
  };
  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    setState("verifying");
    const { error } = await sb().auth.verifyOtp({ email: clean(), token: code.replace(/\D/g, ""), type: "email" });
    // On success onAuthStateChange swaps this screen for the dashboard.
    if (error) { setErr(t("codeWrong")); setState("sent"); }
  };
  const withPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    setState("sending");
    const { error } = await sb().auth.signInWithPassword({ email: clean(), password });
    setState("idle");
    if (error) setErr(error.message === "Invalid login credentials" ? t("wrongPassword") : error.message);
  };
  const withGoogle = async () => {
    const { error } = await sb().auth.signInWithOAuth({ provider: "google", options: { redirectTo: redirectTo() } });
    if (error) setErr(error.message);
  };

  return (
    <div className="grid min-h-screen place-items-center bg-kj p-4">
      <div className="paper w-full max-w-sm p-8">
        <div className="flex items-start justify-between">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <Link href="/"><img src={brand.logoOnLight} alt={brand.name} className={`max-h-14 w-32 object-contain ${brand.logoOnLightFilter ? "brightness-0" : ""}`} /></Link>
          <button onClick={() => setLang(lang === "en" ? "id" : "en")} className="label rounded-full border-2 border-ink px-2.5 py-1">{lang === "en" ? "ID" : "EN"}</button>
        </div>
        {invite && (
          <p className="mt-6 rounded-md bg-ink px-4 py-3 text-paper">
            <b className="text-kj">{invite.captain}</b> ({invite.captain_code}) {t("inviteFrom")} <b>{invite.category_name}</b>. {t("inviteSignIn")}
          </p>
        )}
        <h1 className="display mt-6 text-5xl">{t("signInTitle")}</h1>
        <p className="mt-2 text-ink/70">{t("signInBody")}</p>
        {inApp && mode === "link" && (
          <div role="note" className="mt-4 rounded-md border-2 border-ink bg-gold px-4 py-3 text-sm">
            <b className="block">{t("inAppTitle")}</b>{t("inAppBody")}
          </div>
        )}
        {state === "sent" || state === "verifying" ? (
          <form onSubmit={verify} className="mt-6 space-y-3">
            <p role="status" className="rounded-md bg-ink px-4 py-3 text-paper">{t("linkSent")}<span className="mt-1 block text-sm text-paper/60">{t("sentTo")} {clean()}</span></p>
            <label className="block">
              <span className="mb-1 block text-sm font-semibold">{t("codeLabel")}</span>
              <input value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, "").slice(0, 10))} required autoFocus
                inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,10}" placeholder="123456"
                className={`${inputCls} text-center text-3xl font-black tracking-[.4em]`} />
            </label>
            <button disabled={state === "verifying" || code.replace(/\D/g, "").length < 6} className="btn btn-ink w-full disabled:opacity-50">{state === "verifying" ? t("verifying") : t("verifyCode")}</button>
            <p className="text-center text-xs text-ink/55">{t("noEmail")}</p>
            <div className="flex justify-between text-sm">
              <button type="button" onClick={() => send()} className="underline">{t("resend")}</button>
              <button type="button" onClick={() => { setState("idle"); setErr(""); }} className="underline">{t("otherEmail")}</button>
            </div>
          </form>
        ) : (
          <form onSubmit={mode === "link" ? send : withPassword} className="mt-6 space-y-3">
            <div className="grid grid-cols-2 gap-1 rounded-full bg-paper p-1" role="tablist">
              {(["link", "password"] as const).map((m) => (
                <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setErr(""); }}
                  className={`rounded-full py-2 text-sm font-bold ${mode === m ? "bg-ink text-paper" : ""}`}>{m === "link" ? t("modeLink") : t("modePassword")}</button>
              ))}
            </div>
            <label className="block">
              <span className="mb-1 block text-sm font-semibold">{t("email")}</span>
              <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
            </label>
            {mode === "password" && (
              <label className="block">
                <span className="mb-1 block text-sm font-semibold">{t("password")}</span>
                <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} />
              </label>
            )}
            <button disabled={state === "sending"} className="btn btn-ink w-full disabled:opacity-50">{state === "sending" ? t("sending") : mode === "link" ? t("sendLink") : t("signInTitle")}</button>
            {mode === "password" && <button type="button" onClick={() => setMode("link")} className="w-full text-center text-sm underline">{t("forgotPassword")}</button>}
            {google && !inApp && (
              <>
                <p className="text-center text-sm text-ink/50">{t("or")}</p>
                <Btn kind="ghost" onClick={withGoogle} className="w-full py-3">{t("google")}</Btn>
              </>
            )}
          </form>
        )}
        {err && <p role="alert" className="mt-4 text-sm text-stamp">{err}</p>}
      </div>
    </div>
  );
}
