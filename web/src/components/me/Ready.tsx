"use client";

// "Ready for event day?": one page that checks the things that usually go wrong on the morning of a
// battle event, each with what to do about it. Run it the day before and again before doors open.

import { useEffect, useState, type ReactNode } from "react";
import { panelIssue } from "@/lib/tournament";
import { needsPanel, panelOf, sb, useLive } from "./data";
import { COMP_TABLES, entryState, loadComp, type CompData } from "./Comp";
import { judgeName } from "./Panels";
import type { Site } from "./MeApp";
import { Card, Pill } from "./ui";

type Level = "ok" | "warn" | "err" | "info";
type Check = { level: Level; title: string; detail?: ReactNode };
type Seen = { id: string; role: string; last_sign_in_at: string | null };

const ICON: Record<Level, string> = { ok: "✓", warn: "!", err: "✕", info: "i" };
const TONE: Record<Level, string> = { ok: "bg-kj text-ink", warn: "bg-gold text-ink", err: "bg-stamp text-white", info: "bg-ink/10 text-ink" };

/** When judges and MCs last signed in. Missing before the event-day migration: null. */
function useLastSeen() {
  const [seen, setSeen] = useState<Seen[] | null | "missing">(null);
  useEffect(() => {
    sb().rpc("kj_crew_last_seen").then(({ data, error }) => setSeen(error ? "missing" : ((data ?? []) as Seen[])));
  }, []);
  return seen;
}

export function checksFor(d: CompData, site: Site, seen: Seen[] | null | "missing"): { section: string; items: Check[] }[] {
  const cats = d.board.cats;
  const live = cats.filter((c) => c.phase !== "finished");

  // ---- Payments ----
  const pay: Check[] = [];
  const info = `${site.paymentInfo.en} ${site.paymentInfo.id}`;
  pay.push(/placeholder/i.test(info)
    ? { level: "err", title: "Payment details still say “placeholder”", detail: "Set the real bank / e-wallet / PayPal details in /admin → Register & RSVP → Payment." }
    : { level: "ok", title: "Payment details are filled in" });
  pay.push(site.qrisImage
    ? { level: "ok", title: "QRIS image is set" }
    : { level: "info", title: "No QRIS image", detail: "Optional, but dancers pay faster when they can scan it on the payment step. Add it in /admin → Register & RSVP." });
  const pending = d.payments.filter((p) => p.status === "pending");
  pay.push(pending.length
    ? { level: "warn", title: `${pending.length} payment${pending.length === 1 ? "" : "s"} waiting for you to check`, detail: "Open the Payments tab. Dancers can't get their QR pass until you confirm." }
    : { level: "ok", title: "No payments waiting to be checked" });

  // ---- Entries ----
  const ent: Check[] = [];
  const active = d.entries.filter((e) => e.status === "active");
  const byState = (s: ReturnType<typeof entryState>) => active.filter((e) => {
    const c = cats.find((x) => x.slug === e.category);
    return c && entryState(d, c, e) === s;
  });
  const unpaid = byState("unpaid");
  const partner = byState("partner");
  ent.push(unpaid.length
    ? { level: "warn", title: `${unpaid.length} entr${unpaid.length === 1 ? "y isn't" : "ies aren't"} paid`, detail: "Unpaid entries are left out when heats or brackets are drawn. Chase them on WhatsApp from the Payments tab, or withdraw them under Dancers." }
    : { level: "ok", title: "Every entry is paid, invited or a walk-in" });
  ent.push(partner.length
    ? { level: "warn", title: `${partner.length} 2vs2 team${partner.length === 1 ? " is" : "s are"} missing a partner`, detail: "The captain's partner hasn't accepted yet. These teams can't be drawn until they do." }
    : { level: "ok", title: "No teams waiting on a partner" });
  const open = cats.filter((c) => c.registration_open && c.phase !== "finished");
  ent.push(open.length
    ? { level: "info", title: `Registration still open: ${open.map((c) => c.name).join(", ")}`, detail: "Close it under Categories when you stop taking entries, so nobody pays after the draw." }
    : { level: "ok", title: "Registration is closed everywhere" });

  // ---- Judges ----
  const jud: Check[] = [];
  for (const c of live.filter(needsPanel)) {
    const seats = panelOf(d.board, c.slug);
    const issue = panelIssue(seats.length);
    if (issue === "empty") jud.push({ level: "err", title: `${c.name}: no judge panel`, detail: "Add judges under Categories → the category → Judge panel. It can't start without one." });
    else if (issue === "even") jud.push({ level: "warn", title: `${c.name}: ${seats.length} judges (even number)`, detail: "Battles can end in a split vote. An odd panel (3 or 5) avoids extra rounds." });
    else jud.push({ level: "ok", title: `${c.name}: ${seats.length} judges` });
  }
  const onPanels = new Set(live.flatMap((c) => panelOf(d.board, c.slug)));
  if (seen === "missing") {
    jud.push({ level: "info", title: "Can't check judge sign-ins yet", detail: "Run the event-day database update (migration 20261203000000) to see who has signed in." });
  } else if (seen) {
    const never = d.judges.filter((j) => onPanels.has(j.id) && !seen.find((s) => s.id === j.id)?.last_sign_in_at);
    jud.push(never.length
      ? { level: "warn", title: `Never signed in: ${never.map(judgeName).join(", ")}`, detail: "Ask them to sign in on their own phone today, or print their login QR card (★ Accounts) on the morning of the event." }
      : onPanels.size ? { level: "ok", title: "Every judge on a panel has signed in at least once" } : { level: "info", title: "No judges on panels yet" });
    const mcs = seen.filter((s) => s.role === "mc");
    jud.push(mcs.length
      ? { level: mcs.some((s) => s.last_sign_in_at) ? "ok" : "warn", title: `${mcs.length} MC account${mcs.length === 1 ? "" : "s"}${mcs.some((s) => s.last_sign_in_at) ? "" : ", none signed in yet"}` }
      : { level: "info", title: "No MC account", detail: "Optional: an MC account gets a big-type screen with who's next and the results." });
  }
  jud.push({ level: "info", title: "Judges can practise", detail: "Judge screen → “Try a practice round”. Nothing is saved; good for a 5-minute briefing." });

  // ---- Venue ----
  const ven: Check[] = [
    { level: "info", title: "Projector: open /screen on the venue laptop", detail: "Full-screen big type: who's on stage, who's next, brackets and the podium. It updates by itself." },
    { level: "info", title: "Bad Wi-Fi is OK for judges", detail: "Scores and votes are kept on the phone and sent when signal comes back. A yellow bar means “waiting to send”, red means the server refused it." },
    { level: "info", title: "Spectators don't load the database", detail: "/live and /screen read one cached copy that refreshes every few seconds, so a full venue on their phones won't hit Supabase limits. Only crew screens use Realtime." },
    { level: "info", title: "Sign-in emails", detail: "Dancers sign in with a 6-digit code. The Supabase “Magic Link” email template must include {{ .Token }} or the code won't appear in the email." },
  ];

  return [
    { section: "Payments", items: pay },
    { section: "Entries", items: ent },
    { section: "Judges & crew", items: jud },
    { section: "On the day", items: ven },
  ];
}

export function Ready({ site }: { site: Site }) {
  const { data: d, error } = useLive(loadComp, COMP_TABLES, 15000);
  const seen = useLastSeen();
  if (error) return <p className="text-stamp">{error}</p>;
  if (!d) return <p>Loading…</p>;
  const sections = checksFor(d, site, seen);
  const all = sections.flatMap((s) => s.items);
  const errs = all.filter((c) => c.level === "err").length;
  const warns = all.filter((c) => c.level === "warn").length;
  return (
    <div className="space-y-5">
      <div className={`rounded-2xl p-5 ${errs ? "bg-stamp text-white" : warns ? "bg-gold" : "bg-kj"}`}>
        <p className="display text-4xl">{errs ? "Not ready yet" : warns ? "Almost ready" : "Ready for event day"}</p>
        <p className="mt-1 font-semibold">{errs ? `${errs} thing${errs === 1 ? "" : "s"} to fix` : ""}{errs && warns ? " · " : ""}{warns ? `${warns} to check` : ""}{!errs && !warns ? "Nothing blocking. Have a great event!" : ""}</p>
        <p className="mt-1 text-sm opacity-80">Run this the day before and again before doors open. It updates by itself.</p>
      </div>
      {sections.map((s) => (
        <Card key={s.section} title={s.section} aside={<span className="flex gap-1">{(["err", "warn"] as const).map((l) => { const n = s.items.filter((c) => c.level === l).length; return n ? <Pill key={l} tone="warn">{n} {l === "err" ? "to fix" : "to check"}</Pill> : null; })}</span>}>
          <ul className="divide-y divide-ink/10">
            {s.items.map((c, i) => (
              <li key={i} className="flex gap-3 py-2.5">
                <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-sm font-black ${TONE[c.level]}`} aria-label={c.level}>{ICON[c.level]}</span>
                <span><b className="block">{c.title}</b>{c.detail && <span className="text-sm text-ink/65">{c.detail}</span>}</span>
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}
