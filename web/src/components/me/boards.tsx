"use client";

import { roundCount, roundLabel } from "@/lib/tournament";
import { dancersOf, entryName, isThreeWay, type Battle, type Board, type Category } from "./data";

const PLACES = ["1st", "2nd", "3rd"];

/** Showcase results for the public: the podium only, never scores. */
export function PodiumView({ board, cat, light = false }: { board: Board; cat: Category; light?: boolean }) {
  const podium = cat.podium ?? [];
  if (!podium.length) return null;
  return (
    <div className={`rounded-2xl p-4 md:p-6 ${light ? "bg-paper text-ink" : "bg-ink-2 text-paper"}`}>
      <p className="display mb-4 text-3xl">{cat.name}</p>
      <ol className="grid gap-2 sm:grid-cols-3">
        {podium.map((id, i) => (
          <li key={id} className={`rounded-xl p-4 ${i === 0 ? "bg-gold text-ink" : light ? "border-2 border-ink bg-white text-ink" : "bg-ink text-paper"}`}>
            <span className="label block text-xs opacity-70">{i === 0 ? "👑 " : ""}{PLACES[i]}</span>
            <span className="display block break-words text-2xl">{entryName(board, id)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Bracket for one category from live data. Winners only — no scores or votes. */
export function BracketView({ board, cat, light = false }: { board: Board; cat: Category; light?: boolean }) {
  const size = cat.bracket_size;
  const rounds = Array.from({ length: roundCount(size) }, (_, i) => i + 1);
  const byKey = new Map(board.battles.filter((b) => b.category === cat.slug && b.kind === "bracket").map((b) => [`${b.round}:${b.slot}`, b]));
  const seed = (id: number | null) => (id ? board.entries.get(id)?.seed : null);
  return (
    <div className={`rounded-2xl p-4 md:p-6 ${light ? "bg-paper text-ink" : "bg-ink-2 text-paper"}`}>
      <p className="display mb-5 text-3xl">{cat.name}</p>
      <div className="-mx-4 overflow-x-auto px-4 pb-2">
        <div className="grid gap-4" style={{ gridTemplateColumns: `repeat(${rounds.length}, minmax(10rem, 1fr))`, minWidth: rounds.length * 180 }}>
          {rounds.map((r) => (
            <div key={r} className="flex flex-col">
              <p className={`label mb-2 ${light ? "text-ink/60" : "text-paper/50"}`}>{roundLabel(size, r)}</p>
              <div className="flex flex-1 flex-col justify-around gap-2">
                {Array.from({ length: size / 2 ** r }, (_, s) => {
                  const m = byKey.get(`${r}:${s}`);
                  return (
                    <div key={s} className={`border-l-4 ${m?.status === "live" ? "border-stamp" : m?.winner_entry ? (light ? "border-ink" : "border-kj") : light ? "border-ink/25" : "border-paper/20"} ${light ? "bg-white shadow-sm" : "bg-ink"}`}>
                      {[m?.a_entry ?? null, m?.b_entry ?? null].map((id, si) => {
                        const won = m?.winner_entry && m.winner_entry === id;
                        const lost = m?.winner_entry && id && m.winner_entry !== id;
                        return (
                          <div key={si} className={`flex items-center justify-between gap-2 px-2 py-1.5 text-sm ${si === 0 ? (light ? "border-b border-ink/10" : "border-b border-paper/10") : ""} ${won ? "bg-kj font-bold text-ink" : lost ? (light ? "text-ink/40 line-through" : "text-paper/40 line-through") : light ? "font-semibold text-ink" : "text-paper"}`}>
                            <span className="truncate">{id ? entryName(board, id) : m?.winner_entry && r === 1 ? "bye" : "TBA"}</span>
                            {seed(id) ? <span className="label text-[.6rem] opacity-60">#{seed(id)}</span> : null}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** 7 to Smoke board: holder of the floor, the line and points out of the target. */
export function SmokeView({ board, cat, dark = false }: { board: Board; cat: Category; dark?: boolean }) {
  const s = board.smoke.get(cat.slug);
  const target = cat.smoke_target;
  if (!s) return null;
  const order = [s.on_floor, ...s.queue].filter((x): x is number => x != null);
  const live = board.battles.find((b) => b.category === cat.slug && b.kind === "smoke" && b.status === "live");
  const onFloor = new Set(live ? dancersOf(live) : []);
  return (
    <div className={dark ? "rounded-2xl bg-ink-2 p-4 text-paper md:p-6" : "paper p-4 md:p-6"}>
      <div className="mb-4 flex items-end justify-between gap-3">
        <p className="display text-3xl">{cat.name}</p>
        <p className="label">Race to {target}</p>
      </div>
      {s.champion && <p className="mb-3 rounded-md bg-gold px-3 py-2 font-bold">👑 {entryName(board, s.champion)}</p>}
      <ol className={`border-b ${dark ? "border-paper/15" : "border-ink/20"}`}>
        {order.map((id) => {
          const p = s.points[String(id)] ?? 0;
          const hot = onFloor.has(id);
          return (
            <li key={id} className={`grid grid-cols-[1fr_auto] items-center gap-3 border-t px-2 py-2 ${dark ? "border-paper/15" : "border-ink/20"} ${hot ? (dark ? "bg-paper text-ink" : "bg-ink text-paper") : ""}`}>
              <span className="flex items-center gap-2 truncate font-bold">
                {hot && <span className="label bg-kj px-1.5 text-[.65rem] text-ink">On floor</span>}
                {id === s.on_floor && !hot && <span className={`label px-1.5 text-[.65rem] ${dark ? "bg-paper/15" : "bg-ink/10"}`}>Holds floor</span>}
                {entryName(board, id)}
              </span>
              <span className="flex gap-1" aria-label={`${p} of ${target} points`}>
                {Array.from({ length: target }, (_, b) => (
                  <span key={b} className={`h-4 w-4 border sm:h-5 sm:w-5 ${hot !== dark ? "border-paper" : "border-ink"} ${b < p ? (b === target - 1 ? "bg-gold" : "bg-kj") : b === target - 1 ? "bg-gold/25" : ""}`} />
                ))}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Prelim heats or a showcase running order, for the big screen: who dances when. Never scores. */
export function LineupView({ board, cat, light = false }: { board: Board; cat: Category; light?: boolean }) {
  const kinds = cat.phase === "showcase" || cat.format === "showcase" ? ["showcase"] : ["prelim", "tiebreak"];
  const list = board.battles.filter((b) => b.category === cat.slug && kinds.includes(b.kind))
    .sort((x, y) => (x.kind === y.kind ? 0 : x.kind === "tiebreak" ? 1 : -1) || x.slot - y.slot);
  if (!list.length) return null;
  const cols = list.length > 16 ? 3 : list.length > 6 ? 2 : 1;
  const what = (b: Battle) => (b.kind === "showcase" || !b.b_entry ? `No. ${b.slot}` : b.kind === "tiebreak" ? "Tie-break" : `Heat ${b.slot}`);
  return (
    <div className={`rounded-2xl p-4 md:p-6 ${light ? "bg-paper text-ink" : "bg-ink-2 text-paper"}`}>
      <div className="mb-4 flex items-end justify-between gap-3">
        <p className="display text-3xl">{cat.name}</p>
        <p className="label">{kinds[0] === "showcase" || list.every((b) => b.kind !== "prelim" || !b.b_entry) ? "Running order" : "Prelim heats"}</p>
      </div>
      <ol className="grid gap-x-4 gap-y-1" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {list.map((b) => (
          <li key={b.id} className={`flex items-center gap-2 rounded px-2 py-1 text-sm ${b.status === "live" ? "bg-stamp font-bold text-white" : b.status === "done" ? (light ? "text-ink/40" : "text-paper/40") : light ? "bg-white" : "bg-ink"}`}>
            <span className="w-16 shrink-0 text-xs font-bold opacity-70">{what(b)}</span>
            <span className="truncate font-semibold">{dancersOf(b).map((id) => entryName(board, id)).join(" vs ")}</span>
            <span className="ml-auto shrink-0 text-xs font-bold">{b.status === "live" ? "LIVE" : b.status === "done" ? "✓" : ""}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function battleTitle(board: Board, b: Battle) {
  const cat = board.cats.find((c) => c.slug === b.category);
  const what = b.kind === "prelim" ? (b.b_entry ? `Prelims · heat ${b.slot}${isThreeWay(b) ? " · 3-way" : ""}` : `Prelims · No. ${b.slot}`) : b.kind === "showcase" ? `Showcase · No. ${b.slot}` : b.kind === "smoke" ? `7 to Smoke · exchange ${b.slot}` : b.kind === "tiebreak" ? "Prelims · tie-break" : roundLabel(cat?.bracket_size ?? 16, b.round);
  return `${cat?.name ?? b.category} · ${what}`;
}
