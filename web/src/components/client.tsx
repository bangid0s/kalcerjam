"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { submitRsvp, type RsvpState } from "@/app/[lang]/actions";
import { tx, type Lang, type T } from "@/lib/i18n";
import { Ico } from "./bits";

export function Countdown({ to, units, inline = false }: { to: string; units: string[]; inline?: boolean }) {
  const target = useMemo(() => new Date(to).getTime(), [to]);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0); // client-only time avoids hydration mismatch
    const id = setInterval(tick, 1000);
    return () => { clearTimeout(first); clearInterval(id); };
  }, []);
  const left = Math.max(0, target - (now ?? target));
  const parts = [Math.floor(left / 864e5), Math.floor(left / 36e5) % 24, Math.floor(left / 6e4) % 60, Math.floor(left / 1e3) % 60];
  const label = now === null ? undefined : parts.map((v, i) => `${v} ${units[i]}`).join(", ");
  const digits = (v: number, i: number) => (now === null ? "--" : String(v).padStart(i === 0 ? 3 : 2, "0"));
  // Inline: digits on a dark band, units underneath, no tiles. Used inside the home hero's info band.
  if (inline) {
    return (
      <div className="flex items-start gap-3 sm:gap-4" role="timer" aria-live="off" aria-label={label}>
        {parts.map((v, i) => (
          <div key={i} aria-hidden className="text-center">
            <div className="display text-4xl tabular-nums text-kj md:text-5xl">{digits(v, i)}</div>
            <div className="label mt-1 text-[.7rem] text-paper/60">{units[i]}</div>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-4 gap-1.5 sm:gap-2" role="timer" aria-live="off" aria-label={label}>
      {parts.map((v, i) => (
        <div key={i} aria-hidden className="overflow-hidden rounded-xl border-2 border-ink bg-ink text-center text-paper">
          <div className="display px-1 pb-1 pt-2 text-[clamp(2rem,7vw,3.75rem)] tabular-nums text-kj">{digits(v, i)}</div>
          <div className="label bg-paper py-1 text-[.7rem] text-ink">{units[i]}</div>
        </div>
      ))}
    </div>
  );
}

/** Hero background: still image, optional muted video and the green tint, plus a pause button
 *  (WCAG 2.2.2: moving content needs a way to stop it). Paused = the video is unloaded and the
 *  still image shows; the choice is remembered on this device. */
export function HeroBackdrop({ image, video, start, tint, labels }: { image: string; video: string; start: number; tint: number; labels: { pause: string; play: string } }) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setPaused(localStorage.getItem("kj-hero-paused") === "1"), 0);
    return () => clearTimeout(t);
  }, []);
  const flip = () => setPaused((p) => {
    localStorage.setItem("kj-hero-paused", p ? "0" : "1");
    return !p;
  });
  return (
    <>
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden [container-type:size]">
        {image && (
          /* eslint-disable-next-line @next/next/no-img-element -- CMS URL from any host */
          <img src={image} alt="" fetchPriority="high" className="absolute inset-0 h-full w-full object-cover" />
        )}
        {video && !paused && (
          // Sized to cover the box at 16:9 whatever its shape, like object-fit: cover. Hidden for
          // reduced-motion visitors, who get the still image instead.
          <HeroVideo src={video} start={start}
            className="absolute left-1/2 top-1/2 h-[max(100cqh,56.25cqw)] w-[max(100cqw,177.78cqh)] -translate-x-1/2 -translate-y-1/2 border-0 motion-reduce:hidden" />
        )}
        <div className="absolute inset-0 bg-kj" style={{ opacity: tint }} />
      </div>
      {video && (
        <button type="button" onClick={flip} aria-pressed={paused} aria-label={paused ? labels.play : labels.pause} title={paused ? labels.play : labels.pause}
          className="absolute bottom-3 right-3 z-10 grid h-11 w-11 place-items-center rounded-full bg-ink text-kj shadow-lg transition-transform hover:scale-105 motion-reduce:hidden md:bottom-5 md:right-8">
          <Ico name={paused ? "play" : "pause"} className="h-5 w-5" />
        </button>
      )}
    </>
  );
}

/** Back to top: appears after a couple of screens of scrolling. */
export function BackToTop({ label }: { label: string }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const on = () => setShow(window.scrollY > window.innerHeight * 1.5);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })}
      aria-label={label} title={label} tabIndex={show ? 0 : -1} aria-hidden={!show}
      className={`fixed bottom-4 right-4 z-30 grid h-12 w-12 place-items-center rounded-full bg-ink text-kj shadow-[0_8px_24px_-8px_rgb(0_0_0/.5)] transition duration-300 hover:bg-kj hover:text-ink md:bottom-6 md:right-6 ${show ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-3 opacity-0"}`}>
      <Ico name="up" className="h-5 w-5" />
    </button>
  );
}

/** Hero background video. With a start time it loops itself: when YouTube reports the video
 *  ended, it seeks back to `start` and plays again (YouTube's own loop would rewind to 0). */
export function HeroVideo({ src, start, className }: { src: string; start: number; className?: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    if (!(start > 0)) return;
    const frame = ref.current;
    if (!frame) return;
    const send = (msg: object) => frame.contentWindow?.postMessage(JSON.stringify(msg), "*");
    let heard = false;
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow || typeof e.data !== "string") return;
      let d: { event?: string; info?: unknown };
      try { d = JSON.parse(e.data); } catch { return; }
      heard = true;
      const state = d.event === "onStateChange" ? d.info : d.event === "infoDelivery" ? (d.info as { playerState?: number } | null)?.playerState : undefined;
      if (state === 0) {
        send({ event: "command", func: "seekTo", args: [start, true] });
        send({ event: "command", func: "playVideo", args: [] });
      }
    };
    window.addEventListener("message", onMessage);
    // Ask the player to report its state; repeat until it answers, since it may still be loading.
    const hello = () => send({ event: "listening", id: "hero", channel: "widget" });
    frame.addEventListener("load", hello);
    const poll = setInterval(() => (heard ? clearInterval(poll) : hello()), 1000);
    return () => { window.removeEventListener("message", onMessage); frame.removeEventListener("load", hello); clearInterval(poll); };
  }, [start]);
  return (
    <iframe
      ref={ref}
      src={src}
      title="Background video"
      tabIndex={-1}
      allow="autoplay; encrypted-media; picture-in-picture"
      referrerPolicy="strict-origin-when-cross-origin"
      className={className}
    />
  );
}

export function FaqSearch({ lang, groups, placeholder, empty }: { lang: Lang; groups: { group: T; items: { q: T; a: T }[] }[]; placeholder: string; empty: string }) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const shown = groups
    .map((g) => ({ ...g, items: g.items.filter((it) => !needle || (tx(it.q, lang) + tx(it.a, lang)).toLowerCase().includes(needle)) }))
    .filter((g) => g.items.length);
  return (
    <div>
      <label className="relative block">
        <span className="sr-only">{placeholder}</span>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder}
          className="display w-full rounded-none border-b-2 border-ink bg-transparent py-4 pr-12 text-2xl text-ink placeholder:text-ink/45 focus:border-ink focus:outline-none md:text-3xl" />
        <Ico name="search" className="pointer-events-none absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2 text-ink" />
      </label>
      <p className="sr-only" role="status" aria-live="polite">{needle ? `${shown.reduce((n, g) => n + g.items.length, 0)}` : ""}</p>
      {shown.length === 0 && <p className="mt-10 text-xl text-ink/75">{empty}</p>}
      {shown.map((g) => (
        <section key={tx(g.group, lang)} className="mt-12">
          <h2 className="label mb-3 text-ink">{tx(g.group, lang)}</h2>
          {g.items.map((it) => (
            <details key={tx(it.q, lang)} className="group border-b border-ink/20 py-1">
              <summary className="flex cursor-pointer list-none items-start justify-between gap-4 rounded-lg py-4 text-xl font-bold transition-colors hover:text-ink/75 md:text-2xl [&::-webkit-details-marker]:hidden">
                {tx(it.q, lang)}
                <span aria-hidden className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 border-ink transition duration-200 group-open:rotate-45 group-open:bg-ink group-open:text-kj"><Ico name="plus" className="h-4 w-4" /></span>
              </summary>
              <p className="max-w-3xl pb-5 text-ink/80 md:text-lg">{tx(it.a, lang)}</p>
            </details>
          ))}
        </section>
      ))}
    </div>
  );
}

type RsvpCopy = { name: T; email: T; city: T; party: T; news: T; submit: T; closed: T; success: T; error: T };

/** Spectator RSVP, saved to Supabase (kj_rsvp). While `open` is off it shows the "opens soon" note instead. */
export function RsvpForm({ lang, open, copy }: { lang: Lang; open: boolean; copy: RsvpCopy }) {
  const [state, action, pending] = useActionState(submitRsvp, { status: "idle" } as RsvpState);
  const [triedClosed, setTriedClosed] = useState(false);
  const field = "w-full rounded-lg border-2 border-ink bg-white/40 px-3 py-3 text-base text-ink placeholder:text-ink/45 transition-colors focus:bg-paper focus:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-kj";
  if (state.status === "ok") return <p role="status" className="self-center rounded-xl bg-ink px-5 py-6 text-lg text-paper">{tx(copy.success, lang)}</p>;
  return (
    <form action={open ? action : undefined} onSubmit={open ? undefined : (e) => { e.preventDefault(); setTriedClosed(true); }} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="lang" value={lang} />
      <label className="sm:col-span-2"><span className="label mb-1 block">{tx(copy.name, lang)}</span><input required name="name" maxLength={120} autoComplete="name" className={field} /></label>
      <label><span className="label mb-1 block">{tx(copy.email, lang)}</span><input required type="email" name="email" autoComplete="email" className={field} /></label>
      <label><span className="label mb-1 block">{tx(copy.city, lang)}</span><input required name="city" maxLength={120} autoComplete="address-level2" className={field} /></label>
      <label><span className="label mb-1 block">{tx(copy.party, lang)}</span><input required type="number" min={1} max={10} defaultValue={1} name="party" className={field} /></label>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 self-end pb-3 sm:col-span-2"><input type="checkbox" name="news" className="h-5 w-5 accent-ink" /><span className="text-sm">{tx(copy.news, lang)}</span></label>
      <button disabled={pending} aria-busy={pending} className="btn btn-ink sm:col-span-2 disabled:cursor-wait disabled:opacity-60">
        {pending && <span aria-hidden className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />}
        {tx(copy.submit, lang)}
      </button>
      {triedClosed && <p role="status" className="rounded-lg bg-ink px-4 py-3 text-paper sm:col-span-2">{tx(copy.closed, lang)}</p>}
      {state.status === "error" && <p role="alert" className="rounded-lg bg-stamp px-4 py-3 text-paper sm:col-span-2">{tx(copy.error, lang)}</p>}
    </form>
  );
}
