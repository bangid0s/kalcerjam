"use client";

import { useState } from "react";
import { roundLabel } from "@/lib/tournament";
import { fromPanel } from "@/lib/tournament";
import { dancersOf, entryName, formatOf, soloPrelims, judgesDecide, matchup, must, panelOf, sb, tallyFor, useLive, FORMATS, type Battle, type Category } from "./data";
import { battleTitle } from "./boards";
import {
  buildBracket, clashWarning, confirmed, decide, missingJudges, okToStage, startTiebreak, COMP_TABLES, lockShowcase, showcaseStanding, startShowcase, shuffle, drawPrelims, extraRound, loadComp, lockPrelims, prelimStanding, putOnStage, readyQueue, smokePool, startSmoke, type CompData,
} from "./Comp";
import { Notice, Pill, useAction } from "./ui";
import { ScreenControl } from "./ScreenControl";

/** Where a category is on its own format's steps (7 to Smoke and bracket-only have no prelims step). */
function stepOf(c: Category) {
  const steps = FORMATS[formatOf(c)].steps;
  if (c.phase === "setup") return 0;
  if (c.phase === "finished") return steps.length - 1;
  if (c.phase === "prelims") return 1;
  return steps.length - 2;
}

/** The one screen the team needs during the show: what's on stage, one tap to decide, one tap for what's next. */
export function Show({ openCategory }: { openCategory: (slug: string) => void }) {
  const { data: d, error, reload } = useLive(loadComp, COMP_TABLES, 6000);
  const { busy, run, note } = useAction();
  const [autoNext, setAutoNext] = useState(true);
  if (error) return <Notice kind="err">{error}</Notice>;
  if (!d) return <p>Loading…</p>;

  const live = d.board.battles.find((b) => b.status === "live") ?? null;
  const go = (fn: () => Promise<unknown>, ok?: string) => run(async () => { await fn(); await reload(); }, ok);

  /** After a result, call the next ready battle of the same category (if auto-next is on). */
  const thenNext = async (cat: string) => {
    if (!autoNext) return;
    const fresh = await loadComp();
    if (fresh.board.battles.some((b) => b.status === "live")) return; // smoke keeps its own exchange live
    const next = readyQueue(fresh, cat)[0];
    // Don't auto-call a dancer who just battled in another category: the team decides (and sees the warning).
    if (next && !clashWarning(fresh, next)) await putOnStage(next);
  };

  return (
    // Laptop: the stage control stays pinned on the left while the category list scrolls on the right.
    // Phone: stage first, then categories, then the screen remote (set once, rarely touched).
    <div className="grid gap-5 pb-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-start">
      <div className="space-y-4 lg:sticky lg:top-20">
        {note}
        <OnStage d={d} live={live} busy={busy} autoNext={autoNext} setAutoNext={setAutoNext}
          onDecide={(b, w, wo) => go(async () => { await decide(d, b, w, wo); await thenNext(b.category); })}
          onExtra={(b) => go(() => extraRound(b))}
          onNextHeat={(b) => go(async () => { await must(sb().from("kj_battles").update({ status: "done" }).eq("id", b.id)); await thenNext(b.category); })}
          onOff={() => go(() => putOnStage(null))}
          onCall={(b) => okToStage(d, b) && go(() => putOnStage(b))} />
        <div className="hidden lg:block"><ScreenControl board={d.board} reload={reload} /></div>
      </div>

      <section>
        <h2 className="display mb-3 text-3xl">Categories</h2>
        <div className="grid gap-3">
          {d.board.cats.map((c) => (
            <CategoryStep key={c.slug} d={d} cat={c} busy={busy} live={live} open={() => openCategory(c.slug)}
              act={(fn, ok) => go(fn, ok)} />
          ))}
        </div>
      </section>

      <div className="lg:hidden"><ScreenControl board={d.board} reload={reload} /></div>
    </div>
  );
}

function OnStage({ d, live, busy, autoNext, setAutoNext, onDecide, onExtra, onNextHeat, onOff, onCall }: {
  d: CompData; live: Battle | null; busy: boolean; autoNext: boolean; setAutoNext: (v: boolean) => void;
  onDecide: (b: Battle, w: number, walkover?: boolean) => void; onExtra: (b: Battle) => void; onNextHeat: (b: Battle) => void; onOff: () => void; onCall: (b: Battle) => void;
}) {
  const name = (id: number | null) => entryName(d.board, id);
  const queue = readyQueue(d);
  const nextUp = queue[0];

  if (!live) {
    return (
      <section className="rounded-2xl bg-ink p-5 text-paper">
        <p className="label text-paper/50">On stage</p>
        <p className="display mt-1 text-4xl text-paper/40">Nothing yet</p>
        {nextUp ? (
          <button disabled={busy} onClick={() => onCall(nextUp)} className="mt-4 w-full rounded-2xl bg-kj p-4 text-left text-ink disabled:opacity-50">
            <span className="label">Call next · {battleTitle(d.board, nextUp)}</span>
            <span className="display mt-1 block text-3xl">{matchup(d.board, nextUp)}{nextUp.b_entry || nextUp.kind === "showcase" ? "" : " (solo)"}</span>
          </button>
        ) : <p className="mt-3 text-paper/60">No battles ready. Start a category below.</p>}
      </section>
    );
  }

  const cat = d.board.cats.find((c) => c.slug === live.category);
  const title = battleTitle(d.board, live);
  const ids = dancersOf(live);
  const seats = panelOf(d.board, live.category);
  const panel = Math.max(seats.length, 1);
  const scores = live.kind === "showcase" ? fromPanel(d.showcase, seats) : fromPanel(d.scores, seats);

  return (
    <section className="rounded-2xl bg-ink p-5 text-paper">
      <div className="flex items-center justify-between gap-2">
        <p className="label flex items-center gap-2 text-stamp"><span className="h-2.5 w-2.5 animate-pulse rounded-full bg-stamp" />On stage · {title}{live.vote_round > 1 ? ` · extra round ${live.vote_round - 1}` : ""}</p>
        <button onClick={onOff} disabled={busy} className="text-xs text-paper/50 underline">Take off</button>
      </div>

      {live.kind === "prelim" || live.kind === "showcase" ? (
        <>
          <div className="mt-3 grid gap-2">
            {ids.map((id) => {
              const n = scores.filter((s) => s.entry_id === id).length;
              return (
                <div key={id} className="flex items-center justify-between gap-3 rounded-xl bg-ink-2 p-3">
                  <span className="display text-3xl">{name(id)}</span>
                  <Pill tone={n >= panel ? "ok" : "warn"}>{n}/{panel} judges scored</Pill>
                </div>
              );
            })}
          </div>
          {missingJudges(d, live).length > 0 && <p className="mt-2 text-sm text-gold">Waiting for {missingJudges(d, live).join(", ")}</p>}
          <button disabled={busy} onClick={() => onNextHeat(live)} className="mt-4 h-16 w-full rounded-2xl bg-kj text-lg font-black text-ink disabled:opacity-50">
            {live.kind === "showcase" ? "Performance done → next crew ▶" : !live.b_entry ? "Dancer done → next dancer ▶" : "Heat done → next heat ▶"}
          </button>
        </>
      ) : (
        <Decision d={d} b={live} busy={busy} onDecide={onDecide} onExtra={onExtra} />
      )}

      <label className="mt-4 flex items-center gap-2 text-sm text-paper/70">
        <input type="checkbox" checked={autoNext} onChange={(e) => setAutoNext(e.target.checked)} className="h-5 w-5 accent-kj" />
        Call the next {cat?.name ?? ""} battle automatically after each result
      </label>
    </section>
  );
}

function Decision({ d, b, busy, onDecide, onExtra }: { d: CompData; b: Battle; busy: boolean; onDecide: (b: Battle, w: number, walkover?: boolean) => void; onExtra: (b: Battle) => void }) {
  const seats = panelOf(d.board, b.category);
  const t = tallyFor(d.votes, b, seats);
  const panel = Math.max(seats.length, 1);
  const name = (id: number | null) => entryName(d.board, id);
  const teamCall = b.kind === "smoke"; // 7 to Smoke: no judge votes, the team taps the winner
  const side = (id: number, votes: number, hot: boolean) => (
    <button disabled={busy} onClick={() => confirm(`Confirm: ${name(id)} wins?`) && onDecide(b, id)}
      className={`flex min-h-24 flex-col justify-between rounded-2xl p-4 text-left disabled:opacity-50 ${hot ? "bg-kj text-ink" : "bg-ink-2 text-paper"}`}>
      <span className="display break-words text-[clamp(1.6rem,6vw,2.6rem)]">{name(id)}</span>
      <span className="text-sm font-bold">{teamCall ? "Tap if this dancer won" : `${votes} vote${votes === 1 ? "" : "s"}${hot ? " · majority — tap to confirm" : " · tap to confirm"}`}</span>
    </button>
  );
  return (
    <>
      {!teamCall && judgesDecide(d.board.cats.find((c) => c.slug === b.category)) && (
        <p className="mt-3 rounded-xl bg-ink-2 px-3 py-2 text-sm text-paper/80"><b className="text-kj">Judges decide.</b> The winner is confirmed by itself on a majority, a split goes to an extra round, and the next battle is called. Tap below only to override.</p>
      )}
      {teamCall ? <p className="mt-3 text-sm text-paper/60">7 to Smoke: you call it. Tap the winner of this exchange.</p> : <div className="mt-3">
        <div className="flex h-2 overflow-hidden rounded-full bg-ink-2" aria-label={`${t.cast} of ${panel} judges voted`}>
          <span className="bg-paper/70" style={{ width: `${(t.cast / panel) * 100}%` }} />
        </div>
        <p className="mt-1 text-sm text-paper/60">{t.cast}/{panel} judges voted{t.tie ? ` · ${t.tie} asked for extra` : ""}{t.result === "split" ? " · split — call an extra round" : ""}</p>
      </div>}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {side(b.a_entry!, t.a, t.result === "a")}
        {side(b.b_entry!, t.b, t.result === "b")}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button disabled={busy} onClick={() => onExtra(b)} className={`h-12 rounded-xl font-bold disabled:opacity-50 ${t.result === "split" ? "bg-gold text-ink" : "bg-ink-2 text-paper"}`}>Extra round</button>
        <select disabled={busy} value="" onChange={(e) => e.target.value && confirm("Walkover — the other dancer is out?") && onDecide(b, Number(e.target.value), true)} className="h-12 rounded-xl bg-ink-2 px-3 font-bold text-paper">
          <option value="">Walkover…</option>
          <option value={b.a_entry!}>{name(b.a_entry)} goes through</option>
          <option value={b.b_entry!}>{name(b.b_entry)} goes through</option>
        </select>
      </div>
    </>
  );
}

function CategoryStep({ d, cat, busy, live, open, act }: {
  d: CompData; cat: Category; busy: boolean; live: Battle | null; open: () => void; act: (fn: () => Promise<unknown>, ok?: string) => void;
}) {
  const step = stepOf(cat);
  const fmt = formatOf(cat);
  const STEPS = FORMATS[fmt].steps;
  const conf = confirmed(d, cat);
  const pool = conf.filter((e) => !e.invited).length;
  const mine = d.board.battles.filter((b) => b.category === cat.slug);
  const queue = readyQueue(d, cat.slug);
  const call = () => okToStage(d, queue[0]) && act(() => putOnStage(queue[0]));
  const isLiveHere = live?.category === cat.slug;

  let status = "";
  let primary: { label: string; onClick: () => void; disabled?: boolean } | null = null;

  if (cat.phase === "setup") {
    status = `${conf.length} ready to battle${cat.team ? " (teams)" : ""}`;
    if (fmt === "showcase" && panelOf(d.board, cat.slug).length) primary = conf.length >= 1
      ? { label: `Start showcase (${conf.length} crews)`, onClick: () => confirm(`Start the showcase with all ${conf.length} crews in a random running order?\n\nTo set the order yourself, use Details.`) && act(() => startShowcase(cat, shuffle(conf.map((e) => e.id))), "Running order drawn. Call No. 1.") }
      : { label: "Waiting for crews", onClick: () => {}, disabled: true };
    else if (fmt !== "smoke" && !panelOf(d.board, cat.slug).length) {
      status += " · no judge panel yet";
      primary = { label: "Add a judge panel first (Details)", onClick: open };
    } else if (fmt === "smoke") primary = conf.length >= 2
      ? { label: `Start 7 to Smoke (${conf.length})`, onClick: () => confirm(`Start 7 to Smoke with all ${conf.length} dancers?\n\nLine-up: invited first, the rest random. To set the order yourself, use Details.`) && act(() => startSmoke(cat, smokePool(d, cat)), "7 to Smoke started. Call the first exchange.") }
      : { label: "Waiting for dancers", onClick: () => {}, disabled: true };
    else if (fmt === "bracket") primary = conf.length >= 2
      ? { label: `Draw bracket (${conf.length})`, onClick: () => confirm(`Draw a random bracket for ${conf.length} dancers in ${cat.name}?`) && act(() => buildBracket(cat, shuffle(conf.map((e) => e.id))), "Bracket drawn.") }
      : { label: "Waiting for dancers", onClick: () => {}, disabled: true };
    else primary = pool >= 2
      ? { label: `Start prelims (${pool} dancers)`, onClick: () => confirm(`Draw random prelim heats (two dancers each) for ${pool} dancers in ${cat.name}?\n\nFor solo prelims (showcase style, one dancer at a time), use Details → Solo prelims.`) && act(() => drawPrelims(d, cat), "Heats drawn. Tap Call next heat.") }
      : { label: "Waiting for dancers", onClick: () => {}, disabled: true };
  } else if (cat.phase === "prelims") {
    const { heats, missing, cut, tiebreak, openTiebreak, ranked } = prelimStanding(d, cat);
    const done = heats.filter((h) => h.status === "done").length;
    const name = (id: number) => entryName(d.board, id);
    const solo = soloPrelims(d.board, cat.slug);
    status = `${solo ? "Solo prelims · performed" : "Heats"} ${done}/${heats.length} · ${ranked.length - missing}/${ranked.length} fully scored${openTiebreak ? " · tie-break to battle" : ""}`;
    primary = queue.length
      ? { label: isLiveHere ? (live?.kind === "tiebreak" ? "Tie-break on stage" : solo ? "Dancer on stage" : "Heat on stage") : queue[0].kind === "tiebreak" ? "Call tie-break battle" : solo ? `Call next · No. ${queue[0].slot}` : "Call next heat", onClick: call, disabled: isLiveHere }
      : openTiebreak ? { label: "Tie-break on stage", onClick: () => {}, disabled: true }
      : tiebreak && !missing ? {
          label: `Tie-break: ${name(tiebreak[0])} vs ${name(tiebreak[1])}`,
          onClick: () => confirm(`${name(tiebreak[0])} and ${name(tiebreak[1])} are level on the cut line for ${cat.name}. Add a tie-break battle? The judges vote and the winner takes the last spot.`)
            && act(() => startTiebreak(cat, tiebreak), "Tie-break added. Call it on stage."),
        }
      : {
          label: `Lock scores → build Top ${Math.min(cut, ranked.length)}`,
          onClick: () => {
            const warn = [missing ? `${missing} dancer(s) are missing scores from some judges.` : "", tiebreak ? `${name(tiebreak[0])} and ${name(tiebreak[1])} are level on the cut line (${name(tiebreak[0])} goes through on entry order).` : ""].filter(Boolean).join(" ");
            if (confirm(`${warn ? warn + "\n\n" : ""}Lock prelim scores for ${cat.name}? Judges can't change them afterwards.`)) act(() => lockPrelims(d, cat), "Bracket built.");
          },
        };
  } else if (cat.phase === "showcase") {
    const { slots, ranked, missing, podiumTie } = showcaseStanding(d, cat);
    status = `Performed ${slots.filter((b) => b.status === "done").length}/${slots.length} · ${ranked.length - missing}/${ranked.length} fully scored`;
    primary = queue.length
      ? { label: isLiveHere ? "Crew on stage" : `Call next · No. ${queue[0].slot}`, onClick: call, disabled: isLiveHere }
      : {
          label: "Lock scores → announce top 3",
          onClick: () => {
            const warn = [missing ? `${missing} crew(s) are missing score sheets from some judges.` : "", podiumTie ? "There's a tie for 3rd place." : ""].filter(Boolean).join(" ");
            if (confirm(`${warn ? warn + "\n\n" : ""}Lock the scores for ${cat.name}? Judges can't change them afterwards.`)) act(() => lockShowcase(d, cat), "Results locked.");
          },
        };
  } else if (cat.phase === "bracket") {
    const br = mine.filter((b) => b.kind === "bracket");
    status = `${br.filter((b) => b.winner_entry).length}/${br.length} battles decided`;
    const nx = queue[0];
    primary = { label: isLiveHere ? "Battle on stage" : nx ? `Call next · ${roundLabel(cat.bracket_size, nx.round)}` : "Waiting for results", onClick: call, disabled: isLiveHere || !nx };
  } else if (cat.phase === "smoke") {
    const s = d.board.smoke.get(cat.slug);
    const top = s ? Math.max(0, ...Object.values(s.points)) : 0;
    status = `Leader on ${top}/${cat.smoke_target} points`;
    primary = { label: isLiveHere ? "Exchange on stage" : "Call next exchange", onClick: call, disabled: isLiveHere || !queue.length };
  } else {
    const champ = fmt === "showcase" ? cat.podium?.[0] : cat.smoke ? d.board.smoke.get(cat.slug)?.champion : mine.filter((b) => b.kind === "bracket").sort((x, y) => y.round - x.round)[0]?.winner_entry;
    status = `👑 ${entryName(d.board, champ ?? null)}`;
  }

  return (
    <div className={`rounded-2xl bg-white p-4 ${isLiveHere ? "ring-4 ring-stamp" : ""}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="display text-2xl">{cat.name}</p>
        <button onClick={open} className="shrink-0 text-sm font-semibold text-ink/50 underline">Details</button>
      </div>
      <ol className="mt-2 flex gap-1" aria-label="Progress">
        {STEPS.map((s, i) => (
          <li key={s} className="flex-1">
            <span className={`block h-1.5 rounded-full ${i < step ? "bg-ink" : i === step ? "bg-kj ring-1 ring-ink" : "bg-ink/10"}`} />
            <span className={`mt-1 block text-[.65rem] font-semibold ${i === step ? "text-ink" : "text-ink/40"}`}>{s}</span>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-sm text-ink/70">{status}</p>
      {primary && (
        <button disabled={busy || primary.disabled} onClick={primary.onClick} className="mt-3 h-12 w-full rounded-xl bg-ink font-bold text-paper hover:bg-kj hover:text-ink disabled:bg-ink/15 disabled:text-ink/50">
          {primary.label}
        </button>
      )}
    </div>
  );
}
