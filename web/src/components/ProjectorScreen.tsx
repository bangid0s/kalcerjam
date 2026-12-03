"use client";

// Big-screen mode for the venue projector. Reads the same cached /api/board as /live (polled, no
// Realtime), so it costs nothing extra. Shows who's on stage in huge type, who's next, flashes the
// winner when the team confirms a result, and rotates brackets / 7 to Smoke / podiums between battles.
// Votes and scores are never shown: they stay private to the crew.

import { useEffect, useRef, useState } from "react";
import { dancersOf, entryName, formatOf, matchup, isSolo, loadPublicBoard, runOrder, useLive, type Battle, type Board } from "@/components/me/data";
import { BracketView, PodiumView, SmokeView, battleTitle } from "@/components/me/boards";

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

export function ProjectorScreen() {
  const { data: board } = useLive(loadPublicBoard, [], 3000);
  const clock = useClock();
  const flash = useWinnerFlash(board);
  const [full, setFull] = useState(false);

  const panels = board ? [
    ...board.cats.filter((c) => c.smoke && board.smoke.has(c.slug)).map((c) => <SmokeView key={c.slug} board={board} cat={c} />),
    ...board.cats.filter((c) => formatOf(c) === "showcase" && c.phase === "finished" && (c.podium ?? []).length).map((c) => <PodiumView key={c.slug} board={board} cat={c} />),
    ...board.cats.filter((c) => !c.smoke && formatOf(c) !== "showcase" && (c.phase === "bracket" || c.phase === "finished")).map((c) => <BracketView key={c.slug} board={board} cat={c} />),
  ] : [];
  const at = useRotation(panels.length);

  const goFull = () => { document.documentElement.requestFullscreen?.().then(() => setFull(true)).catch(() => {}); };

  if (!board) return <main className="flex h-screen items-center justify-center"><p className="display animate-pulse text-6xl text-paper/30">KALCER JAM</p></main>;

  const order = runOrder(board);
  const live = order.find((b) => b.status === "live");
  const next = order.filter((b) => b.status === "pending" && b.a_entry && (b.b_entry || isSolo(b))).slice(0, 3);
  const name = (id: number | null) => entryName(board, id);
  const smoke = live?.kind === "smoke" ? board.smoke.get(live.category) : undefined;
  const target = live ? board.cats.find((c) => c.slug === live.category)?.smoke_target : undefined;

  return (
    <main className="flex h-screen flex-col gap-[2vh] p-[3vh]">
      <header className="flex items-center justify-between">
        <p className="display text-[4vh] tracking-wide">KALCER <span className="text-kj">JAM</span></p>
        <div className="flex items-center gap-4">
          {!full && <button onClick={goFull} className="rounded-full border border-paper/30 px-4 py-1.5 text-sm text-paper/70 hover:bg-paper hover:text-ink">Full screen</button>}
          <p className="display text-[4vh] text-paper/60">{clock}</p>
        </div>
      </header>

      {live ? (
        <section className="flex min-h-0 flex-1 flex-col justify-center rounded-[3vh] bg-ink-2 px-[4vw] py-[4vh]">
          <p className="label flex items-center gap-3 text-[2.4vh] text-stamp">
            <span className="h-[2vh] w-[2vh] animate-pulse rounded-full bg-stamp" />On stage · {battleTitle(board, live)}{live.vote_round > 1 ? ` · extra round ${live.vote_round - 1}` : ""}
          </p>
          {live.c_entry ? (
            <div className="mt-[3vh] grid grid-cols-3 items-center gap-[3vw]">
              {dancersOf(live).map((id) => <p key={id} className="display break-words text-center text-[clamp(3rem,9vh,8rem)] leading-none">{name(id)}</p>)}
            </div>
          ) : live.b_entry ? (
            <div className="mt-[3vh] grid grid-cols-[1fr_auto_1fr] items-center gap-[3vw]">
              <Side name={name(live.a_entry)} points={smoke?.points[String(live.a_entry)]} target={target} />
              <p className="display text-[8vh] text-kj">VS</p>
              <Side name={name(live.b_entry)} points={smoke?.points[String(live.b_entry)]} target={target} right />
            </div>
          ) : (
            <p className="display mt-[3vh] break-words text-[clamp(4rem,14vh,12rem)] leading-none">{name(live.a_entry)}</p>
          )}
        </section>
      ) : panels.length ? (
        <section className="min-h-0 flex-1 overflow-hidden [&_.display]:text-[1.15em]" style={{ zoom: 1.35 }}>{panels[at]}</section>
      ) : (
        <section className="flex flex-1 items-center justify-center"><p className="display text-[16vh] text-paper/20">CYPHER</p></section>
      )}

      {next.length > 0 && (
        <footer className="grid gap-[1.5vw] rounded-[3vh] bg-ink-2 px-[2vw] py-[2vh]" style={{ gridTemplateColumns: `auto repeat(${next.length}, minmax(0, 1fr))` }}>
          <p className="label self-center text-[2vh] text-paper/50">Up next</p>
          {next.map((b, i) => (
            <div key={b.id} className={i === 0 ? "" : "opacity-60"}>
              <p className="text-[1.8vh] text-paper/50">{battleTitle(board, b)}</p>
              <p className="display truncate text-[3.6vh]">{matchup(board, b)}</p>
            </div>
          ))}
        </footer>
      )}

      {flash && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-kj text-ink" role="status">
          <p className="label text-[3vh]">{battleTitle(board, flash)}</p>
          <p className="display mt-[2vh] px-[4vw] text-center text-[clamp(4rem,18vh,16rem)] leading-none">{name(flash.winner_entry)}</p>
          <p className="display mt-[3vh] text-[6vh]">WINS</p>
        </div>
      )}
    </main>
  );
}

function Side({ name, points, target, right = false }: { name: string; points?: number; target?: number; right?: boolean }) {
  return (
    <div className={right ? "text-right" : ""}>
      <p className="display break-words text-[clamp(3rem,11vh,10rem)] leading-none">{name}</p>
      {points !== undefined && <p className="mt-[1vh] text-[3vh] font-bold text-kj">{points}{target ? ` / ${target}` : ""} pts</p>}
    </div>
  );
}
