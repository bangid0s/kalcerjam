"use client";

// Big-screen mode for the venue projector. Reads the same cached /api/board as /live (polled, no
// Realtime), so it costs nothing extra. Shows who's on stage as a battle poster (names sized to fill
// the screen), who's next, flashes the winner when the team confirms a result, and rotates brackets /
// 7 to Smoke / podiums between battles. Votes and scores are never shown: they stay private to the crew.

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { roundLabel } from "@/lib/tournament";
import { dancersOf, entryName, formatOf, matchup, isSolo, loadPublicBoard, runOrder, useLive, type Battle, type Board } from "@/components/me/data";
import { BracketView, PodiumView, SmokeView } from "@/components/me/boards";

function useClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { const tick = () => setNow(new Date()); tick(); const t = setInterval(tick, 15000); return () => clearInterval(t); }, []);
  return now ? now.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }) : "";
}

/** The newest decided battle, flashed for a few seconds when it appears (not on first load). */
function useWinnerFlash(board: Board | null) {
  const seen = useRef<string | null>(null);
  const [flash, setFlash] = useState<Battle | null>(null);
  useEffect(() => {
    if (!board) return;
    const last = board.battles.filter((b) => b.winner_entry && b.decided_at && b.kind !== "prelim" && b.kind !== "showcase")
      .sort((x, y) => (y.decided_at ?? "").localeCompare(x.decided_at ?? ""))[0];
    const key = last ? `${last.id}:${last.decided_at}` : "";
    if (seen.current === null) { seen.current = key; return; }
    if (key && key !== seen.current) {
      seen.current = key;
      const show = setTimeout(() => setFlash(last), 0);
      const hide = setTimeout(() => setFlash((f) => (f?.id === last.id ? null : f)), 7000);
      return () => { clearTimeout(show); clearTimeout(hide); };
    }
  }, [board]);
  return flash;
}

/** Rotate between the boards worth showing while nobody is on stage. */
function useRotation(n: number, ms = 12000) {
  const [i, setI] = useState(0);
  useEffect(() => { if (n < 2) return; const t = setInterval(() => setI((x) => x + 1), ms); return () => clearInterval(t); }, [n, ms]);
  return n ? i % n : 0;
}

/** Scale the (phone-sized) bracket / smoke / podium boards up to the projector. */
function useBoardZoom() {
  const [z, setZ] = useState(1);
  useEffect(() => {
    const fitZoom = () => setZ(Math.max(1, Math.min(window.innerWidth / 1000, window.innerHeight / 560)));
    fitZoom();
    window.addEventListener("resize", fitZoom);
    return () => window.removeEventListener("resize", fitZoom);
  }, []);
  return z;
}

/** Hide the mouse pointer after a few still seconds, so it doesn't sit on the projected image. */
function useIdleCursor(ms = 3000) {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const wake = () => { setIdle(false); clearTimeout(t); t = setTimeout(() => setIdle(true), ms); };
    wake();
    window.addEventListener("mousemove", wake);
    return () => { clearTimeout(t); window.removeEventListener("mousemove", wake); };
  }, [ms]);
  return idle;
}

/** Category name and what's being danced, kept apart so the smoke title doesn't say "7 to Smoke" twice. */
function stageTitle(board: Board, b: Battle): { cat: string; what: string } {
  const cat = board.cats.find((c) => c.slug === b.category);
  const three = dancersOf(b).length === 3;
  const what = b.kind === "prelim" ? `Prelims, heat ${b.slot}${three ? " (3-way)" : ""}`
    : b.kind === "showcase" ? `Performance ${b.slot}`
    : b.kind === "smoke" ? `Exchange ${b.slot}`
    : b.kind === "tiebreak" ? "Prelims tie-break"
    : roundLabel(cat?.bracket_size ?? 16, b.round);
  return { cat: cat?.name ?? b.category, what };
}
const titleLine = (t: { cat: string; what: string }) => `${t.cat}, ${t.what.charAt(0).toLowerCase()}${t.what.slice(1)}`;

/** Anton is condensed: about half an em per character. Size a name so it fills `width` vw, capped at `max` vh. */
const fit = (name: string, width: number, max: number): CSSProperties => ({
  fontSize: `min(${max}vh, ${(width / Math.max(name.length, 4) / 0.5).toFixed(2)}vw)`,
});

export function ProjectorScreen() {
  const { data: board } = useLive(loadPublicBoard, [], 3000);
  const clock = useClock();
  const flash = useWinnerFlash(board);
  const zoom = useBoardZoom();
  const idleCursor = useIdleCursor();
  const [full, setFull] = useState(false);
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  const panels: { key: string; name: string; node: ReactNode }[] = board ? [
    ...board.cats.filter((c) => c.smoke && board.smoke.has(c.slug)).map((c) => ({ key: c.slug, name: c.name, node: <SmokeView board={board} cat={c} dark /> })),
    ...board.cats.filter((c) => !c.smoke && formatOf(c) !== "showcase" && (c.phase === "bracket" || c.phase === "finished")).map((c) => ({ key: c.slug, name: c.name, node: <BracketView board={board} cat={c} /> })),
    ...board.cats.filter((c) => formatOf(c) === "showcase" && c.phase === "finished" && (c.podium ?? []).length).map((c) => ({ key: c.slug, name: c.name, node: <PodiumView board={board} cat={c} /> })),
  ] : [];
  const at = useRotation(panels.length);

  if (!board) return <main className="flex h-screen items-center justify-center bg-ink"><p className="display animate-pulse text-[10vh] text-paper/25">Kalcer Jam</p></main>;

  const order = runOrder(board);
  const live = order.find((b) => b.status === "live");
  const next = order.filter((b) => b.status === "pending" && b !== live && b.a_entry && (b.b_entry || isSolo(b))).slice(0, 3);
  const title = live ? stageTitle(board, live) : null;

  return (
    <main className={`relative flex h-screen flex-col overflow-hidden bg-ink text-paper ${idleCursor ? "cursor-none" : ""}`}>
      <header className="flex items-center gap-[2vw] px-[3vw] pt-[3vh]">
        <p className="display shrink-0 text-[3.4vh] leading-none">Kalcer <span className="text-kj">Jam</span></p>
        {live && title && (
          <p className="flex min-w-0 items-center gap-[1vw] text-[2.6vh] font-bold">
            <span className="flex shrink-0 items-center gap-[.6vw] rounded-full bg-stamp px-[1vw] py-[.4vh] text-[2vh] text-white">
              <span className="h-[1.3vh] w-[1.3vh] animate-pulse rounded-full bg-white" />Live
            </span>
            <span className="truncate">{title.cat}</span>
            <span className="shrink-0 font-normal text-paper/55">{title.what}{live.vote_round > 1 ? `, extra round ${live.vote_round - 1}` : ""}</span>
          </p>
        )}
        <div className="ml-auto flex items-center gap-[1.5vw]">
          {!full && (
            <button onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}
              className="rounded-full border border-paper/30 px-4 py-1.5 text-sm text-paper/70 hover:bg-paper hover:text-ink">Full screen</button>
          )}
          <p className="display text-[3.4vh] leading-none text-paper/50 tabular-nums">{clock}</p>
        </div>
      </header>

      {live ? (
        <Stage key={live.id} board={board} live={live} />
      ) : panels.length ? (
        <section className="flex min-h-0 flex-1 flex-col px-[3vw] pt-[3vh]">
          <div className="min-h-0 flex-1 overflow-hidden">
            <div key={panels[at].key} className="kj-pop" style={{ zoom }}>{panels[at].node}</div>
          </div>
          {panels.length > 1 && (
            <ol className="flex gap-[1.5vw] py-[1.5vh] text-[1.8vh]" aria-label="Boards on rotation">
              {panels.map((p, i) => (
                <li key={p.key} className={`border-t-4 pt-[.6vh] ${i === at ? "border-kj text-paper" : "border-paper/15 text-paper/40"}`}>{p.name}</li>
              ))}
            </ol>
          )}
        </section>
      ) : (
        <section className="flex flex-1 flex-col items-center justify-center gap-[2vh]">
          <p className="display text-[24vh] leading-none text-paper/15">Cypher</p>
          <p className="text-[2.6vh] text-paper/45">The next battle shows up here as soon as it&apos;s called.</p>
        </section>
      )}

      {next.length > 0 && (
        <footer className="grid items-end gap-[2.5vw] border-t border-paper/15 bg-ink-2 px-[3vw] py-[2.2vh]"
          style={{ gridTemplateColumns: `auto minmax(0, 1.4fr)${next.length > 1 ? ` repeat(${next.length - 1}, minmax(0, 1fr))` : ""}` }}>
          <p className="display self-center text-[3.4vh] leading-none text-kj">Next</p>
          {next.map((b, i) => (
            <div key={b.id} className={`min-w-0 ${i === 0 ? "" : "text-paper/50"}`}>
              <p className="truncate text-[1.8vh] text-paper/50">{titleLine(stageTitle(board, b))}</p>
              <p className={`display truncate leading-none ${i === 0 ? "text-[4.4vh]" : "text-[3.2vh]"}`}>{matchup(board, b)}</p>
            </div>
          ))}
        </footer>
      )}

      {flash && <WinnerFlash board={board} battle={flash} />}
    </main>
  );
}

/** Crew and city under a name: what the crowd shouts along to. */
function Origin({ board, id, className = "" }: { board: Board; id: number; className?: string }) {
  const e = board.entries.get(id);
  const bits = e ? [e.crew, e.city, e.country && e.country !== "ID" ? e.country : ""].filter(Boolean) : [];
  return bits.length ? <p className={`text-[2.6vh] font-semibold text-paper/55 ${className}`}>{bits.join(", ")}</p> : null;
}

/** Points out of the target as big squares; the last one is gold (the 7th win). */
function Pips({ points, target, right = false }: { points: number; target: number; right?: boolean }) {
  return (
    <div className={`mt-[1.6vh] flex gap-[.6vw] ${right ? "justify-end" : ""}`} aria-label={`${points} of ${target} points`}>
      {Array.from({ length: target }, (_, i) => (
        <span key={i} className={`h-[4.2vh] w-[4.2vh] border-2 ${i < points ? (i === target - 1 ? "border-gold bg-gold" : "border-kj bg-kj") : i === target - 1 ? "border-gold/60" : "border-paper/30"}`} />
      ))}
    </div>
  );
}

/** What's on stage, as a battle poster. */
function Stage({ board, live }: { board: Board; live: Battle }) {
  const ids = dancersOf(live);
  const name = (id: number) => entryName(board, id);
  const smoke = live.kind === "smoke" ? board.smoke.get(live.category) : undefined;
  const target = board.cats.find((c) => c.slug === live.category)?.smoke_target ?? 7;

  // One dancer or crew: a showcase performance or a solo heat.
  if (ids.length === 1) {
    return (
      <section className="flex min-h-0 flex-1 flex-col justify-center px-[3vw]">
        <p className="display kj-in-left break-words leading-[.85]" style={fit(name(ids[0]), 92, 30)}>{name(ids[0])}</p>
        <Origin board={board} id={ids[0]} className="kj-in-right mt-[2vh]" />
      </section>
    );
  }

  // 3-way prelim heat: three names stacked, numbered in heat order.
  if (ids.length === 3) {
    return (
      <section className="flex min-h-0 flex-1 flex-col justify-center gap-[2.4vh] px-[3vw]">
        {ids.map((id, i) => (
          <div key={id} className={`flex items-baseline gap-[2vw] ${i % 2 ? "kj-in-right" : "kj-in-left"}`}>
            <span className="display w-[5vw] shrink-0 text-[7vh] leading-none text-kj">{i + 1}</span>
            <div className="min-w-0">
              <p className="display leading-[.85]" style={fit(name(id), 70, 17)}>{name(id)}</p>
              <Origin board={board} id={id} className="mt-[.6vh] text-[2.2vh]" />
            </div>
          </div>
        ))}
      </section>
    );
  }

  // Two dancers: A top left, the VS slab across the middle, B bottom right. Smaller with points under the names.
  const [a, b] = ids;
  const cap = smoke ? 17 : 24;
  return (
    <section className="flex min-h-0 flex-1 flex-col justify-center px-[3vw]">
      <div className="kj-in-left">
        <p className="display leading-[.85]" style={fit(name(a), 80, cap)}>{name(a)}</p>
        <Origin board={board} id={a} className="mt-[1vh]" />
        {smoke && <Pips points={smoke.points[String(a)] ?? 0} target={target} />}
      </div>
      <div className="my-[2.4vh] flex items-center gap-[2vw]" aria-hidden>
        <span className="h-[1.2vh] flex-1 bg-kj" />
        <span className="display -skew-x-12 bg-kj px-[2vw] py-[.6vh] text-[9vh] leading-none text-ink">vs</span>
        <span className="h-[1.2vh] flex-1 bg-kj" />
      </div>
      <div className="kj-in-right text-right">
        <p className="display leading-[.85]" style={fit(name(b), 80, cap)}>{name(b)}</p>
        <Origin board={board} id={b} className="mt-[1vh]" />
        {smoke && <Pips points={smoke.points[String(b)] ?? 0} target={target} right />}
      </div>
    </section>
  );
}

/** Full-screen winner card for a few seconds after the team confirms a result. Gold when it decides the champion. */
function WinnerFlash({ board, battle }: { board: Board; battle: Battle }) {
  const won = entryName(board, battle.winner_entry);
  const lost = dancersOf(battle).filter((id) => id !== battle.winner_entry).map((id) => entryName(board, id)).join(" and ");
  const champion = board.cats.find((c) => c.slug === battle.category)?.phase === "finished";
  return (
    <div className={`fixed inset-0 z-50 flex flex-col justify-center px-[4vw] text-ink ${champion ? "bg-gold" : "bg-kj"}`} role="status">
      <p className="text-[3vh] font-bold">{titleLine(stageTitle(board, battle))}</p>
      <p className="display kj-slam mt-[2vh] break-words leading-[.85]" style={fit(won, 92, 30)}>{won}</p>
      <p className="display mt-[3vh] text-[8vh] leading-none">{champion ? "Champion" : "Wins"}</p>
      {lost && !champion && <p className="mt-[1.5vh] text-[2.6vh] font-semibold text-ink/60">over {lost}</p>}
    </div>
  );
}
