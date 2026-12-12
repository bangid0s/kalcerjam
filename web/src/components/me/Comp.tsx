"use client";

import { useState } from "react";
import {
  applyTiebreaks, bracketSizeFor, cutTiebreak, firstRound, nextSlot, prelimPairs, propagate, rankPrelims, roundCount, roundLabel, separateCrews,
  fromPanel, rankShowcase, smokeApply, smokeBattle, smokeLeaders, smokeStart, type Pairing, type Smoke,
} from "@/lib/tournament";
import { dancersOf, entryName, errMsg, formatOf, soloPrelims, judgesDecide, matchup, loadBoard, must, needsPanel, panelOf, runOrder, sb, tallyFor, useLive, FORMATS, PHASES, SHOWCASE_LABELS, type Battle, type Board, type Category, type DecideBy, type Entry, type NoteRow, type Payment, type ScoreRow, type ShowcaseRow, type Vote } from "./data";
import { BracketView, SmokeView } from "./boards";
import { Btn, Card, Notice, Pill, useAction } from "./ui";
import { Categories } from "./Categories";
import { PanelEditor, PanelsOverview, judgeName } from "./Panels";

export type JudgeInfo = { id: string; name: string; stage_name: string; email: string | null };
export type CompData = { board: Board; entries: Entry[]; payments: Payment[]; scores: ScoreRow[]; votes: Vote[]; judges: JudgeInfo[]; showcase: ShowcaseRow[]; notes: NoteRow[] };

export async function loadComp(): Promise<CompData> {
  const [board, entries, payments, scores, votes, judges, showcase, notes] = await Promise.all([
    loadBoard(),
    must(sb().from("kj_entries").select("*").order("id")),
    must(sb().from("kj_payments").select("*")),
    must(sb().from("kj_scores").select("*")),
    must(sb().from("kj_votes").select("*")),
    must(sb().from("kj_profiles").select("id, name, stage_name, email").eq("role", "judge").order("stage_name")),
    // Before the showcase migration the table is missing: treat it as empty so the rest still works.
    sb().from("kj_showcase_scores").select("*"),
    // Judges' private notes (event-day migration): missing table = no notes.
    sb().from("kj_judge_notes").select("entry_id,judge_id,note"),
  ]);
  return {
    board, entries: entries as Entry[], payments: payments as Payment[], scores: scores as ScoreRow[], votes: votes as Vote[],
    judges: judges as JudgeInfo[], showcase: (showcase.data ?? []) as ShowcaseRow[], notes: (notes.data ?? []) as NoteRow[],
  };
}

export const COMP_TABLES = ["kj_battles", "kj_smoke", "kj_categories", "kj_votes", "kj_scores", "kj_entries", "kj_category_judges", "kj_showcase_scores"];

/** Strict panels: a category that is scored or voted on can't start until it has at least one judge. */
export async function assertPanel(cat: Category) {
  if (!needsPanel(cat)) return;
  const { count, error } = await sb().from("kj_category_judges").select("judge_id", { count: "exact", head: true }).eq("category", cat.slug);
  if (error) throw new Error(`${error.message} — apply migration 20261119000000_kalcerjam_judge_panels.sql in Supabase first.`);
  if (!count) throw new Error(`${cat.name} has no judge panel yet. Add judges under Judge panel before starting it.`);
}

export const log = (action: string, detail: Record<string, unknown>) => sb().from("kj_log").insert({ action, detail }).then(() => undefined);

/** Entry added by the team by name (walk-in or demo data): no account. Paid unless the team marked it unpaid. */
export const isManual = (e: Entry) => !e.dancer_id && !!e.guest_name;

/** Why an entry can or can't battle yet. */
export function entryState(d: CompData, cat: Category, e: Entry): "invited" | "walk-in" | "confirmed" | "unpaid" | "partner" {
  if (isManual(e) && e.guest_pay_status === "unpaid") return "unpaid";
  if (e.invited) return "invited";
  if (isManual(e)) return "walk-in";
  const paid = new Set(d.payments.filter((p) => p.status === "paid").map((p) => p.dancer_id));
  if (!e.dancer_id || !paid.has(e.dancer_id)) return "unpaid";
  if (cat.team && (!e.partner_id || e.partner_status !== "accepted")) return "partner";
  if (cat.team && !paid.has(e.partner_id!)) return "unpaid";
  return "confirmed";
}

/** Paid, invited or walk-in entries that can actually battle. 2vs2 needs an accepted, paid partner too. */
export function confirmed(d: CompData, cat: Category): Entry[] {
  return d.entries.filter((e) => e.category === cat.slug && e.status === "active" && entryState(d, cat, e) !== "unpaid" && entryState(d, cat, e) !== "partner");
}

/** Put one battle on stage (anything else live goes back to the queue). */
export async function putOnStage(b: Battle | null) {
  await must(sb().from("kj_battles").update({ status: "pending" }).eq("status", "live").neq("id", b?.id ?? -1));
  if (b) await must(sb().from("kj_battles").update({ status: "live" }).eq("id", b.id));
}

/** The people in an entry: account ids, an accepted partner, or a walk-in's name. */
function peopleOf(d: CompData, id: number | null): string[] {
  const e = id ? d.entries.find((x) => x.id === id) : undefined;
  if (!e) return [];
  return [e.dancer_id, e.partner_status === "accepted" ? e.partner_id : null, e.guest_name ? `guest:${e.guest_name.trim().toLowerCase()}` : null].filter((x): x is string => !!x);
}

/** Someone in this battle just danced (or is on stage right now) in another category: a warning to show before calling it. */
export function clashWarning(d: CompData, b: Battle): string | null {
  const mine = new Set(dancersOf(b).flatMap((id) => peopleOf(d, id)));
  if (!mine.size) return null;
  const others = d.board.battles.filter((x) => x.category !== b.category && x.id !== b.id);
  const live = others.find((x) => x.status === "live");
  const last = others.filter((x) => x.status === "done" && x.decided_at).sort((x, y) => (y.decided_at ?? "").localeCompare(x.decided_at ?? ""))[0];
  for (const [other, when] of [[live, "is on stage right now"], [last, "just battled"]] as const) {
    if (!other) continue;
    const hit = dancersOf(other).find((id) => peopleOf(d, id).some((p) => mine.has(p)));
    if (hit) return `${entryName(d.board, hit)} ${when} in ${d.board.cats.find((c) => c.slug === other.category)?.name ?? other.category}. Give them a breather?`;
  }
  return null;
}

/** Ask before putting a dancer straight back on stage. */
export const okToStage = (d: CompData, b: Battle) => {
  const w = clashWarning(d, b);
  return !w || confirm(`${w}\n\nPut this battle on stage anyway?`);
};

/** Names of panel judges who haven't scored everyone in this heat / crew slot yet. */
export function missingJudges(d: CompData, b: Battle): string[] {
  const seats = panelOf(d.board, b.category);
  const rows: { entry_id: number; judge_id: string }[] = b.kind === "showcase" ? d.showcase : d.scores;
  const ids = dancersOf(b);
  return d.judges.filter((j) => seats.includes(j.id) && !ids.every((id) => rows.some((r) => r.entry_id === id && r.judge_id === j.id))).map(judgeName);
}

/** Who still has to score: "waiting for Ana, Budi". */
function Missing({ d, b }: { d: CompData; b: Battle }) {
  const who = missingJudges(d, b);
  return who.length ? <span className="block text-xs text-stamp">Waiting for {who.join(", ")}</span> : null;
}

export function Comp({ isAdmin = false, initial = null }: { isAdmin?: boolean; initial?: string | null }) {
  const { data, error, reload } = useLive(loadComp, COMP_TABLES, 8000);
  const [slug, setSlug] = useState<string | null>(initial);
  if (error) return <Notice kind="err">{error}</Notice>;
  if (!data) return <p>Loading…</p>;
  const cat = data.board.cats.find((c) => c.slug === slug);
  const live = data.board.battles.find((b) => b.status === "live");
  if (!cat) {
    return (
      <div className="space-y-5">
        <Categories d={data} isAdmin={isAdmin} reload={reload} open={(s) => { setSlug(s); window.scrollTo(0, 0); }} />
        <PanelsOverview d={data} isAdmin={isAdmin} reload={reload} />
        {isAdmin && <DemoData d={data} reload={reload} />}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => setSlug(null)} className="rounded-full bg-white px-4 py-2 text-sm font-bold hover:bg-ink/10">‹ All categories</button>
        <select value={cat.slug} onChange={(e) => setSlug(e.target.value)} className="rounded-full border-2 border-ink bg-white px-3 py-1.5 text-sm font-bold" aria-label="Switch category">
          {data.board.cats.map((c) => <option key={c.slug} value={c.slug}>{c.name} · {PHASES[c.phase]}{live?.category === c.slug ? " · LIVE" : ""}</option>)}
        </select>
      </div>
      {live && (
        <Notice kind="info">
          On stage: <b>{data.board.cats.find((c) => c.slug === live.category)?.name}</b> — {matchup(data.board, live)}{" "}
          <button className="underline" onClick={() => putOnStage(null).then(reload)}>Take off stage</button>
        </Notice>
      )}
      <CategoryPanel key={cat.slug} d={data} cat={cat} isAdmin={isAdmin} reload={reload} />
      <Roster d={data} cat={cat} />
    </div>
  );
}

function CategoryPanel({ d, cat, isAdmin, reload }: { d: CompData; cat: Category; isAdmin: boolean; reload: () => Promise<void> }) {
  const { busy, run, note } = useAction();
  const conf = confirmed(d, cat);
  const all = d.entries.filter((e) => e.category === cat.slug && e.status === "active");
  const battles = d.board.battles.filter((b) => b.category === cat.slug);
  const go = (fn: () => Promise<unknown>, ok?: string) => run(async () => { await fn(); await reload(); }, ok);
  const setCat = (patch: Partial<Category>) => go(async () => {
    await must(sb().from("kj_categories").update(patch).eq("slug", cat.slug));
    await log("category.update", { category: cat.slug, ...patch });
  });

  const reset = () => {
    if (!confirm(`Reset ${cat.name}? This deletes its running order, heats, scores, votes, bracket and 7 to Smoke board, and puts it back to registration. Entries and payments stay.`)) return;
    go(async () => {
      const ids = all.map((e) => e.id);
      await must(sb().from("kj_battles").delete().eq("category", cat.slug));
      await must(sb().from("kj_smoke").delete().eq("category", cat.slug));
      if (ids.length) {
        await must(sb().from("kj_scores").delete().in("entry_id", ids));
        if (formatOf(cat) === "showcase") await must(sb().from("kj_showcase_scores").delete().in("entry_id", ids));
        await must(sb().from("kj_entries").update({ seed: null }).in("id", ids));
      }
      await must(sb().from("kj_categories").update({ phase: "setup", results_published: false, ...(formatOf(cat) === "showcase" ? { podium: [] } : {}) }).eq("slug", cat.slug));
      await log("category.reset", { category: cat.slug });
    }, "Category reset.");
  };

  const startPrelims = () => go(() => drawPrelims(d, cat), "Prelim heats drawn.");

  return (
    <div className="space-y-5">
      <Card title={cat.name} aside={<span className="flex gap-1"><Pill>{FORMATS[formatOf(cat)].name}</Pill><Pill tone="ink">{PHASES[cat.phase]}</Pill></span>}>
        {note && <div className="mb-3">{note}</div>}
        <p className="mb-3 text-sm text-ink/60">{FORMATS[formatOf(cat)].about}</p>
        <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Toggle label="Registration open" on={cat.registration_open} onClick={() => setCat({ registration_open: !cat.registration_open })} disabled={busy} />
          <Toggle label="Dancers can see their scores" on={cat.results_published} onClick={() => setCat({ results_published: !cat.results_published })} disabled={busy} />
          {(formatOf(cat) === "bracket" || formatOf(cat) === "prelims_bracket") && (
            <Toggle label="Keep crewmates apart in round 1" on={!!cat.separate_crews} disabled={busy || cat.phase === "bracket" || cat.phase === "finished"}
              onClick={() => setCat({ separate_crews: !cat.separate_crews })}
              hint="When the bracket is drawn, dancers from the same crew won't meet in the first round if a swap can avoid it." />
          )}
          {(formatOf(cat) === "bracket" || formatOf(cat) === "prelims_bracket") && (
            <DecideBySetting cat={cat} disabled={busy} onChange={(v) => setCat({ decide_by: v })} />
          )}
          {formatOf(cat) === "showcase" ? null : cat.smoke ? (
            <NumberSetting label="Points to win" value={cat.smoke_target} min={1} max={20} disabled={busy || cat.phase === "smoke"} onSave={(v) => setCat({ smoke_target: v })} />
          ) : (
            <label className="flex items-center gap-2"><span className="font-semibold">Max bracket</span>
              <select disabled={busy || cat.phase === "bracket" || cat.phase === "finished"} value={cat.bracket_size} onChange={(e) => setCat({ bracket_size: Number(e.target.value) })} className="rounded border-2 border-ink px-2 py-1">
                {[4, 8, 16, 32].map((n) => <option key={n} value={n}>Top {n}</option>)}
              </select>
            </label>
          )}
        </div>
        <p className="mt-4 text-sm text-ink/70">
          <b>{conf.length}</b> confirmed of <b>{all.length}</b> entries{cat.team ? " (teams)" : ""}.{" "}
          {all.length > conf.length && <>Unpaid or incomplete entries don&apos;t get drawn — check the Payments tab.</>}
          {conf.some((e) => e.invited) && <> Includes {conf.filter((e) => e.invited).length} invited.</>}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {cat.phase === "setup" && formatOf(cat) === "smoke" && (
            <SmokeLineup d={d} cat={cat} pool={smokePool(d, cat)} reload={reload} label={`Set line-up → start 7 to Smoke (${conf.length})`} />
          )}
          {cat.phase === "setup" && formatOf(cat) === "showcase" && (
            <SmokeLineup d={d} cat={cat} pool={shuffle(conf.map((e) => e.id))} reload={reload} label={`Set running order → start showcase (${conf.length})`}
              title="Showcase running order" lead="Crews perform in this order (No. 1 first). Reorder, then start." startLabel="Start showcase"
              onStart={(order) => startShowcase(cat, order)} min={1} />
          )}
          {cat.phase === "setup" && formatOf(cat) === "prelims_bracket" && (
            <>
              <Btn disabled={busy} onClick={startPrelims} title="Pairs confirmed dancers into random heats of two. With an odd number the last heat has three dancers (3-way). Needs a judge panel.">Draw prelim heats</Btn>
              <SmokeLineup d={d} cat={cat} pool={shuffle(conf.filter((e) => !e.invited).map((e) => e.id))} reload={reload} label="Solo prelims (showcase style)…"
                title="Solo prelims · running order" lead="Each dancer performs alone, one at a time, in this order. Judges see a list of names: tap a dancer, score Mind / Body / Soul, save, tap the next. Invited dancers skip prelims, like in heats. Reorder, then start."
                startLabel="Start solo prelims" onStart={(order) => drawPrelims(d, cat, order)} min={2} />
              <Btn kind="ghost" disabled={busy} onClick={() => confirm(`Skip prelims and draw a random bracket for ${cat.name}?`) && go(() => buildBracket(cat, shuffle(conf.map((e) => e.id)), d), "Bracket built with a random draw.")} title="No prelim scoring: everyone confirmed goes into a random bracket (capped at the max bracket size).">Skip prelims → random bracket</Btn>
            </>
          )}
          {cat.phase === "setup" && formatOf(cat) === "bracket" && (
            <Btn disabled={busy || conf.length < 2} onClick={() => go(() => buildBracket(cat, shuffle(conf.map((e) => e.id)), d), "Bracket built with a random draw.")}>Draw bracket ({conf.length} dancers)</Btn>
          )}
          <Btn kind="danger" disabled={busy || cat.phase === "setup" && !battles.length} onClick={reset} title="Deletes heats, scores, votes and the bracket for this category. Entries and payments stay.">Reset category</Btn>
        </div>
      </Card>

      <Card title="Judge panel" aside={needsPanel(cat) ? <span className="text-sm text-ink/60">{panelOf(d.board, cat.slug).length} judge{panelOf(d.board, cat.slug).length === 1 ? "" : "s"}</span> : undefined}>
        <PanelEditor d={d} cat={cat} isAdmin={isAdmin} reload={reload} />
      </Card>

      {cat.phase === "prelims" && <Prelims d={d} cat={cat} reload={reload} />}
      {formatOf(cat) === "prelims_bracket" && (cat.phase === "bracket" || cat.phase === "finished") && <PrelimRecap d={d} cat={cat} />}
      {(cat.phase === "bracket" || (cat.phase === "finished" && !cat.smoke && formatOf(cat) !== "showcase")) && <BracketRun d={d} cat={cat} reload={reload} />}
      {(cat.phase === "showcase" || (cat.phase === "finished" && formatOf(cat) === "showcase")) && <ShowcaseRun d={d} cat={cat} reload={reload} />}
      {(cat.phase === "smoke" || (cat.phase === "finished" && cat.smoke)) && <SmokeRun d={d} cat={cat} reload={reload} />}
    </div>
  );
}

/** Who confirms a knockout result: the team (judges only vote) or the judges' majority by itself. */
function DecideBySetting({ cat, disabled, onChange }: { cat: Category; disabled?: boolean; onChange: (v: DecideBy) => void }) {
  const cur: DecideBy = cat.decide_by ?? "team";
  const opts: [DecideBy, string, string][] = [
    ["team", "Team confirms", "Judges vote; the team taps to confirm the winner and calls the next battle. Safest when the stage needs a human (MC timing, walkovers)."],
    ["judges", "Judges decide", "The winner is confirmed the moment the panel has a majority. A split starts an extra round by itself, and the next battle goes on stage by itself. The team can still undo or override."],
  ];
  return (
    <div className="sm:col-span-2">
      <span className="font-semibold">Knockout results</span>
      <div className="mt-1 inline-flex rounded-full border-2 border-ink p-0.5" role="radiogroup" aria-label="Who confirms knockout results">
        {opts.map(([v, label, hint]) => (
          <button key={v} role="radio" aria-checked={cur === v} title={hint} disabled={disabled}
            onClick={() => cur !== v && confirm(`${label}\n\n${hint}\n\nSwitch ${cat.name} to this?`) && onChange(v)}
            className={`rounded-full px-3 py-1 text-sm font-bold disabled:opacity-40 ${cur === v ? "bg-ink text-paper" : "hover:bg-ink/10"}`}>{label}</button>
        ))}
      </div>
      <p className="mt-1 text-xs text-ink/55">{opts.find(([v]) => v === cur)![2]}</p>
    </div>
  );
}

function Toggle({ label, on, onClick, disabled, hint }: { label: string; on: boolean; onClick: () => void; disabled?: boolean; hint?: string }) {
  return (
    <button onClick={onClick} disabled={disabled} title={hint} className="flex items-center gap-2 text-left disabled:opacity-40" role="switch" aria-checked={on}>
      <span className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? "bg-ink" : "bg-ink/20"}`}><span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${on ? "left-[1.4rem]" : "left-0.5"}`} /></span>
      <span className="font-semibold">{label}</span>
    </button>
  );
}

function NumberSetting({ label, value, min, max, onSave, disabled }: { label: string; value: number; min: number; max: number; onSave: (v: number) => void; disabled?: boolean }) {
  const [v, setV] = useState(value);
  return (
    <label className="flex items-center gap-2"><span className="font-semibold">{label}</span>
      <input type="number" min={min} max={max} value={v} disabled={disabled} onChange={(e) => setV(Number(e.target.value))} onBlur={() => v !== value && v >= min && v <= max && onSave(v)} className="w-16 rounded border-2 border-ink px-2 py-1" />
    </label>
  );
}

export const shuffle = <X,>(xs: X[]) => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
};

// ---------------- Prelims ----------------

function Prelims({ d, cat, reload }: { d: CompData; cat: Category; reload: () => Promise<void> }) {
  const { busy, run, note } = useAction();
  const { heats: all, ranked, cut, panel, missing, tiebreak, openTiebreak, tiebreaks } = prelimStanding(d, cat);
  const heats = [...all].sort((x, y) => x.slot - y.slot);
  const seats = panelOf(d.board, cat.slug);
  const scores = fromPanel(d.scores, seats);
  const go = (fn: () => Promise<unknown>, ok?: string) => run(async () => { await fn(); await reload(); }, ok);
  const stage = (b: Battle) => okToStage(d, b) && go(() => putOnStage(b));
  const notesFor = (id: number) => d.notes.filter((n) => n.entry_id === id && n.note.trim());
  const solo = soloPrelims(d.board, cat.slug);

  const build = () => {
    if (missing && !confirm(`${missing} dancer(s) don't have scores from every judge yet. Build anyway?`)) return;
    if (tiebreak && !confirm(`${entryName(d.board, tiebreak[0])} and ${entryName(d.board, tiebreak[1])} are level on the cut line. Build anyway? ${entryName(d.board, tiebreak[0])} goes through on entry order — a tie-break battle is fairer.`)) return;
    go(() => lockPrelims(d, cat), "Bracket built.");
  };

  return (
    <>
      <Card title={solo ? "Solo prelims · running order" : "Prelim heats"} aside={<span className="text-sm text-ink/60">Panel: {seats.length ? d.judges.filter((j) => seats.includes(j.id)).map(judgeName).join(", ") : "none"}</span>}>
        {note && <div className="mb-3">{note}</div>}
        {solo && <p className="mb-2 text-sm text-ink/60">Showcase style: each dancer performs alone. Judges tap the dancer&apos;s name and score them, in any order. Put dancers on stage one by one so the screen and judges follow.</p>}
        <ul className="divide-y divide-ink/10">
          {heats.map((h) => {
            const hid = dancersOf(h);
            const got = Math.min(...hid.map((id) => scores.filter((s) => s.entry_id === id).length));
            return (
              <li key={h.id} className={`flex flex-wrap items-center justify-between gap-2 py-2 ${h.status === "live" ? "-mx-2 rounded bg-stamp/10 px-2" : ""}`}>
                <span><span className="text-sm text-ink/55">{solo ? `No. ${h.slot}` : `Heat ${h.slot}`}</span> <b>{hid.map((id) => entryName(d.board, id)).join(" vs ")}</b>{hid.length === 1 && !solo && <span className="text-ink/55"> (solo)</span>}{hid.length === 3 && <span className="ml-1 rounded bg-kj px-1 text-xs font-bold">3-way</span>}{got < panel && <Missing d={d} b={h} />}</span>
                <span className="flex flex-wrap items-center gap-2">
                  <Pill tone={got >= panel ? "ok" : "warn"}>{got}/{panel} scored</Pill>
                  {h.status === "live" ? <Pill tone="live">LIVE</Pill> : h.status === "done" ? <Pill>Done</Pill> : null}
                  {h.status !== "live" && <Btn kind="ghost" disabled={busy} onClick={() => stage(h)}>On stage</Btn>}
                  {h.status !== "done" && <Btn disabled={busy} onClick={() => go(() => must(sb().from("kj_battles").update({ status: "done" }).eq("id", h.id)))}>Done</Btn>}
                  {h.status === "done" && <button className="text-sm underline" disabled={busy} onClick={() => go(() => must(sb().from("kj_battles").update({ status: "pending" }).eq("id", h.id)))}>Reopen</button>}
                </span>
              </li>
            );
          })}
        </ul>
      </Card>

      <Card title="Prelim ranking" aside={<span className="text-sm text-ink/60">Crew only. Never shown publicly.</span>}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-ink/55"><tr><th className="py-1 pr-2">#</th><th className="pr-2">Dancer</th><th className="pr-2">Mind</th><th className="pr-2">Body</th><th className="pr-2">Soul</th><th className="pr-2">Total</th><th className="pr-2">Judges</th><th>Notes</th></tr></thead>
            <tbody>
              {ranked.map((r, i) => (
                <tr key={r.entry} className={`border-t border-ink/10 ${i < cut ? "bg-kj/30" : ""} ${i === cut - 1 ? "border-b-4 border-b-ink" : ""}`}>
                  <td className="py-1.5 pr-2 font-bold">{r.rank}{r.tied && <span className="text-stamp" title="Tied">*</span>}</td>
                  <td className="pr-2 font-semibold">{entryName(d.board, r.entry)}</td>
                  <td className="pr-2">{r.mind}</td><td className="pr-2">{r.body}</td><td className="pr-2">{r.soul}</td>
                  <td className="pr-2 font-bold">{r.total}</td>
                  <td className={`pr-2 ${r.judges < panel ? "text-stamp" : ""}`}>{r.judges}/{panel}</td>
                  <td className="max-w-56 text-xs text-ink/70">{notesFor(r.entry).map((n) => <span key={n.judge_id} className="block"><b>{judgeName(d.judges.find((j) => j.id === n.judge_id) ?? { id: n.judge_id, name: "", stage_name: "Judge", email: null })}:</b> {n.note}</span>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-sm text-ink/60">Ties break on Soul, then Mind, then Body, then any tie-break battle. <span className="text-stamp">*</span> = still level. Highlighted rows go through ({cut}). Notes are the judges&apos; private notes.</p>
        {tiebreak && !openTiebreak && (
          <div className="mt-4 rounded-xl bg-gold/40 p-3 text-sm">
            <b>{entryName(d.board, tiebreak[0])}</b> and <b>{entryName(d.board, tiebreak[1])}</b> are level on the cut line. Only one goes through.
            <div className="mt-2"><Btn disabled={busy} onClick={() => go(() => startTiebreak(cat, tiebreak), "Tie-break battle added to the running order. Put it on stage; the panel votes like a bracket battle.")}
              title="Adds a one-off battle between the two. The judges vote; the winner takes the last spot.">Add tie-break battle</Btn></div>
          </div>
        )}
        {[...tiebreaks].length > 0 && (
          <ul className="mt-4 divide-y divide-ink/10 rounded-xl bg-paper px-3">
            <li className="pt-2 label text-ink/55">Tie-break</li>
            {tiebreaks.map((b) => (
              <BattleRow key={b.id} d={d} b={b} busy={busy} onStage={() => stage(b)}
                decide={(w) => go(() => decideTiebreak(cat, b, w))}
                extra={() => go(() => extraRound(b))} noWalkover />
            ))}
          </ul>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <Btn disabled={busy || ranked.length < 2 || !!openTiebreak} onClick={build}
            title="Seeds the qualifiers and builds the bracket. Judges can no longer change prelim scores.">Lock scores → build {roundLabel(bracketSizeFor(ranked.length, cat.bracket_size), 1)} bracket</Btn>
          {openTiebreak && <span className="self-center text-sm text-ink/60">Decide the tie-break first.</span>}
        </div>
      </Card>
    </>
  );
}

/** After the bracket is built: the locked prelim scores stay visible to the crew for the recap. */
function PrelimRecap({ d, cat }: { d: CompData; cat: Category }) {
  const { ranked, cut, panel, heats } = prelimStanding(d, cat);
  const seats = panelOf(d.board, cat.slug);
  const judges = d.judges.filter((j) => seats.includes(j.id));
  const per = (entry: number, judge: string) => d.scores.find((s) => s.entry_id === entry && s.judge_id === judge);
  const heatOf = (entry: number) => heats.find((h) => dancersOf(h).includes(entry))?.slot;
  const slotWord = soloPrelims(d.board, cat.slug) ? "No." : "Heat";
  const notesFor = (id: number) => d.notes.filter((n) => n.entry_id === id && n.note.trim());
  const seed = (id: number) => d.entries.find((e) => e.id === id)?.seed ?? null;
  if (!ranked.length) return null;

  const csv = () => {
    const head = ["Rank", "Dancer", slotWord, "Seed", ...judges.flatMap((j) => [`${judgeName(j)} Mind`, `${judgeName(j)} Body`, `${judgeName(j)} Soul`]), "Mind", "Body", "Soul", "Total", "Judges"];
    const rows = ranked.map((r) => [r.rank, entryName(d.board, r.entry), heatOf(r.entry) ?? "", seed(r.entry) ?? "",
      ...judges.flatMap((j): (string | number)[] => { const s = per(r.entry, j.id); return s ? [s.mind, s.body, s.soul] : ["", "", ""]; }),
      r.mind, r.body, r.soul, r.total, `${r.judges}/${panel}`]);
    const text = [head, ...rows].map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + text], { type: "text/csv" }));
    a.download = `kalcerjam-prelims-${cat.slug}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <Card title="Prelim scores (recap)" aside={<span className="text-sm text-ink/60">Locked · crew only, never public</span>}>
      <details>
        <summary className="cursor-pointer text-sm font-bold">Show the full prelim ranking ({ranked.length} dancers, top {Math.min(cut, ranked.length)} went through)</summary>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-ink/55">
              <tr>
                <th className="py-1 pr-2">#</th><th className="pr-2">Dancer</th><th className="pr-2">{slotWord}</th><th className="pr-2">Seed</th>
                {judges.map((j) => <th key={j.id} className="pr-2" title="Mind / Body / Soul">{judgeName(j)}</th>)}
                <th className="pr-2">Mind</th><th className="pr-2">Body</th><th className="pr-2">Soul</th><th className="pr-2">Total</th><th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((r, i) => (
                <tr key={r.entry} className={`border-t border-ink/10 ${i < cut ? "bg-kj/30" : ""} ${i === cut - 1 ? "border-b-4 border-b-ink" : ""}`}>
                  <td className="py-1.5 pr-2 font-bold">{r.rank}</td>
                  <td className="pr-2 font-semibold">{entryName(d.board, r.entry)}</td>
                  <td className="pr-2">{heatOf(r.entry) ?? "—"}</td>
                  <td className="pr-2">{seed(r.entry) ? `#${seed(r.entry)}` : "—"}</td>
                  {judges.map((j) => { const s = per(r.entry, j.id); return <td key={j.id} className="whitespace-nowrap pr-2 text-ink/70">{s ? `${s.mind} / ${s.body} / ${s.soul}` : "—"}</td>; })}
                  <td className="pr-2">{r.mind}</td><td className="pr-2">{r.body}</td><td className="pr-2">{r.soul}</td>
                  <td className="pr-2 font-bold">{r.total}</td>
                  <td className="max-w-56 text-xs text-ink/70">{notesFor(r.entry).map((n) => <span key={n.judge_id} className="block"><b>{judgeName(d.judges.find((j) => j.id === n.judge_id) ?? { id: n.judge_id, name: "", stage_name: "Judge", email: null })}:</b> {n.note}</span>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-sm text-ink/60">Per judge: Mind / Body / Soul. Highlighted rows went into the bracket. Scores from judges no longer on the panel aren&apos;t counted.</p>
        <div className="mt-3"><Btn kind="ghost" onClick={csv}>Download CSV</Btn></div>
      </details>
    </Card>
  );
}

// ---------------- Bracket ----------------

const toPairing = (b: Battle): Pairing => ({ round: b.round, slot: b.slot, a: b.a_entry, b: b.b_entry, winner: b.winner_entry });

export async function buildBracket(cat: Category, seeded: number[], d?: CompData) {
  if (seeded.length < 2) throw new Error("Need at least 2 dancers for a bracket.");
  await assertPanel(cat);
  const size = bracketSizeFor(seeded.length, cat.bracket_size);
  let top = seeded.slice(0, size);
  if (cat.separate_crews && d) {
    const { order, swaps } = separateCrews(top, size, (id) => d.board.entries.get(id)?.crew ?? "");
    top = order;
    if (swaps.length) await log("bracket.separate_crews", { category: cat.slug, swaps });
  }
  for (const [i, id] of top.entries()) await must(sb().from("kj_entries").update({ seed: i + 1 }).eq("id", id));
  const pairs = propagate(size, firstRound(top, size));
  await must(sb().from("kj_battles").delete().eq("category", cat.slug).eq("kind", "bracket"));
  await must(sb().from("kj_battles").insert(pairs.map((p) => ({
    category: cat.slug, kind: "bracket", round: p.round, slot: p.slot, a_entry: p.a, b_entry: p.b, winner_entry: p.winner,
    status: p.winner ? "done" : "pending", walkover: !!p.winner, decided_at: p.winner ? new Date().toISOString() : null,
  }))));
  await must(sb().from("kj_categories").update({ phase: "bracket", bracket_size: size }).eq("slug", cat.slug));
  await log("bracket.build", { category: cat.slug, size, seeds: top });
}

/** Save a result (or undo one) and push winners forward through the bracket. */
export async function decideBracket(d: CompData, cat: Category, battle: Battle, winner: number | null, walkover = false) {
  const size = cat.bracket_size;
  const mine = d.board.battles.filter((b) => b.category === cat.slug && b.kind === "bracket");
  const n = nextSlot(size, battle.round, battle.slot);
  const next = n && mine.find((b) => b.round === n.round && b.slot === n.slot);
  if (next?.winner_entry && battle.winner_entry !== winner) throw new Error("The next round is already decided. Undo that one first.");

  await must(sb().from("kj_battles").update({
    winner_entry: winner, walkover, status: winner ? "done" : "pending", decided_at: winner ? new Date().toISOString() : null,
  }).eq("id", battle.id));

  const updated = mine.map((b) => (b.id === battle.id ? { ...toPairing(b), winner } : toPairing(b)));
  if (!winner && n && next) {
    const u = updated.find((p) => p.round === n.round && p.slot === n.slot)!;
    u[n.side] = null;
  }
  const after = winner ? propagate(size, updated) : updated;
  for (const p of after) {
    const ex = mine.find((b) => b.round === p.round && b.slot === p.slot);
    if (!ex) await must(sb().from("kj_battles").insert({ category: cat.slug, kind: "bracket", round: p.round, slot: p.slot, a_entry: p.a, b_entry: p.b }));
    else if (ex.id !== battle.id && (ex.a_entry !== p.a || ex.b_entry !== p.b)) await must(sb().from("kj_battles").update({ a_entry: p.a, b_entry: p.b }).eq("id", ex.id));
  }
  const isFinal = battle.round === roundCount(size);
  if (isFinal) await must(sb().from("kj_categories").update({ phase: winner ? "finished" : "bracket" }).eq("slug", cat.slug));
  await log(winner ? "battle.decide" : "battle.undo", { category: cat.slug, battle: battle.id, winner, walkover });
}

function BracketRun({ d, cat, reload }: { d: CompData; cat: Category; reload: () => Promise<void> }) {
  const { busy, run, note } = useAction();
  const go = (fn: () => Promise<unknown>) => run(async () => { await fn(); await reload(); });
  const rounds = Array.from({ length: roundCount(cat.bracket_size) }, (_, i) => i + 1);
  const mine = d.board.battles.filter((b) => b.category === cat.slug && b.kind === "bracket");
  return (
    <>
      <BracketView board={d.board} cat={cat} />
      <Card title="Run the bracket">
        {note && <div className="mb-3">{note}</div>}
        {rounds.map((r) => (
          <div key={r} className="mb-5">
            <p className="label mb-1 text-ink/55">{roundLabel(cat.bracket_size, r)}</p>
            <ul className="divide-y divide-ink/10">
              {mine.filter((b) => b.round === r).sort((x, y) => x.slot - y.slot).map((b) => (
                <BattleRow key={b.id} d={d} b={b} busy={busy}
                  onStage={() => okToStage(d, b) && go(() => putOnStage(b))}
                  decide={(w, wo) => go(() => decideBracket(d, cat, b, w, wo))}
                  extra={() => go(() => must(sb().from("kj_battles").update({ vote_round: b.vote_round + 1 }).eq("id", b.id)))} />
              ))}
            </ul>
          </div>
        ))}
      </Card>
    </>
  );
}

function BattleRow({ d, b, busy, onStage, decide, extra, noWalkover = false }: { d: CompData; b: Battle; busy: boolean; onStage: () => void; decide: (w: number | null, walkover?: boolean) => void; extra: () => void; noWalkover?: boolean }) {
  const seats = panelOf(d.board, b.category);
  const t = tallyFor(d.votes, b, seats);
  const ready = !!b.a_entry && !!b.b_entry;
  const name = (id: number | null) => entryName(d.board, id);
  return (
    <li className={`py-2.5 ${b.status === "live" ? "-mx-2 rounded bg-stamp/10 px-2" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p>
          <span className={b.winner_entry === b.a_entry && b.a_entry ? "bg-kj px-1 font-bold" : "font-semibold"}>{name(b.a_entry)}</span>
          <span className="mx-1 text-ink/50">vs</span>
          <span className={b.winner_entry === b.b_entry && b.b_entry ? "bg-kj px-1 font-bold" : "font-semibold"}>{name(b.b_entry)}</span>
          {b.walkover && <span className="ml-2 text-xs text-ink/55">walkover</span>}
        </p>
        <span className="flex flex-wrap items-center gap-1.5">
          {b.status === "live" && <Pill tone="live">LIVE</Pill>}
          {ready && !b.winner_entry && (
            <Pill tone={t.result === "split" ? "warn" : t.result === "waiting" ? "muted" : "ok"}>
              Votes{b.vote_round > 1 ? ` (extra ${b.vote_round - 1})` : ""}: {t.a}–{t.b}{t.tie ? ` · ${t.tie} tie` : ""} · {t.cast}/{seats.length}
            </Pill>
          )}
          {ready && !b.winner_entry && b.status !== "live" && <Btn kind="ghost" disabled={busy} onClick={onStage}>On stage</Btn>}
        </span>
      </div>
      {ready && !b.winner_entry && judgesDecide(d.board.cats.find((c) => c.slug === b.category)) && (
        <p className="mt-1 text-xs text-ink/55">Judges decide: confirmed by itself on a majority. The buttons below override.</p>
      )}
      {ready && !b.winner_entry && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          <Btn kind={t.result === "a" ? "kj" : "ink"} disabled={busy} onClick={() => decide(b.a_entry)}>{name(b.a_entry)} wins</Btn>
          <Btn kind={t.result === "b" ? "kj" : "ink"} disabled={busy} onClick={() => decide(b.b_entry)}>{name(b.b_entry)} wins</Btn>
          <Btn kind={t.result === "split" ? "kj" : "ghost"} disabled={busy} onClick={extra} title="Judges vote again on a fresh round. Earlier votes stay in the log.">Extra round</Btn>
          {!noWalkover && <select disabled={busy} value="" onChange={(e) => e.target.value && decide(Number(e.target.value), true)} className="rounded-full border-2 border-ink px-2 text-sm font-bold">
            <option value="">Walkover…</option>
            <option value={b.a_entry!}>{name(b.a_entry)} goes through</option>
            <option value={b.b_entry!}>{name(b.b_entry)} goes through</option>
          </select>}
        </div>
      )}
      {b.winner_entry && ready && <button disabled={busy} onClick={() => decide(null)} className="mt-1 text-xs text-ink/50 underline hover:text-stamp">Undo result</button>}
    </li>
  );
}

// ---------------- 7 to Smoke ----------------

function SmokeLineup({ d, cat, pool, reload, label, title = "7 to Smoke line-up", lead = "First in line holds the floor; the second challenges. Reorder, then start.", startLabel = "Start 7 to Smoke", onStart, min = 2 }: {
  d: CompData; cat: Category; pool: number[]; reload: () => Promise<void>; label: string;
  title?: string; lead?: string; startLabel?: string; onStart?: (order: number[]) => Promise<void>; min?: number;
}) {
  const [open, setOpen] = useState(false);
  const [order, setOrder] = useState<number[]>(pool);
  const { busy, run, note } = useAction();
  const move = (i: number, dir: -1 | 1) => { const a = [...order]; [a[i], a[i + dir]] = [a[i + dir], a[i]]; setOrder(a); };
  const start = () => run(async () => {
    await (onStart ? onStart(order) : startSmoke(cat, order));
    await reload();
  });
  if (!open) return <Btn kind="ink" onClick={() => { setOrder(pool); setOpen(true); }}>{label}</Btn>;
  return (
    <div className="w-full rounded-xl bg-paper p-4">
      <p className="font-bold">{title}</p>
      <p className="text-sm text-ink/60">{lead}</p>
      <ol className="mt-2 space-y-1">
        {order.map((id, i) => (
          <li key={id} className="flex items-center gap-2 rounded bg-white px-2 py-1">
            <span className="w-6 font-bold">{i + 1}</span>
            <span className="flex-1">{entryName(d.board, id)}{d.board.entries.get(id)?.invited ? <span className="ml-2 text-xs text-ink/55">invited</span> : null}</span>
            <button disabled={i === 0} onClick={() => move(i, -1)} className="px-1 disabled:opacity-20" aria-label="Move up">↑</button>
            <button disabled={i === order.length - 1} onClick={() => move(i, 1)} className="px-1 disabled:opacity-20" aria-label="Move down">↓</button>
            <button onClick={() => setOrder(order.filter((x) => x !== id))} className="px-1 text-ink/40 hover:text-stamp" aria-label="Remove">✕</button>
          </li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap gap-2">
        <Btn kind="ghost" onClick={() => setOrder(shuffle(order))}>Shuffle</Btn>
        <Btn disabled={busy || order.length < min} onClick={start}>{startLabel} ({order.length})</Btn>
        <Btn kind="ghost" onClick={() => setOpen(false)}>Cancel</Btn>
      </div>
      {note && <div className="mt-2">{note}</div>}
    </div>
  );
}

function SmokeRun({ d, cat, reload }: { d: CompData; cat: Category; reload: () => Promise<void> }) {
  const { busy, run, note } = useAction();
  const row = d.board.smoke.get(cat.slug);
  const exchanges = d.board.battles.filter((b) => b.category === cat.slug && b.kind === "smoke").sort((x, y) => x.slot - y.slot);
  const cur = exchanges.find((b) => b.status !== "done");
  if (!row) return <Notice kind="info">No 7 to Smoke board yet.</Notice>;
  const state: Smoke = { onFloor: row.on_floor, queue: row.queue, points: row.points, champion: row.champion };
  const name = (id: number | null) => entryName(d.board, id);

  const crown = (champ: number) => smokeCrown(cat, champ);
  const win = (winner: number) => run(async () => {
    if (!cur) return;
    await smokeWin(d, cat, cur, winner);
    await reload();
  });
  const undo = () => run(async () => {
    const last = [...exchanges].reverse().find((b) => b.status === "done");
    if (!last?.winner_entry) throw new Error("Nothing to undo.");
    // Replay every exchange except the last one from the starting line.
    let s = smokeStart(row.lineup);
    for (const b of exchanges) if (b.id !== last.id && b.status === "done" && b.winner_entry) s = smokeApply(s, b.winner_entry, Number.MAX_SAFE_INTEGER);
    if (cur) await must(sb().from("kj_battles").delete().eq("id", cur.id));
    await must(sb().from("kj_battles").update({ winner_entry: null, status: cur?.status === "live" ? "live" : "pending", decided_at: null }).eq("id", last.id));
    await must(sb().from("kj_smoke").update({ on_floor: s.onFloor, queue: s.queue, points: s.points, champion: null }).eq("category", cat.slug));
    await must(sb().from("kj_categories").update({ phase: "smoke" }).eq("slug", cat.slug));
    await log("smoke.undo", { category: cat.slug, battle: last.id });
    await reload();
  });
  const timeUp = () => run(async () => {
    const leaders = smokeLeaders(state);
    if (leaders.length !== 1) throw new Error(`Time's up but it's level: ${leaders.map(name).join(", ")}. Run a decider, or crown one below.`);
    if (!confirm(`Time's up. Crown ${name(leaders[0])} with the most points?`)) return;
    if (cur) await must(sb().from("kj_battles").delete().eq("id", cur.id));
    await crown(leaders[0]);
    await reload();
  });

  return (
    <>
      <SmokeView board={d.board} cat={cat} />
      <Card title="Run 7 to Smoke">
        {note && <div className="mb-3">{note}</div>}
        {row.champion ? (
          <p className="display text-3xl">👑 {name(row.champion)}</p>
        ) : cur ? (
          <>
            <p className="text-sm text-ink/60">Exchange {cur.slot}{cur.vote_round > 1 ? ` · extra round ${cur.vote_round - 1}` : ""} · the team decides, no judge votes</p>
            <p className="display text-3xl">{name(cur.a_entry)} <span className="text-ink/40">vs</span> {name(cur.b_entry)}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {cur.status !== "live" && <Btn kind="ghost" disabled={busy} onClick={() => okToStage(d, cur) && run(async () => { await putOnStage(cur); await reload(); })}>On stage</Btn>}
              <Btn disabled={busy} onClick={() => win(cur.a_entry!)}>{name(cur.a_entry)} wins</Btn>
              <Btn disabled={busy} onClick={() => win(cur.b_entry!)}>{name(cur.b_entry)} wins</Btn>
              <Btn kind="ghost" disabled={busy} onClick={() => run(async () => { await must(sb().from("kj_battles").update({ vote_round: cur.vote_round + 1 }).eq("id", cur.id)); await reload(); })}>Extra round</Btn>
            </div>
          </>
        ) : null}
        <div className="mt-5 flex flex-wrap gap-2 border-t border-ink/10 pt-4">
          {!row.champion && <Btn kind="ghost" disabled={busy} onClick={timeUp}>Time&apos;s up</Btn>}
          <Btn kind="ghost" disabled={busy || !exchanges.some((b) => b.status === "done")} onClick={undo}>Undo last exchange</Btn>
          {!row.champion && smokeLeaders(state).length > 1 && Object.values(state.points).some((p) => p > 0) && (
            <select disabled={busy} value="" onChange={(e) => e.target.value && confirm("Crown this dancer?") && run(async () => { if (cur) await must(sb().from("kj_battles").delete().eq("id", cur.id)); await crown(Number(e.target.value)); await reload(); })} className="rounded-full border-2 border-ink px-2 text-sm font-bold">
              <option value="">Crown after decider…</option>
              {smokeLeaders(state).map((id) => <option key={id} value={id}>{name(id)}</option>)}
            </select>
          )}
        </div>
      </Card>
    </>
  );
}



// ---------------- Shared show operations (used by Run show and the category screens) ----------------

/** Draw random prelim heats from every confirmed, non-invited entry.
 *  With `soloOrder`: solo prelims (showcase style), one dancer per slot in that running order. */
export async function drawPrelims(d: CompData, cat: Category, soloOrder?: number[]) {
  if (formatOf(cat) !== "prelims_bracket") throw new Error(`${cat.name} has no prelims (${FORMATS[formatOf(cat)].name}).`);
  const pool = soloOrder ?? confirmed(d, cat).filter((e) => !e.invited).map((e) => e.id);
  if (pool.length < 2) throw new Error("Need at least 2 confirmed dancers for prelims.");
  await assertPanel(cat);
  const rows: Record<string, unknown>[] = soloOrder
    ? soloOrder.map((id, i) => ({ category: cat.slug, kind: "prelim", round: 1, slot: i + 1, a_entry: id, b_entry: null }))
    : prelimPairs(pool).map((p, i) => ({ category: cat.slug, kind: "prelim", round: 1, slot: i + 1, a_entry: p.a, b_entry: p.b, ...(p.c ? { c_entry: p.c } : {}) }));
  try {
    await must(sb().from("kj_battles").insert(rows));
  } catch (e) {
    if (/c_entry/.test(errMsg(e))) throw new Error("This draw has a 3-way heat (odd number of dancers), but the database is missing the c_entry column. Run supabase/migrations/20261203120000_kalcerjam_three_way_heats.sql in the Supabase SQL editor, then draw again.");
    throw e;
  }
  await must(sb().from("kj_categories").update({ phase: "prelims" }).eq("slug", cat.slug));
  await log("prelims.start", { category: cat.slug, heats: rows.length, ...(soloOrder ? { style: "solo" } : {}) });
}

/** 7 to Smoke line-up: every confirmed dancer, invited guests first, the rest in random order. */
export function smokePool(d: CompData, cat: Category): number[] {
  const conf = confirmed(d, cat);
  return [...conf.filter((e) => e.invited).map((e) => e.id), ...shuffle(conf.filter((e) => !e.invited).map((e) => e.id))];
}

/** Prelim ranking for a category plus where the cut falls. */
export function prelimStanding(d: CompData, cat: Category) {
  const heats = d.board.battles.filter((b) => b.category === cat.slug && b.kind === "prelim");
  const ids = [...new Set(heats.flatMap(dancersOf))];
  const seats = panelOf(d.board, cat.slug);
  const tiebreaks = d.board.battles.filter((b) => b.category === cat.slug && b.kind === "tiebreak").sort((x, y) => x.slot - y.slot);
  const results = tiebreaks.filter((b) => b.status === "done" && b.winner_entry && b.a_entry && b.b_entry)
    .map((b) => ({ winner: b.winner_entry!, loser: b.winner_entry === b.a_entry ? b.b_entry! : b.a_entry! }));
  const ranked = applyTiebreaks(rankPrelims(ids, fromPanel(d.scores, seats).filter((s) => ids.includes(s.entry_id))), results);
  const cut = bracketSizeFor(ranked.length, cat.bracket_size);
  const panel = Math.max(seats.length, 1);
  const missing = ranked.filter((r) => r.judges < panel).length;
  const tiebreak = cutTiebreak(ranked, cut);
  const cutTie = !!tiebreak;
  const openTiebreak = tiebreaks.find((b) => b.status !== "done") ?? null;
  return { heats, ranked, cut, panel, missing, cutTie, tiebreak, tiebreaks, openTiebreak };
}

/** A one-off battle between the two dancers level on the cut line. The panel votes; the winner takes the spot. */
export async function startTiebreak(cat: Category, [a, b]: [number, number]) {
  await assertPanel(cat);
  const { data } = await sb().from("kj_battles").select("slot").eq("category", cat.slug).eq("kind", "tiebreak").order("slot", { ascending: false }).limit(1);
  const slot = ((data?.[0]?.slot as number | undefined) ?? 0) + 1;
  await must(sb().from("kj_battles").insert({ category: cat.slug, kind: "tiebreak", round: 1, slot, a_entry: a, b_entry: b }));
  await log("prelims.tiebreak", { category: cat.slug, a, b });
}

/** Record (or undo) a tie-break result. The prelim ranking picks it up straight away. */
export async function decideTiebreak(cat: Category, b: Battle, winner: number | null) {
  await must(sb().from("kj_battles").update({ winner_entry: winner, status: winner ? "done" : "pending", decided_at: winner ? new Date().toISOString() : null }).eq("id", b.id));
  await log(winner ? "tiebreak.decide" : "tiebreak.undo", { category: cat.slug, battle: b.id, winner });
}

/** Lock prelim scores: seed the qualifiers, then build the bracket. */
export async function lockPrelims(d: CompData, cat: Category) {
  const { ranked, cut, openTiebreak } = prelimStanding(d, cat);
  if (openTiebreak) throw new Error("A tie-break battle is still open. Decide it first.");
  const top = ranked.slice(0, cut).map((r) => r.entry);
  for (const [i, id] of top.entries()) await must(sb().from("kj_entries").update({ seed: i + 1 }).eq("id", id));
  await must(sb().from("kj_battles").update({ status: "done" }).eq("category", cat.slug).eq("kind", "prelim"));
  await log("prelims.lock", { category: cat.slug, qualified: top });
  await buildBracket(cat, top, d);
}

export async function startSmoke(cat: Category, order: number[]) {
  if (order.length < 2) throw new Error("Need at least 2 dancers.");
  const s = smokeStart(order);
  await must(sb().from("kj_battles").delete().eq("category", cat.slug).eq("kind", "smoke"));
  await must(sb().from("kj_smoke").upsert({ category: cat.slug, lineup: order, on_floor: s.onFloor, queue: s.queue, points: s.points, champion: null, started_at: new Date().toISOString() }));
  const bt = smokeBattle(s)!;
  await must(sb().from("kj_battles").insert({ category: cat.slug, kind: "smoke", round: 1, slot: 1, a_entry: bt.a, b_entry: bt.b }));
  await must(sb().from("kj_categories").update({ phase: "smoke" }).eq("slug", cat.slug));
  await log("smoke.start", { category: cat.slug, order });
}

export async function smokeCrown(cat: Category, champ: number) {
  await must(sb().from("kj_smoke").update({ champion: champ }).eq("category", cat.slug));
  await must(sb().from("kj_categories").update({ phase: "finished" }).eq("slug", cat.slug));
  await log("smoke.champion", { category: cat.slug, champion: champ });
}

/** Record a 7 to Smoke exchange; the next exchange is created (and kept on stage if this one was). */
export async function smokeWin(d: CompData, cat: Category, cur: Battle, winner: number) {
  const row = d.board.smoke.get(cat.slug);
  if (!row) throw new Error("No 7 to Smoke board.");
  const wasLive = cur.status === "live";
  const s = smokeApply({ onFloor: row.on_floor, queue: row.queue, points: row.points, champion: row.champion }, winner, cat.smoke_target);
  await must(sb().from("kj_battles").update({ winner_entry: winner, status: "done", decided_at: new Date().toISOString() }).eq("id", cur.id));
  await must(sb().from("kj_smoke").update({ on_floor: s.onFloor, queue: s.queue, points: s.points }).eq("category", cat.slug));
  await log("smoke.exchange", { category: cat.slug, battle: cur.id, winner });
  if (s.champion) await smokeCrown(cat, s.champion);
  else {
    const bt = smokeBattle(s)!;
    await must(sb().from("kj_battles").insert({ category: cat.slug, kind: "smoke", round: 1, slot: cur.slot + 1, a_entry: bt.a, b_entry: bt.b, status: wasLive ? "live" : "pending" }));
  }
  return s.champion;
}

/** Any battle result: bracket advances, smoke moves the line. */
export async function decide(d: CompData, b: Battle, winner: number, walkover = false) {
  const cat = d.board.cats.find((c) => c.slug === b.category)!;
  if (b.kind === "smoke") return smokeWin(d, cat, b, winner);
  if (b.kind === "tiebreak") return decideTiebreak(cat, b, winner);
  await decideBracket(d, cat, b, winner, walkover);
}

export const extraRound = (b: Battle) => must(sb().from("kj_battles").update({ vote_round: b.vote_round + 1 }).eq("id", b.id));

/** Battles ready to call, in running order (both dancers known, or a solo prelim heat). */
export function readyQueue(d: CompData, only?: string): Battle[] {
  return runOrder(d.board).filter((b) => b.status === "pending" && (!only || b.category === only) && !!b.a_entry && (!!b.b_entry || b.kind === "prelim" || b.kind === "showcase"));
}

// ---------------- Showcase ----------------

/** Running order: one stage slot per crew (No. 1 = slot 1). */
export async function startShowcase(cat: Category, order: number[]) {
  if (!order.length) throw new Error("Need at least 1 crew.");
  await assertPanel(cat);
  await must(sb().from("kj_battles").delete().eq("category", cat.slug).eq("kind", "showcase"));
  await must(sb().from("kj_battles").insert(order.map((id, i) => ({ category: cat.slug, kind: "showcase", round: 1, slot: i + 1, a_entry: id }))));
  await must(sb().from("kj_categories").update({ phase: "showcase", podium: [] }).eq("slug", cat.slug));
  await log("showcase.start", { category: cat.slug, order });
}

/** Showcase ranking from the current panel's score sheets. */
export function showcaseStanding(d: CompData, cat: Category) {
  const slots = d.board.battles.filter((b) => b.category === cat.slug && b.kind === "showcase").sort((x, y) => x.slot - y.slot);
  const ids = slots.map((b) => b.a_entry).filter((x): x is number => !!x);
  const seats = panelOf(d.board, cat.slug);
  const sheets = fromPanel(d.showcase, seats).filter((s) => ids.includes(s.entry_id));
  const ranked = rankShowcase(ids, sheets);
  const panel = Math.max(seats.length, 1);
  const missing = ranked.filter((r) => r.judges < panel).length;
  const podiumTie = !!(ranked[2] && ranked[3] && ranked[2].rank === ranked[3].rank);
  return { slots, ids, sheets, ranked, panel, seats, missing, podiumTie };
}

/** Lock the scores: the top 3 become the public podium and the category is finished. */
export async function lockShowcase(d: CompData, cat: Category) {
  const { ranked } = showcaseStanding(d, cat);
  const podium = ranked.filter((r) => r.judges > 0).slice(0, 3).map((r) => r.entry);
  if (!podium.length) throw new Error("No crew has been scored yet.");
  await must(sb().from("kj_battles").update({ status: "done" }).eq("category", cat.slug).eq("kind", "showcase"));
  await must(sb().from("kj_categories").update({ phase: "finished", podium }).eq("slug", cat.slug));
  await log("showcase.lock", { category: cat.slug, podium, ranking: ranked.map((r) => [r.entry, r.final]) });
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0$/, ""));

function ShowcaseRun({ d, cat, reload }: { d: CompData; cat: Category; reload: () => Promise<void> }) {
  const { busy, run, note } = useAction();
  const { slots, ranked, panel, seats, missing, podiumTie } = showcaseStanding(d, cat);
  const go = (fn: () => Promise<unknown>, ok?: string) => run(async () => { await fn(); await reload(); }, ok);
  const finished = cat.phase === "finished";
  const lock = () => {
    const warn = [missing ? `${missing} crew(s) don't have a score sheet from every judge yet.` : "", podiumTie ? "There's a tie for 3rd place: the crew that entered first goes on the podium." : ""].filter(Boolean).join(" ");
    if (!confirm(`${warn ? warn + "\n\n" : ""}Lock the scores for ${cat.name} and announce the podium? Judges can't change scores afterwards.`)) return;
    go(() => lockShowcase(d, cat), "Results locked. The podium is on the live page and the MC screen.");
  };
  const unlock = () => confirm(`Reopen scoring for ${cat.name}? The podium is taken down until you lock again.`) &&
    go(async () => { await must(sb().from("kj_categories").update({ phase: "showcase", podium: [] }).eq("slug", cat.slug)); await log("showcase.unlock", { category: cat.slug }); });

  return (
    <>
      <Card title="Running order" aside={<span className="text-sm text-ink/60">Panel: {seats.length ? d.judges.filter((j) => seats.includes(j.id)).map(judgeName).join(", ") : "none"}</span>}>
        {note && <div className="mb-3">{note}</div>}
        <ul className="divide-y divide-ink/10">
          {slots.map((b) => {
            const got = ranked.find((r) => r.entry === b.a_entry)?.judges ?? 0;
            return (
              <li key={b.id} className={`flex flex-wrap items-center justify-between gap-2 py-2 ${b.status === "live" ? "-mx-2 rounded bg-stamp/10 px-2" : ""}`}>
                <span><span className="text-sm text-ink/55">No. {b.slot}</span> <b>{entryName(d.board, b.a_entry)}</b>{got < panel && <Missing d={d} b={b} />}</span>
                <span className="flex flex-wrap items-center gap-2">
                  <Pill tone={got >= panel ? "ok" : "warn"}>{got}/{panel} scored</Pill>
                  {b.status === "live" ? <Pill tone="live">LIVE</Pill> : b.status === "done" ? <Pill>Done</Pill> : null}
                  {!finished && b.status !== "live" && <Btn kind="ghost" disabled={busy} onClick={() => okToStage(d, b) && go(() => putOnStage(b))}>On stage</Btn>}
                  {!finished && b.status !== "done" && <Btn disabled={busy} onClick={() => go(() => must(sb().from("kj_battles").update({ status: "done" }).eq("id", b.id)))}>Done</Btn>}
                  {!finished && b.status === "done" && <button className="text-sm underline" disabled={busy} onClick={() => go(() => must(sb().from("kj_battles").update({ status: "pending" }).eq("id", b.id)))}>Reopen</button>}
                </span>
              </li>
            );
          })}
        </ul>
      </Card>

      <Card title={finished ? "Final ranking" : "Ranking so far"} aside={<span className="text-sm text-ink/60">Crew only. The public sees the top 3.</span>}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-ink/55">
              <tr>
                <th className="py-1 pr-2">#</th><th className="pr-2">Crew</th>
                {Object.values(SHOWCASE_LABELS).map((l) => <th key={l.name} className="pr-2" title={l.name}>{l.name.slice(0, 4)}.</th>)}
                <th className="pr-2">Total</th><th className="pr-2">Ded.</th><th className="pr-2">Final</th><th>Judges</th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((r, i) => (
                <tr key={r.entry} className={`border-t border-ink/10 ${i < 3 && r.judges ? "bg-kj/30" : ""}`}>
                  <td className="py-1.5 pr-2 font-bold">{r.judges ? r.rank : "—"}{r.tied && <span className="text-stamp" title="Tied">*</span>}</td>
                  <td className="pr-2 font-semibold">{entryName(d.board, r.entry)}</td>
                  {(Object.keys(SHOWCASE_LABELS) as (keyof typeof SHOWCASE_LABELS)[]).map((k) => <td key={k} className="pr-2">{fmt(r.avg[k])}</td>)}
                  <td className="pr-2">{fmt(r.total)}</td>
                  <td className="pr-2 text-stamp">{r.deduction ? `−${fmt(r.deduction)}` : ""}</td>
                  <td className="pr-2 font-bold">{fmt(r.final)}</td>
                  <td className={r.judges < panel ? "text-stamp" : ""}>{r.judges}/{panel}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-sm text-ink/60">Each judge: 5 criteria × 1–20 (max 100) minus their deductions. Final = average of the panel. Ties break on Performance, then Choreography. <span className="text-stamp">*</span> = still level.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {!finished && <Btn disabled={busy || !ranked.some((r) => r.judges)} onClick={lock} title="Judges can't change scores afterwards. The top 3 appear on the live page.">Lock scores → announce top 3</Btn>}
          {finished && <Btn kind="ghost" disabled={busy} onClick={unlock}>Reopen scoring</Btn>}
        </div>
      </Card>
    </>
  );
}

// ---------------- Roster (synced live) ----------------

const STATE_LABEL = { invited: ["Invited", "ink"], "walk-in": ["Walk-in", "ok"], confirmed: ["Paid", "ok"], unpaid: ["Unpaid", "warn"], partner: ["Partner pending", "warn"] } as const;

function Roster({ d, cat }: { d: CompData; cat: Category }) {
  const rows = d.entries.filter((e) => e.category === cat.slug).sort((a, b) => (a.seed ?? 999) - (b.seed ?? 999) || a.id - b.id);
  return (
    <Card title={`Participants · ${cat.name}`} aside={<span className="text-sm text-ink/60">{confirmed(d, cat).length} can battle · {rows.filter((e) => e.status === "active").length} entered · updates live</span>}>
      {rows.length === 0 ? <p className="text-ink/60">No entries yet.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-ink/55"><tr><th className="py-1 pr-3">Seed</th><th className="pr-3">Dancer</th><th className="pr-3">ID</th><th className="pr-3">From</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map((e) => {
                const pub = d.board.entries.get(e.id);
                const st = entryState(d, cat, e);
                return (
                  <tr key={e.id} className={`border-t border-ink/10 ${e.status !== "active" ? "opacity-40" : ""}`}>
                    <td className="py-1.5 pr-3 font-bold">{e.seed ? `#${e.seed}` : "—"}</td>
                    <td className="pr-3 font-semibold">{pub?.label ?? e.guest_name ?? `#${e.id}`}</td>
                    <td className="pr-3">{pub?.code ?? "—"}</td>
                    <td className="pr-3">{[pub?.crew, pub?.city].filter(Boolean).join(" · ")}</td>
                    <td>{e.status !== "active" ? <Pill>{e.status}</Pill> : <Pill tone={STATE_LABEL[st][1]}>{STATE_LABEL[st][0]}</Pill>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

// ---------------- Demo data (admins) ----------------

const DEMO = ["Kilat", "Ucup", "Jaka", "Bimo", "Tono", "Gendhis", "Ratu", "Sari", "Dewi", "Lala", "Arya", "Bayu", "Citra", "Dimas", "Eka", "Fajar"];

/** Fill every category with made-up walk-in dancers so the team and judges can rehearse the whole flow. */
function DemoData({ d, reload }: { d: CompData; reload: () => Promise<void> }) {
  const { busy, run, note } = useAction();
  const demo = d.entries.filter((e) => e.guest_name?.startsWith("Demo · "));
  const load = () => run(async () => {
    const rows = d.board.cats.flatMap((c) => {
      const n = c.smoke ? 8 : c.team ? 8 : 12;
      const list = Array.from({ length: n }, (_, i) => ({
        category: c.slug, guest_name: `Demo · ${c.team ? `${DEMO[i]} & ${DEMO[(i + 8) % 16]}` : DEMO[i]}`,
        invited: c.smoke && i < 4, dancer_id: null,
      }));
      return list;
    });
    await must(sb().from("kj_entries").insert(rows));
    await log("demo.load", { entries: rows.length });
    await reload();
  }, "Demo dancers added. Open a category above and press Start.");
  const clear = () => {
    if (!confirm("Remove all demo dancers and reset every category that used them (heats, scores, votes, brackets)?")) return;
    run(async () => {
      const cats = [...new Set(demo.map((e) => e.category))];
      for (const c of cats) {
        await must(sb().from("kj_battles").delete().eq("category", c));
        await must(sb().from("kj_smoke").delete().eq("category", c));
        await must(sb().from("kj_categories").update({ phase: "setup", results_published: false }).eq("slug", c));
      }
      await must(sb().from("kj_entries").delete().like("guest_name", "Demo · %"));
      await must(sb().from("kj_entries").update({ seed: null }).in("category", cats));
      await log("demo.clear", { categories: cats });
      await reload();
    }, "Demo data removed.");
  };
  return (
    <Card title="Rehearsal" aside={<span className="text-sm text-ink/55">Admins only</span>}>
      <p className="text-sm text-ink/70">Load made-up dancers into every category to rehearse: draw heats, judge on phones, build brackets and run 7 to Smoke. Their names start with “Demo ·”. Clear them before the real event. Give each category a judge panel first, or it can&apos;t start.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Btn disabled={busy || demo.length > 0} onClick={load}>Load demo dancers</Btn>
        <Btn kind="danger" disabled={busy || demo.length === 0} onClick={clear}>Clear demo data ({demo.length})</Btn>
      </div>
      {note && <div className="mt-3">{note}</div>}
    </Card>
  );
}
