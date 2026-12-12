"use client";

// Read-only lists shared by the judge and MC screens: every dancer per category, and every
// heat list / bracket / 7 to Smoke board / podium. Names only, never scores or votes.
import { useState } from "react";
import type { Lang } from "@/lib/i18n";
import { dancersOf, entryName, formatOf, isThreeWay, type Board, type Category } from "./data";
import { BracketView, PodiumView, SmokeView } from "./boards";
import { Card, Pill } from "./ui";
import { PHASE_LABEL, jt } from "./judge-i18n";

/** Every active dancer per category, searchable by name, crew, city or dancer ID. */
export function DancerList({ board, lang }: { board: Board; lang: Lang }) {
  const t = jt(lang);
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  return (
    <div className="space-y-4">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("searchDancers")} className="w-full max-w-md rounded-md border-2 border-ink bg-white px-3 py-2.5" />
      <div className="grid gap-4 md:grid-cols-2">
        {board.cats.map((c) => {
          const list = [...board.entries.values()]
            .filter((e) => e.category === c.slug && e.status === "active")
            .filter((e) => !needle || [e.label, e.crew, e.city, e.code ?? ""].join(" ").toLowerCase().includes(needle))
            .sort((a, b) => (a.seed ?? 999) - (b.seed ?? 999) || a.label.localeCompare(b.label));
          return (
            <Card key={c.slug} title={c.name} aside={<span className="flex gap-1"><Pill tone="ink">{PHASE_LABEL[c.phase][lang]}</Pill><Pill>{list.length}</Pill></span>}>
              {list.length ? (
                <ol className="text-sm">
                  {list.map((e) => (
                    <li key={e.id} className="flex justify-between gap-2 border-t border-ink/10 py-1.5">
                      <span><b>{e.label}</b>{e.invited && <span className="ml-1 text-xs text-ink/50">{t("invited")}</span>}<br /><span className="text-ink/55">{[e.code, e.crew, e.city, e.country !== "ID" ? e.country : ""].filter(Boolean).join(" · ")}</span></span>
                      {e.seed ? <span className="font-bold">#{e.seed}</span> : null}
                    </li>
                  ))}
                </ol>
              ) : <p className="text-sm text-ink/50">{t("noDancers")}</p>}
            </Card>
          );
        })}
      </div>
      <p className="text-sm text-ink/55">{t("liveUpdates")}</p>
    </div>
  );
}

/** Prelim heats of one category in running order, with 3-way heats marked, plus any tie-break battles. */
export function HeatsView({ board, cat, lang }: { board: Board; cat: Category; lang: Lang }) {
  const t = jt(lang);
  const heats = board.battles.filter((b) => b.category === cat.slug && (b.kind === "prelim" || b.kind === "tiebreak"))
    .sort((x, y) => (x.kind === y.kind ? 0 : x.kind === "prelim" ? -1 : 1) || x.slot - y.slot);
  if (!heats.length) return null;
  const done = heats.filter((h) => h.kind === "prelim" && h.status === "done").length;
  const total = heats.filter((h) => h.kind === "prelim").length;
  return (
    <div className="rounded-2xl bg-ink-2 p-4 text-paper md:p-6">
      <div className="mb-4 flex items-end justify-between gap-3">
        <p className="display text-3xl">{cat.name}</p>
        <p className="label text-paper/50">{t("prelimHeats")} · {done}/{total}</p>
      </div>
      <ol className="grid gap-2 sm:grid-cols-2">
        {heats.map((h) => {
          const ids = dancersOf(h);
          return (
            <li key={h.id} className={`border-l-2 bg-ink px-3 py-2 ${h.status === "live" ? "border-stamp" : h.status === "done" ? "border-paper/20 opacity-60" : "border-kj"}`}>
              <p className="label flex flex-wrap items-center gap-1.5 text-[.65rem] text-paper/50">
                {h.kind === "tiebreak" ? t("tiebreak") : h.b_entry ? t("heat", { n: h.slot }) : t("dancerNo", { n: h.slot })}
                {isThreeWay(h) && <span className="bg-kj px-1 text-ink">{t("threeWay")}</span>}
                {h.status === "live" && <span className="bg-stamp px-1 text-white">LIVE</span>}
                {h.status === "done" && <span>✓</span>}
              </p>
              <p className="font-bold">
                {ids.map((id, i) => (
                  <span key={id}>{i > 0 && <span className="font-normal text-paper/40"> vs </span>}<span className={h.winner_entry === id ? "bg-kj px-1 text-ink" : ""}>{entryName(board, id)}</span></span>
                ))}
                {ids.length === 1 && <span className="font-normal text-paper/50">{t("solo")}</span>}
              </p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Everything that has a draw: prelim heats while they run, brackets, 7 to Smoke boards and showcase podiums. */
export function AllBrackets({ board, lang }: { board: Board; lang: Lang }) {
  const t = jt(lang);
  const heats = board.cats.filter((c) => c.phase === "prelims" && board.battles.some((b) => b.category === c.slug && b.kind === "prelim"));
  const smoke = board.cats.filter((c) => formatOf(c) === "smoke" && board.smoke.has(c.slug));
  const brackets = board.cats.filter((c) => formatOf(c) !== "smoke" && formatOf(c) !== "showcase" && (c.phase === "bracket" || c.phase === "finished"));
  const podiums = board.cats.filter((c) => formatOf(c) === "showcase" && c.phase === "finished");
  if (!heats.length && !smoke.length && !brackets.length && !podiums.length) return <Card title={t("noBrackets")}><p className="text-ink/60">{t("bracketsAppear")}</p></Card>;
  return (
    <div className="space-y-6">
      {heats.map((c) => <HeatsView key={c.slug} board={board} cat={c} lang={lang} />)}
      {smoke.map((c) => <SmokeView key={c.slug} board={board} cat={c} />)}
      {podiums.map((c) => <PodiumView key={c.slug} board={board} cat={c} />)}
      {brackets.map((c) => <BracketView key={c.slug} board={board} cat={c} />)}
    </div>
  );
}
