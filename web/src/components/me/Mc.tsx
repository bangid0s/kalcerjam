"use client";

import { useState } from "react";
import type { Lang } from "@/lib/i18n";
import { BOARD_TABLES, dancersOf, entryName, formatOf, isSolo, loadBoard, matchup, runOrder, useLive, type Board } from "./data";
import { BracketView, PodiumView, SmokeView, battleTitle } from "./boards";
import { AllBrackets, DancerList } from "./lists";
import { jt } from "./judge-i18n";
import { Card, Notice, Pill } from "./ui";

type Tab = "stage" | "dancers" | "brackets";

/** MC screen: the run sheet (on stage, up next, results to announce), every dancer per category,
 *  and every heat list / bracket. Read only. */
export function Mc({ lang = "en" }: { lang?: Lang }) {
  const { data: board, error } = useLive(loadBoard, BOARD_TABLES, 8000);
  const [tab, setTab] = useState<Tab>("stage");
  const t = jt(lang);
  if (error) return <Notice kind="err">{error}</Notice>;
  if (!board) return <p>{t("loading")}</p>;

  const tabs: [Tab, string][] = [["stage", t("tabStage")], ["dancers", t("tabDancers")], ["brackets", t("tabBrackets")]];
  return (
    <div className="space-y-6">
      <nav className="flex gap-1 rounded-full bg-ink p-1 text-sm font-bold sm:w-fit" role="tablist">
        {tabs.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`flex-1 rounded-full px-4 py-2 sm:flex-none ${tab === k ? "bg-kj text-ink" : "text-paper/70 hover:text-paper"}`}>{label}</button>
        ))}
      </nav>
      {tab === "stage" && <RunSheet board={board} />}
      {tab === "dancers" && <DancerList board={board} lang={lang} />}
      {tab === "brackets" && <AllBrackets board={board} lang={lang} />}
    </div>
  );
}

function RunSheet({ board }: { board: Board }) {
  const order = runOrder(board);
  const live = order.find((b) => b.status === "live");
  const next = order.filter((b) => b.status === "pending" && b !== live && dancersOf(b).length > 0).slice(0, 6);
  const recent = [...board.battles].filter((b) => b.winner_entry && b.kind !== "prelim" && b.decided_at).sort((x, y) => (y.decided_at ?? "").localeCompare(x.decided_at ?? "")).slice(0, 6);
  const champions = board.cats.filter((c) => c.phase === "finished");

  return (
    <div className="space-y-6">
      <Card dark title="On stage" aside={live && <Pill tone="live">LIVE</Pill>}>
        {live ? (
          <>
            <p className="label text-paper/60">{battleTitle(board, live)}{live.vote_round > 1 ? ` · extra round ${live.vote_round - 1}` : ""}</p>
            {dancersOf(live).length === 3 ? (
              <div className="mt-4 grid gap-4 md:grid-cols-3">
                {dancersOf(live).map((id) => <Cue key={id} board={board} id={id} small />)}
              </div>
            ) : (
              <div className="mt-4 grid items-center gap-4 md:grid-cols-[1fr_auto_1fr]">
                <Cue board={board} id={live.a_entry} />
                {!isSolo(live) && <><p className="display text-center text-4xl text-kj">vs</p><Cue board={board} id={live.b_entry} right /></>}
              </div>
            )}
          </>
        ) : (
          <p className="text-paper/60">Nothing on stage. Cypher time.</p>
        )}
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card title="Up next">
          {next.length ? (
            <ol className="divide-y divide-ink/10">
              {next.map((b, i) => (
                <li key={b.id} className="py-2">
                  <p className="text-xs text-ink/55">{battleTitle(board, b)}</p>
                  <p className={i === 0 ? "display text-2xl" : "font-bold"}>{matchup(board, b)}{isSolo(b) && b.kind !== "showcase" ? " (solo)" : ""}</p>
                </li>
              ))}
            </ol>
          ) : <p className="text-ink/60">Nothing queued.</p>}
        </Card>
        <Card title="Results to announce">
          {recent.length ? (
            <ul className="divide-y divide-ink/10">
              {recent.map((b) => (
                <li key={b.id} className="py-2">
                  <p className="text-xs text-ink/55">{battleTitle(board, b)}{b.walkover ? " · walkover" : ""}</p>
                  <p><b className="bg-kj px-1">{entryName(board, b.winner_entry)}</b> beat {entryName(board, b.winner_entry === b.a_entry ? b.b_entry : b.a_entry)}</p>
                </li>
              ))}
            </ul>
          ) : <p className="text-ink/60">No results yet.</p>}
        </Card>
      </div>

      {champions.length > 0 && (
        <Card title="Champions">
          <ul className="grid gap-2 sm:grid-cols-2">
            {champions.map((c) => {
              const final = board.battles.filter((b) => b.category === c.slug && b.kind === "bracket").sort((x, y) => y.round - x.round)[0];
              const champ = formatOf(c) === "showcase" ? c.podium?.[0] : c.smoke ? board.smoke.get(c.slug)?.champion : final?.winner_entry;
              return <li key={c.slug} className="rounded-lg bg-paper p-3"><p className="text-sm text-ink/55">{c.name}</p><p className="display text-2xl">👑 {entryName(board, champ)}</p></li>;
            })}
          </ul>
        </Card>
      )}

      {board.cats.filter((c) => c.phase === "smoke" || (c.smoke && c.phase === "finished")).map((c) => <SmokeView key={c.slug} board={board} cat={c} />)}
      {board.cats.filter((c) => formatOf(c) === "showcase" && c.phase === "finished").map((c) => <PodiumView key={c.slug} board={board} cat={c} />)}
      {board.cats.filter((c) => !c.smoke && formatOf(c) !== "showcase" && (c.phase === "bracket" || c.phase === "finished")).map((c) => <BracketView key={c.slug} board={board} cat={c} />)}
    </div>
  );
}

function Cue({ board, id, right = false, small = false }: { board: Board; id: number | null; right?: boolean; small?: boolean }) {
  const e = id ? board.entries.get(id) : null;
  return (
    <div className={right ? "md:text-right" : ""}>
      <p className={`display break-words ${small ? "text-[clamp(2rem,4.5vw,3.4rem)]" : "text-[clamp(2.4rem,7vw,5rem)]"}`}>{e?.label ?? (id ? `#${id}` : "Solo")}</p>
      {e && <p className="text-paper/60">{[e.crew, e.city, e.country !== "ID" ? e.country : ""].filter(Boolean).join(" · ")}{e.seed ? ` · seed #${e.seed}` : ""}</p>}
    </div>
  );
}
