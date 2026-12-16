"use client";

import type { ReactNode } from "react";
import { dancersOf, entryName, formatOf, loadPublicBoard, matchup, runOrder, useLive } from "@/components/me/data";
import { BracketView, PodiumView, SmokeView, battleTitle } from "@/components/me/boards";
import { SectionTag } from "./bits";

type Copy = { vs?: string; nowLabel: string; nextLabel: string; bracketsTag: string; smokeTag: string; footnote: string; stream: ReactNode };

/** Public live view from the cached /api/board (polled, no Realtime connection per viewer). Shows the static `preview` until the first battle exists. */
export function LiveBoard({ copy, preview }: { copy: Copy; preview: ReactNode }) {
  const { data: board } = useLive(loadPublicBoard, [], 4000);
  if (!board || board.battles.length === 0) return <>{preview}</>;

  const order = runOrder(board);
  const live = order.find((b) => b.status === "live");
  const next = order.filter((b) => b.status === "pending" && dancersOf(b).length > 0).slice(0, 2);
  const brackets = board.cats.filter((c) => !c.smoke && formatOf(c) !== "showcase" && (c.phase === "bracket" || c.phase === "finished"));
  const podiums = board.cats.filter((c) => formatOf(c) === "showcase" && c.phase === "finished" && (c.podium ?? []).length > 0);
  const smokes = board.cats.filter((c) => c.smoke && board.smoke.has(c.slug));

  return (
    <>
      <section className="mx-auto mt-16 max-w-7xl px-4 md:px-8">
        <div className="grid gap-px overflow-hidden rounded-2xl bg-ink text-paper md:grid-cols-[1.6fr_1fr]">
          <div className="bg-ink p-6">
            <p className="label flex items-center gap-2 text-stamp"><span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-stamp" />{copy.nowLabel}{live ? ` · ${battleTitle(board, live)}` : ""}</p>
            {live && dancersOf(live).length === 3 ? (
              <p className="display mt-4 break-words text-[clamp(1.8rem,5vw,3.4rem)] leading-tight">
                {dancersOf(live).map((id, i) => <span key={id}>{i > 0 && <span className="text-kj"> {copy.vs ?? "vs"} </span>}{entryName(board, id)}</span>)}
              </p>
            ) : live ? (
              <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                <p className="display break-words text-[clamp(2.2rem,7vw,4.5rem)]">{entryName(board, live.a_entry)}</p>
                <p className="display text-2xl text-kj">{live.b_entry ? copy.vs ?? "vs" : ""}</p>
                <p className="display break-words text-right text-[clamp(2.2rem,7vw,4.5rem)]">{live.b_entry ? entryName(board, live.b_entry) : ""}</p>
              </div>
            ) : (
              <p className="display mt-4 text-4xl text-paper/40">Cypher</p>
            )}
          </div>
          <div className="bg-ink-2 p-6">
            <p className="label text-paper/60">{copy.nextLabel}</p>
            {next.map((m, i) => (
              <p key={m.id} className={i === 0 ? "display mt-3 text-3xl" : "display mt-1 text-xl text-paper/60"}>
                {matchup(board, m)}
              </p>
            ))}
          </div>
        </div>
        {copy.stream}
      </section>

      {podiums.length > 0 && (
        <section className="mx-auto mt-24 max-w-7xl space-y-6 px-4 md:mt-32 md:px-8">
          {podiums.map((c) => <PodiumView key={c.slug} board={board} cat={c} />)}
        </section>
      )}

      {brackets.length > 0 && (
        <section className="mx-auto mt-24 max-w-7xl space-y-6 px-4 md:mt-32 md:px-8">
          <SectionTag>{copy.bracketsTag}</SectionTag>
          {brackets.map((c) => <BracketView key={c.slug} board={board} cat={c} />)}
        </section>
      )}

      {smokes.length > 0 && (
        <section className="mx-auto mt-24 grid max-w-7xl gap-8 px-4 md:mt-32 md:px-8 lg:grid-cols-2">
          <div className="lg:col-span-2"><SectionTag>{copy.smokeTag}</SectionTag></div>
          {smokes.map((c) => <SmokeView key={c.slug} board={board} cat={c} />)}
        </section>
      )}

      <p className="label mx-auto mt-10 max-w-7xl px-4 text-ink/60 md:px-8">{copy.footnote}</p>
    </>
  );
}
