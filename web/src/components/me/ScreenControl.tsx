"use client";

// Team remote for the projector (/screen): which categories it shows, what kind of view, light or
// dark. Saved in kj_screen; the screen picks it up on its next poll (a few seconds).
import { SCREEN_DEFAULT, type ScreenSettings, type ScreenView } from "@/lib/board";
import { errMsg, sb, type Board } from "./data";
import { Btn, Notice, useAction } from "./ui";

const VIEWS: [ScreenView, string, string][] = [
  ["auto", "Auto", "Battle on stage when there is one; otherwise the boards of the chosen categories take turns."],
  ["stage", "Stage only", "Only the battle on stage and who's next. Nothing in between battles."],
  ["board", "Board only", "Bracket, 7 to Smoke line, running order or podium of the chosen categories. Ignores the stage."],
  ["logo", "Logo", "Just the Kalcer Jam logo: breaks, opening, sponsor slots."],
];

export function ScreenControl({ board, reload }: { board: Board; reload: () => Promise<void> }) {
  const { busy, run, note } = useAction();
  const cur = board.screen ?? SCREEN_DEFAULT;
  const save = (patch: Partial<ScreenSettings>) => run(async () => {
    const { data, error } = await sb().from("kj_screen").update(patch).eq("id", 1).select("id");
    if (error) throw new Error(/kj_screen/.test(error.message) ? "Run supabase/migrations/20261205000000_kalcerjam_judges_decide_and_screen.sql in the Supabase SQL editor first." : errMsg(error));
    if (!data?.length) throw new Error("The screen settings row is missing. Re-run the judges-decide-and-screen migration.");
    await reload();
  });
  const all = cur.cats.length === 0;
  const toggle = (slug: string) => {
    const set = new Set(all ? [] : cur.cats);
    if (set.has(slug)) set.delete(slug); else set.add(slug);
    save({ cats: board.cats.map((c) => c.slug).filter((s) => set.has(s)) });
  };
  const chip = (on: boolean) => `rounded-full border-2 px-3 py-1.5 text-sm font-bold disabled:opacity-40 ${on ? "border-ink bg-ink text-paper" : "border-ink/20 bg-white hover:border-ink"}`;

  return (
    <section className="rounded-2xl bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="display text-2xl">Big screen</h2>
        <a href="/screen" target="_blank" rel="noreferrer" className="text-sm font-semibold underline">Open /screen ↗</a>
      </div>
      {note && <div className="mt-2">{note}</div>}

      <p className="label mt-3 text-ink/55">Categories on the screen</p>
      <div className="mt-1 flex flex-wrap gap-1.5">
        <button disabled={busy} onClick={() => !all && save({ cats: [] })} className={chip(all)}>All</button>
        {board.cats.map((c) => (
          <button key={c.slug} disabled={busy} onClick={() => toggle(c.slug)} className={chip(!all && cur.cats.includes(c.slug))}>{c.name}</button>
        ))}
      </div>

      <p className="label mt-4 text-ink/55">Show</p>
      <div className="mt-1 grid gap-1.5 sm:grid-cols-4">
        {VIEWS.map(([v, label, hint]) => (
          <button key={v} disabled={busy} onClick={() => cur.view !== v && save({ view: v })} title={hint}
            className={`rounded-xl border-2 p-2 text-left disabled:opacity-40 ${cur.view === v ? "border-ink bg-ink text-paper" : "border-ink/20 hover:border-ink"}`}>
            <span className="block text-sm font-bold">{label}</span>
            <span className={`block text-xs ${cur.view === v ? "text-paper/70" : "text-ink/55"}`}>{hint}</span>
          </button>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="label text-ink/55">Background</span>
        <Btn kind={cur.theme === "light" ? "ink" : "ghost"} disabled={busy} onClick={() => cur.theme !== "light" && save({ theme: "light" })}>Light (for weak projectors)</Btn>
        <Btn kind={cur.theme === "dark" ? "ink" : "ghost"} disabled={busy} onClick={() => cur.theme !== "dark" && save({ theme: "dark" })}>Dark (LED wall / dark venue)</Btn>
      </div>
      {!all && <div className="mt-3"><Notice kind="info">Only {cur.cats.length === 1 ? "this category is" : "these categories are"} on the screen. Battles in other categories still run, they just don&apos;t show.</Notice></div>}
    </section>
  );
}
