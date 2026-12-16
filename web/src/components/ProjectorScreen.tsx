"use client";

// Big-screen mode for the venue projector. Reads the same cached /api/board as /live (polled, no
// Realtime), so it costs nothing extra. Shows who's on stage as a battle poster (names sized to fill
// the screen), who's next, flashes the winner when the team confirms a result, and rotates brackets /
// 7 to Smoke / podiums between battles. Votes and scores are never shown: they stay private to the crew.
// The team picks the categories, the kind of view and a light or dark theme in Run show → Big screen
// (kj_screen). Light is the default: it stays readable on low-lumen projectors. ?theme=dark|light in
// the URL overrides the theme for this one screen.

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { roundLabel } from "@/lib/tournament";
import type { ScreenView } from "@/lib/board";
import { dancersOf, entryName, formatOf, matchup, isSolo, loadPublicBoard, runOrder, useLive, type Battle, type Board } from "@/components/me/data";
import { BracketView, LineupView, PodiumView, SmokeView } from "@/components/me/boards";

/** Colours for each theme. Light: white background, black type; the green is only ever a fill. */
type Theme = { light: boolean; main: string; muted: string; faint: string; line: string; bar: string; accent: string; pipOff: string; button: string };
const THEMES: Record<"light" | "dark", Theme> = {
  light: {
    light: true, main: "bg-white text-ink", muted: "text-ink/60", faint: "text-ink/10", line: "border-ink/15", bar: "bg-paper",
    accent: "bg-kj px-[.6vw] text-ink", pipOff: "border-ink/35", button: "border-ink/30 text-ink/70 hover:bg-ink hover:text-paper",
  },
  dark: {
    light: false, main: "bg-ink text-paper", muted: "text-paper/55", faint: "text-paper/15", line: "border-paper/15", bar: "bg-ink-2",
    accent: "text-kj", pipOff: "border-paper/30", button: "border-paper/30 text-paper/70 hover:bg-paper hover:text-ink",
  },
};

/** ?theme=dark|light on the URL wins over the team's setting (e.g. one LED wall next to a projector). */
function useThemeOverride() {
  const [t, setT] = useState<"light" | "dark" | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("theme");
    const id = setTimeout(() => setT(q === "dark" || q === "light" ? q : null), 0);
    return () => clearTimeout(id);
  }, []);
  return t;
}

function useClock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { const tick = () => setNow(new Date()); tick(); const t = setInterval(tick, 15000); return () => clearInterval(t); }, []);
  return now ? now.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }) : "";
}

/** Is this category on the screen? The team's pick in kj_screen; none picked = all of them. */
const onScreen = (board: Board, slug: string) => !board.screen.cats.length || board.screen.cats.includes(slug);

/** The newest decided battle, flashed for a few seconds when it appears (not on first load). */
function useWinnerFlash(board: Board | null) {
  const seen = useRef<string | null>(null);
  const [flash, setFlash] = useState<Battle | null>(null);
  useEffect(() => {
    if (!board) return;
    const last = board.battles.filter((b) => b.winner_entry && b.decided_at && b.kind !== "prelim" && b.kind !== "showcase" && onScreen(board, b.category))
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
  const what = b.kind === "prelim" ? (b.b_entry ? `Prelims, heat ${b.slot}${three ? " (3-way)" : ""}` : `Prelims, No. ${b.slot}`)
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

export function ProjectorScreen({ logo, logoOnLight, logoOnLightFilter, name }: { logo: string; logoOnLight: string; logoOnLightFilter: boolean; name: string }) {
  const { data: board } = useLive(loadPublicBoard, [], 3000);
  const clock = useClock();
  const flash = useWinnerFlash(board);
  const zoom = useBoardZoom();
  const idleCursor = useIdleCursor();
  const themeOverride = useThemeOverride();
  const [full, setFull] = useState(false);
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  const th = THEMES[themeOverride ?? board?.screen.theme ?? "light"];
  const view: ScreenView = board?.screen.view ?? "auto";
  const cats = board ? board.cats.filter((c) => onScreen(board, c.slug)) : [];
  // The boards that take turns between battles (or all the time in "Board only").
  const panels: { key: string; name: string; node: ReactNode }[] = board ? cats.flatMap((c) => {
    const fmt = formatOf(c);
    const node = c.smoke && board.smoke.has(c.slug) ? (th.light ? <div className="rounded-2xl bg-paper p-1"><SmokeView board={board} cat={c} /></div> : <SmokeView board={board} cat={c} dark />)
      : !c.smoke && fmt !== "showcase" && (c.phase === "bracket" || c.phase === "finished") ? <BracketView board={board} cat={c} light={th.light} />
      : fmt === "showcase" && c.phase === "finished" && (c.podium ?? []).length ? <PodiumView board={board} cat={c} light={th.light} />
      // Prelims and a running showcase only make a board when the team picked the category or asked for boards.
      : (c.phase === "prelims" || c.phase === "showcase") && (view === "board" || board.screen.cats.length) ? <LineupView board={board} cat={c} light={th.light} />
      : null;
    return node ? [{ key: c.slug, name: c.name, node }] : [];
  }) : [];
  const at = useRotation(panels.length);

  if (!board) return <main className={`flex h-screen items-center justify-center ${th.main}`}><p className={`display animate-pulse text-[10vh] ${th.faint}`}>Kalcer Jam</p></main>;

  const order = runOrder(board).filter((b) => onScreen(board, b.category));
  const onStage = order.find((b) => b.status === "live");
  const live = view === "auto" || view === "stage" ? onStage : undefined;
  const next = view === "auto" || view === "stage" ? order.filter((b) => b.status === "pending" && b !== live && b.a_entry && (b.b_entry || isSolo(b))).slice(0, 3) : [];
  const title = onStage && view !== "logo" ? stageTitle(board, onStage) : null;

  return (
    <main className={`relative flex h-screen flex-col overflow-hidden ${th.main} ${idleCursor ? "cursor-none" : ""}`}>
      <header className="flex items-center gap-[2vw] px-[3vw] pt-[3vh]">
        <p className="display shrink-0 text-[3.4vh] leading-none">Kalcer <span className={th.accent}>Jam</span></p>
        {onStage && title && (
          <p className="flex min-w-0 items-center gap-[1vw] text-[2.6vh] font-bold">
            <span className="flex shrink-0 items-center gap-[.6vw] rounded-full bg-stamp px-[1vw] py-[.4vh] text-[2vh] text-white">
              <span className="h-[1.3vh] w-[1.3vh] animate-pulse rounded-full bg-white" />Live
            </span>
            <span className="truncate">{title.cat}</span>
            <span className={`shrink-0 font-normal ${th.muted}`}>{title.what}{onStage.vote_round > 1 ? `, extra round ${onStage.vote_round - 1}` : ""}</span>
          </p>
        )}
        <div className="ml-auto flex items-center gap-[1.5vw]">
          {!full && (
            <button onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}
              className={`rounded-full border px-4 py-1.5 text-sm ${th.button}`}>Full screen</button>
          )}
          <p className={`display text-[3.4vh] leading-none tabular-nums ${th.muted}`}>{clock}</p>
        </div>
      </header>

      {view === "logo" ? (
        <section className="flex flex-1 flex-col items-center justify-center gap-[4vh] px-[6vw]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={th.light ? logoOnLight : logo} alt={name} className={`kj-pop max-h-[55vh] w-[70vw] object-contain ${th.light && logoOnLightFilter ? "brightness-0" : ""}`} />
        </section>
      ) : live ? (
        <Stage key={live.id} board={board} live={live} th={th} />
      ) : view !== "stage" && panels.length ? (
        <section className="flex min-h-0 flex-1 flex-col px-[3vw] pt-[3vh]">
          <div className="min-h-0 flex-1 overflow-hidden">
            <div key={panels[at].key} className="kj-pop" style={{ zoom }}>{panels[at].node}</div>
          </div>
          {panels.length > 1 && (
            <ol className="flex gap-[2vw] py-[1.5vh] text-[2.2vh]" aria-label="Boards on rotation">
              {panels.map((p, i) => (
                <li key={p.key} className={`border-t-4 pt-[.6vh] font-semibold ${i === at ? (th.light ? "border-ink" : "border-kj") : `${th.line} ${th.muted}`}`}>{p.name}</li>
              ))}
            </ol>
          )}
        </section>
      ) : (
        <section className="flex flex-1 flex-col items-center justify-center gap-[2vh]">
          <p className={`display text-[24vh] leading-none ${th.faint}`}>Cypher</p>
          <p className={`text-[2.6vh] ${th.muted}`}>{view === "board" ? "Brackets show up here once a category is running." : "The next battle shows up here as soon as it\u2019s called."}</p>
        </section>
      )}

      {next.length > 0 && (
        <footer className={`grid items-end gap-[2.5vw] border-t px-[3vw] py-[2.2vh] ${th.line} ${th.bar}`}
          style={{ gridTemplateColumns: `auto minmax(0, 1.4fr)${next.length > 1 ? ` repeat(${next.length - 1}, minmax(0, 1fr))` : ""}` }}>
          <p className={`display self-center text-[3.4vh] leading-none ${th.accent}`}>Next</p>
          {next.map((b, i) => (
            <div key={b.id} className={`min-w-0 ${i === 0 ? "" : th.muted}`}>
              <p className={`truncate text-[1.8vh] ${th.muted}`}>{titleLine(stageTitle(board, b))}</p>
              {/* Same row height for every slot, so the small labels line up across the bar. */}
              <p className={`display flex h-[4.4vh] items-end leading-none ${i === 0 ? "text-[4.4vh]" : "text-[3.2vh]"}`}><span className="truncate">{matchup(board, b)}</span></p>
            </div>
          ))}
        </footer>
      )}

      {flash && view !== "logo" && view !== "board" && <WinnerFlash board={board} battle={flash} />}
    </main>
  );
}

/** Crew and city under a name: what the crowd shouts along to. */
function Origin({ board, id, th, className = "" }: { board: Board; id: number; th: Theme; className?: string }) {
  const e = board.entries.get(id);
  const bits = e ? [e.crew, e.city, e.country && e.country !== "ID" ? e.country : ""].filter(Boolean) : [];
  return bits.length ? <p className={`text-[2.6vh] font-semibold ${th.muted} ${className}`}>{bits.join(", ")}</p> : null;
}

/** Points out of the target as big squares; the last one is gold (the 7th win). */
function Pips({ points, target, th, right = false }: { points: number; target: number; th: Theme; right?: boolean }) {
  return (
    <div className={`mt-[1.6vh] flex gap-[.6vw] ${right ? "justify-end" : ""}`} aria-label={`${points} of ${target} points`}>
      {Array.from({ length: target }, (_, i) => (
        <span key={i} className={`h-[4.2vh] w-[4.2vh] border-2 ${i < points ? (i === target - 1 ? "border-gold bg-gold" : th.light ? "border-ink bg-kj" : "border-kj bg-kj") : i === target - 1 ? "border-gold" : th.pipOff}`} />
      ))}
    </div>
  );
}

/** What's on stage, as a battle poster. */
function Stage({ board, live, th }: { board: Board; live: Battle; th: Theme }) {
  const ids = dancersOf(live);
  const name = (id: number) => entryName(board, id);
  const smoke = live.kind === "smoke" ? board.smoke.get(live.category) : undefined;
  const target = board.cats.find((c) => c.slug === live.category)?.smoke_target ?? 7;

  // One dancer or crew: a showcase performance or a solo heat.
  if (ids.length === 1) {
    return (
      <section className="flex min-h-0 flex-1 flex-col justify-center px-[3vw]">
        <p className="display kj-in-left break-words leading-[.85]" style={fit(name(ids[0]), 92, 30)}>{name(ids[0])}</p>
        <Origin board={board} id={ids[0]} th={th} className="kj-in-right mt-[2vh]" />
      </section>
    );
  }

  // 3-way prelim heat: three names stacked, numbered in heat order.
  if (ids.length === 3) {
    return (
      <section className="flex min-h-0 flex-1 flex-col justify-center gap-[2.4vh] px-[3vw]">
        {ids.map((id, i) => (
          <div key={id} className={`flex items-baseline gap-[2vw] ${i % 2 ? "kj-in-right" : "kj-in-left"}`}>
            <span className={`display w-[5vw] shrink-0 text-center text-[7vh] leading-none ${th.light ? "bg-kj text-ink" : "text-kj"}`}>{i + 1}</span>
            <div className="min-w-0">
              <p className="display leading-[.85]" style={fit(name(id), 70, 17)}>{name(id)}</p>
              <Origin board={board} id={id} th={th} className="mt-[.6vh] text-[2.2vh]" />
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
        <Origin board={board} id={a} th={th} className="mt-[1vh]" />
        {smoke && <Pips points={smoke.points[String(a)] ?? 0} target={target} th={th} />}
      </div>
      <div className="my-[2.4vh] flex items-center gap-[2vw]" aria-hidden>
        <span className="h-[1.2vh] flex-1 bg-kj" />
        <span className="display -skew-x-12 bg-kj px-[2vw] py-[.6vh] text-[9vh] leading-none text-ink">vs</span>
        <span className="h-[1.2vh] flex-1 bg-kj" />
      </div>
      <div className="kj-in-right text-right">
        <p className="display leading-[.85]" style={fit(name(b), 80, cap)}>{name(b)}</p>
        <Origin board={board} id={b} th={th} className="mt-[1vh]" />
        {smoke && <Pips points={smoke.points[String(b)] ?? 0} target={target} th={th} right />}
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
