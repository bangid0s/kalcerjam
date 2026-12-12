"use client";

import { useEffect, useState } from "react";
import type { Lang } from "@/lib/i18n";
import { SHOWCASE_CRITERIA, SHOWCASE_MAX, rankPrelims, roundLabel, showcaseDeduction, showcaseFinal, showcaseTotal, type ShowcaseCriterion } from "@/lib/tournament";
import { SCREEN_DEFAULT } from "@/lib/board";
import { BOARD_TABLES, KIND_ORDER, SHOWCASE_DEDUCTIONS, SHOWCASE_LABELS, dancersOf, entryName, isThreeWay, matchup, judgesDecide, loadBoard, must, needsPanel, panelOf, sb, soloPrelims, useLive, type Battle, type Board, type Category, type NoteRow, type PublicEntry, type ScoreRow, type ShowcaseRow, type Vote } from "./data";
import { AllBrackets, DancerList } from "./lists";
import { Card, Notice, Pill } from "./ui";
import { useOutbox, type OutTable } from "./outbox";
import { DEDUCTION_ID, PHASE_LABEL, RULES, SHOWCASE_HINT_ID, jt } from "./judge-i18n";

type JudgeData = { board: Board; votes: Vote[]; scores: ScoreRow[]; sheets: ShowcaseRow[]; notes: NoteRow[]; preview: boolean; uid: string };
type Tab = "judge" | "participants" | "brackets" | "rules";
type T = ReturnType<typeof jt>;
type Row = { table: OutTable; row: Record<string, unknown> };

/** Where a tap goes: the offline-safe queue for real judging, local state for practice and preview. */
type Saver = {
  put: (table: OutTable, id: string, row: Record<string, unknown>) => void;
  /** "queued" = kept on this phone, not sent yet; "error" = the server refused it. */
  state: (table: OutTable, id: string) => { kind: "queued" | "error"; why?: string } | null;
};
type Ctx = { data: JudgeData; uid: string; save: Saver; t: T; lang: Lang; practice: boolean };

const buzz = (ms = 12) => { try { navigator.vibrate?.(ms); } catch {} };

/** Keep the phone screen on while judging. */
function useWakeLock() {
  useEffect(() => {
    type Sentinel = { release: () => Promise<void> };
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<Sentinel> } };
    let lock: Sentinel | null = null;
    const get = () => { if (document.visibilityState === "visible") nav.wakeLock?.request("screen").then((l) => { lock = l; }).catch(() => {}); };
    get();
    document.addEventListener("visibilitychange", get);
    return () => { document.removeEventListener("visibilitychange", get); lock?.release().catch(() => {}); };
  }, []);
}

/** Lay taps that haven't reached the server yet over the loaded data, so the screen shows them as saved. */
function applyRows(d: JudgeData, rows: Row[]): JudgeData {
  if (!rows.length) return d;
  const out = { ...d, scores: [...d.scores], sheets: [...d.sheets], votes: [...d.votes], notes: [...d.notes] };
  for (const { table, row } of rows) {
    if (table === "kj_scores") { const r = row as ScoreRow; out.scores = [...out.scores.filter((s) => !(s.entry_id === r.entry_id && s.judge_id === r.judge_id)), r]; }
    if (table === "kj_showcase_scores") { const r = row as ShowcaseRow; out.sheets = [...out.sheets.filter((s) => !(s.entry_id === r.entry_id && s.judge_id === r.judge_id)), r]; }
    if (table === "kj_votes") { const r = row as Vote; out.votes = [...out.votes.filter((v) => !(v.battle_id === r.battle_id && v.vote_round === r.vote_round && v.judge_id === r.judge_id)), r]; }
    if (table === "kj_judge_notes") { const r = row as NoteRow; out.notes = [...out.notes.filter((n) => !(n.entry_id === r.entry_id && n.judge_id === r.judge_id)), r]; }
  }
  return out;
}

/** Saves that only live in this screen (practice and "View as judge" preview). */
function useLocalSaver(): [Row[], Saver, () => void] {
  const [rows, setRows] = useState<Row[]>([]);
  return [rows, { put: (table, _id, row) => setRows((r) => [...r, { table, row }]), state: () => null }, () => setRows([])];
}

export function Judge({ uid, preview, onBecomeJudge, lang = "en" }: { uid: string; preview: boolean; onBecomeJudge?: () => void; lang?: Lang }) {
  useWakeLock();
  const t = jt(lang);
  const { data: loaded, error, reload } = useLive<JudgeData>(async () => {
    const [board, votes, scores, sheets, notes] = await Promise.all([
      loadBoard(),
      must(sb().from("kj_votes").select("*").eq("judge_id", uid)),
      must(sb().from("kj_scores").select("*").eq("judge_id", uid)),
      sb().from("kj_showcase_scores").select("*").eq("judge_id", uid), // missing before the showcase migration: empty
      sb().from("kj_judge_notes").select("entry_id,judge_id,note").eq("judge_id", uid), // missing before the event-day migration: empty
    ]);
    return { board, votes: votes as Vote[], scores: scores as ScoreRow[], sheets: (sheets.data ?? []) as ShowcaseRow[], notes: (notes.data ?? []) as NoteRow[], preview, uid };
  }, [...BOARD_TABLES, "kj_showcase_scores"], 8000);
  const outbox = useOutbox(uid, !preview, reload);
  const [localRows, localSaver, clearLocal] = useLocalSaver();
  const [practice, setPractice] = useState(false);
  const [tab, setTab] = useState<Tab>("judge");
  const [home, setHome] = useState(0); // bumps when Judge is tapped again: back to step 1

  if (error && !loaded) return <Notice kind="err">{error}</Notice>;
  if (!loaded) return <p className="py-20 text-center text-lg">{t("loading")}</p>;

  const queued: Row[] = outbox.items.filter((x) => !x.error).map((x) => ({ table: x.table, row: x.row }));
  const real = applyRows(loaded, preview ? localRows : queued);
  const data = practice ? applyRows(practiceData(uid, lang), localRows) : real;
  const save: Saver = practice || preview ? localSaver : {
    put: outbox.put,
    state: (table, id) => {
      const it = outbox.items.find((x) => x.id === `${table}:${id}`);
      return it ? { kind: it.error ? "error" : "queued", why: it.error } : null;
    },
  };
  const ctx: Ctx = { data, uid, save, t, lang, practice };
  const live = data.board.battles.find((b) => b.status === "live");
  const tabs: [Tab, string, string][] = [["judge", t("tabJudge"), "●"], ["participants", t("tabDancers"), "☰"], ["brackets", t("tabBrackets"), "▦"], ["rules", t("tabRules"), "?"]];
  const togglePractice = (on: boolean) => { clearLocal(); setPractice(on); setHome((h) => h + 1); setTab("judge"); window.scrollTo(0, 0); };

  return (
    <div className="-mx-4 min-h-[80vh] px-3 pb-28 sm:mx-0 sm:px-0">
      {preview && !practice && (
        <div className="mb-3">
          <Notice kind="info">
            {t("previewOnly")}{" "}
            {onBecomeJudge && <button onClick={onBecomeJudge} className="underline">{t("makeMeJudge")}</button>}
          </Notice>
        </div>
      )}
      {practice ? (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-2xl bg-gold px-4 py-3 text-sm font-bold">
          <span>{t("practiceBanner")}</span>
          <button onClick={() => togglePractice(false)} className="shrink-0 rounded-full bg-ink px-3 py-2 text-paper">{t("exitPractice")}</button>
        </div>
      ) : !preview && <SyncBar outbox={outbox} t={t} />}
      {error && <p className="mb-3 text-center text-xs text-ink/50">⚠ {error}</p>}

      {tab === "judge" && <JudgeNow key={practice ? "practice" : "real"} ctx={ctx} home={home} onPractice={practice ? undefined : () => togglePractice(true)} />}
      {tab === "participants" && <DancerList board={data.board} lang={lang} />}
      {tab === "brackets" && <AllBrackets board={data.board} lang={lang} />}
      {tab === "rules" && <Rules t={t} lang={lang} />}

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-paper/10 bg-ink pb-[env(safe-area-inset-bottom)] text-paper" aria-label="Judge">
        <div className="mx-auto grid max-w-xl grid-cols-4">
          {tabs.map(([k, label, icon]) => (
            <button key={k} onClick={() => { buzz(8); if (k === tab && k === "judge") setHome((h) => h + 1); setTab(k); window.scrollTo(0, 0); }} aria-current={tab === k}
              className={`flex h-16 flex-col items-center justify-center gap-0.5 text-xs font-bold ${tab === k ? "text-kj" : "text-paper/60"}`}>
              <span className={`text-lg leading-none ${k === "judge" && live ? "animate-pulse text-stamp" : ""}`}>{icon}</span>
              {label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}

/** 🟢 All saved / 🟡 waiting for signal / 🔴 not saved. */
function SyncBar({ outbox, t }: { outbox: ReturnType<typeof useOutbox>; t: T }) {
  const [open, setOpen] = useState(false);
  const failed = outbox.items.filter((x) => x.error);
  const waiting = outbox.items.filter((x) => !x.error);
  if (failed.length) {
    return (
      <div className="mb-3 rounded-2xl bg-stamp px-4 py-3 text-sm font-bold text-white" role="alert">
        <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 text-left">
          <span className="h-2.5 w-2.5 rounded-full bg-white" />{t("syncErr", { n: failed.length })}
        </button>
        {open && (
          <div className="mt-2 space-y-2 font-normal">
            <p>{t("syncErrHelp")}</p>
            {failed.map((x) => (
              <div key={x.id} className="flex items-center justify-between gap-2 rounded-lg bg-white/15 px-3 py-2">
                <span className="min-w-0 truncate">{x.table.replace("kj_", "")} · {x.error}</span>
                <button onClick={() => outbox.drop(x.id)} className="shrink-0 underline">{t("syncDrop")}</button>
              </div>
            ))}
            <button onClick={outbox.retry} className="rounded-full bg-white px-3 py-1.5 font-bold text-stamp">{t("syncRetry")}</button>
          </div>
        )}
      </div>
    );
  }
  if (waiting.length) {
    return (
      <button onClick={() => outbox.flush()} className="mb-3 flex w-full items-center gap-2 rounded-2xl bg-gold px-4 py-3 text-left text-sm font-bold" role="status">
        <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-ink" />{t("syncWait", { n: waiting.length })}
      </button>
    );
  }
  return <p className="mb-3 flex items-center gap-2 px-1 text-xs font-bold text-ink/55" role="status"><span className="h-2 w-2 rounded-full bg-kj ring-1 ring-ink/30" />{t("syncOk")}</p>;
}

/** A battle a judge can score or vote on: prelim heats, showcase performances, bracket battles and tie-breaks. 7 to Smoke is decided by the team. */
const judgeable = (b: Battle) => !!b.a_entry && (isSheet(b) || ((b.kind === "bracket" || b.kind === "tiebreak") && !!b.b_entry));

/** Scored on a sheet (prelim heats, showcase performances) rather than voted on. */
const isSheet = (b: Battle) => b.kind === "prelim" || b.kind === "showcase";

/** Is this judge on the category's panel? In preview (a non-judge looking around) every category is shown. */
const onPanel = (data: JudgeData, slug: string) => data.preview || panelOf(data.board, slug).includes(data.uid);

/** Battles of one category in running order. Byes and empty future slots are left out. */
function orderFor(board: Board, slug: string) {
  return board.battles
    .filter((b) => b.category === slug && judgeable(b))
    .sort((x, y) => KIND_ORDER[x.kind] - KIND_ORDER[y.kind] || x.round - y.round || x.slot - y.slot);
}

/** Has this judge finished their part of the battle? Prelims: both dancers scored. Battles: voted in the current round. */
function doneByMe(data: JudgeData, b: Battle) {
  if (b.kind === "showcase") return data.sheets.some((s) => s.entry_id === b.a_entry);
  if (b.kind === "prelim") {
    const mine = new Set(data.scores.map((s) => s.entry_id));
    return dancersOf(b).every((id) => mine.has(id));
  }
  return b.status === "done" || data.votes.some((v) => v.battle_id === b.id && v.vote_round === b.vote_round);
}

const itemLabel = (t: T, cat: Category | undefined, b: Battle, n?: number) =>
  b.kind === "prelim" && !b.b_entry ? (n ? t("dancerNoOf", { n: b.slot, of: n }) : t("dancerNo", { n: b.slot }))
  : b.kind === "prelim" ? (n ? t("heatOf", { n: b.slot, of: n }) : t("heat", { n: b.slot })) + (isThreeWay(b) ? ` · ${t("threeWay")}` : "")
  : b.kind === "showcase" ? (n ? t("crewNoOf", { n: b.slot, of: n }) : t("crewNo", { n: b.slot }))
  : b.kind === "smoke" ? t("exchange", { n: b.slot })
  : b.kind === "tiebreak" ? t("tiebreak")
  : roundLabel(cat?.bracket_size ?? 16, b.round);

/** Judging in three steps: pick a category → pick a battle from the running order → score it → next. */
function JudgeNow({ ctx, home, onPractice }: { ctx: Ctx; home: number; onPractice?: () => void }) {
  const { data, t, lang } = ctx;
  const { board } = data;
  const [slug, setSlug] = useState<string | null>(null);
  const [item, setItem] = useState<number | null>(null);
  const [follow, setFollow] = useState(false); // keep jumping to the live battle (bracket rounds)
  const [lastHome, setLastHome] = useState(home);
  const [flash, setFlash] = useState<string | null>(null); // "✓ Saved Kilat · 24/30" after a solo prelim save
  if (home !== lastHome) { setLastHome(home); setSlug(null); setItem(null); setFollow(false); }

  const live = board.battles.find((b) => b.status === "live") ?? null;
  // If the judge is taken off this category's panel while it's open, drop back to the category list.
  const cat = board.cats.find((c) => c.slug === slug && onPanel(data, c.slug));
  const list = cat ? orderFor(board, cat.slug) : [];
  let current = item != null ? board.battles.find((b) => b.id === item) ?? null : null;
  // Following the stage: when the battle you voted on is decided and the next one in this category goes live, move to it.
  if (follow && live && cat && live.category === cat.slug && !isSheet(live) && current?.id !== live.id && current?.status !== "live") current = live;

  const open = (s: string, b: Battle | null, followLive = false) => { buzz(); setFlash(null); setSlug(s); setItem(b?.id ?? null); setFollow(followLive); window.scrollTo(0, 0); };
  const toList = () => { buzz(); setFlash(null); setItem(null); setFollow(false); window.scrollTo(0, 0); };
  const solo = !!cat && soloPrelims(board, cat.slug);
  const toCats = () => { buzz(); setSlug(null); setItem(null); setFollow(false); window.scrollTo(0, 0); };
  const phase = (c: Category) => PHASE_LABEL[c.phase][lang];

  const step = !cat ? 1 : !current ? 2 : 3;
  const crumbs = (
    <ol className="mb-3 flex items-center gap-1 text-xs font-bold" aria-label={t("steps")}>
      {([["1", t("stepCategory"), toCats], ["2", t(solo ? "stepDancer" : "stepBattle"), toList], ["3", t("stepScore"), null]] as const).map(([n, label, fn], i) => (
        <li key={n} className="flex items-center gap-1">
          {i > 0 && <span className="text-ink/30">›</span>}
          <button disabled={!fn || step <= i + 1} onClick={fn ?? undefined}
            className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 ${step === i + 1 ? "bg-ink text-paper" : step > i + 1 ? "bg-white text-ink underline" : "text-ink/40"}`}>
            <span>{n}</span>{label}
          </button>
        </li>
      ))}
    </ol>
  );

  // ---------- Step 1: categories ----------
  if (!cat) {
    const mine = board.cats.filter((c) => needsPanel(c) && onPanel(data, c.slug));
    const active = mine.filter((c) => c.phase === "prelims" || c.phase === "bracket" || c.phase === "showcase");
    const rest = mine.filter((c) => !active.includes(c));
    const liveCat = live ? board.cats.find((c) => c.slug === live.category) : undefined;
    const liveMine = !!live && judgeable(live) && onPanel(data, live.category);
    return (
      <div className="space-y-3">
        {crumbs}
        {live && !liveMine && liveCat && (
          <div className="flex items-center gap-3 rounded-3xl bg-white/70 p-4">
            <span className="h-3 w-3 shrink-0 animate-pulse rounded-full bg-ink/30" />
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-bold uppercase tracking-wide text-ink/55">{t("onStageNow")} · {liveCat.name}</span>
              <span className="block text-ink/75">{live.kind === "smoke" ? t("smokeNothing") : t("notYourPanel")}</span>
            </span>
          </div>
        )}
        {live && liveMine && (
          <button onClick={() => open(live.category, live, !isSheet(live))} className="flex w-full items-center gap-3 rounded-3xl bg-stamp p-4 text-left text-white active:scale-[.99]">
            <span className="h-3 w-3 shrink-0 animate-pulse rounded-full bg-white" />
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-bold uppercase tracking-wide">{t("onStageNow")} · {liveCat?.name} · {itemLabel(t, liveCat, live)}</span>
              <span className="display block truncate text-3xl">{matchup(board, live)}</span>
            </span>
            <span className="shrink-0 rounded-full bg-white px-3 py-2 text-sm font-black text-stamp">{t("judgeBtn")}</span>
          </button>
        )}
        <p className="display pt-2 text-3xl">{t("chooseCategory")}</p>
        {!data.preview && !ctx.practice && <p className="-mt-2 text-sm text-ink/60">{mine.length ? t("yourPanels", { list: mine.map((c) => c.name).join(", ") }) : t("noPanels")}</p>}
        {active.length === 0 && (
          <div className="rounded-3xl bg-ink px-5 py-10 text-center text-paper">
            <span className="mx-auto block h-3 w-3 animate-pulse rounded-full bg-kj" />
            <p className="display mt-4 text-3xl">{t("nothingYet")}</p>
            <p className="mt-2 text-paper/60">{mine.length ? t("appearsSoon") : t("onlyPanels")}</p>
          </div>
        )}
        <ul className="space-y-2">
          {active.map((c) => {
            const items = orderFor(board, c.slug);
            const sheets = items.filter(isSheet);
            const done = sheets.filter((b) => doneByMe(data, b)).length;
            const isLive = live?.category === c.slug;
            const tb = items.some((b) => b.kind === "tiebreak" && b.status !== "done");
            const voted = items.filter((b) => !isSheet(b));
            const sub = c.phase === "prelims" ? t(soloPrelims(board, c.slug) ? "subSolo" : "subPrelims", { done, n: sheets.length }) + (tb ? t("subTiebreak") : "")
              : c.phase === "showcase" ? t("subShowcase", { done, n: sheets.length })
              : t("subBracket", { done: voted.filter((b) => b.status === "done").length, n: voted.length });
            return (
              <li key={c.slug}>
                <button onClick={() => open(c.slug, null)} className={`flex min-h-20 w-full items-center gap-3 rounded-3xl p-4 text-left active:bg-kj ${isLive ? "bg-white ring-4 ring-stamp" : "bg-white"}`}>
                  <span className="min-w-0 flex-1">
                    <span className="display block text-3xl leading-tight">{c.name}</span>
                    <span className="block text-sm text-ink/60">{sub}</span>
                  </span>
                  {isLive && <Pill tone="live">{t("live")}</Pill>}
                  {(c.phase === "prelims" || c.phase === "showcase") && sheets.length > 0 && done === sheets.length && <Pill tone="ok">{t("allScored")}</Pill>}
                  <span className="text-2xl">›</span>
                </button>
              </li>
            );
          })}
        </ul>
        {rest.length > 0 && (
          <details className="rounded-3xl bg-white/60 p-4">
            <summary className="cursor-pointer text-sm font-bold text-ink/60">{t("otherCats", { n: rest.length })}</summary>
            <ul className="mt-2 text-sm">
              {rest.map((c) => <li key={c.slug} className="flex justify-between border-t border-ink/10 py-2"><span>{c.name}</span><span className="text-ink/55">{phase(c)}</span></li>)}
            </ul>
          </details>
        )}
        {mine.filter((c) => c.phase === "prelims").map((c) => <MyOrder key={c.slug} data={data} slug={c.slug} name={c.name} t={t} />)}
        {onPractice && <button onClick={onPractice} className="w-full rounded-3xl border-2 border-dashed border-ink/30 px-4 py-4 text-left font-bold text-ink/70">{t("practiceBtn")}</button>}
      </div>
    );
  }

  // ---------- Step 3: score / vote ----------
  if (current) {
    const idx = list.findIndex((b) => b.id === current!.id);
    const nextOpen = list.slice(idx + 1).find((b) => !doneByMe(data, b) && (isSheet(b) || b.status !== "done")) ?? list.find((b) => !doneByMe(data, b) && b.id !== current!.id && (isSheet(b) || b.status !== "done"));
    const prev = list[idx - 1];
    const next = list[idx + 1];
    const go = (b: Battle | undefined) => b && open(cat.slug, b, !isSheet(b) && b.status === "live");
    const heats = list.filter((b) => b.kind === current!.kind).length;
    return (
      <div className="space-y-3">
        {crumbs}
        <div className="flex items-center justify-between gap-2">
          <button onClick={toList} className="h-11 rounded-full bg-white px-4 font-bold">‹ {cat.name}</button>
          <p className="text-right text-sm font-semibold text-ink/60">{itemLabel(t, cat, current, isSheet(current) ? heats : undefined)}</p>
        </div>
        {current.kind === "showcase"
          ? <ShowcaseScorer key={current.id} slot={current} ctx={ctx} isLive={current.status === "live"} />
          : current.kind === "prelim"
          ? <PrelimScorer key={current.id} heat={current} ctx={ctx} isLive={current.status === "live"}
              onSaved={solo && !current.b_entry ? (name, n) => { setItem(null); setFollow(false); setFlash(t("soloSaved", { name, n })); window.scrollTo(0, 0); } : undefined} />
          : current.status === "live"
            ? <VotePad key={`${current.id}-${current.vote_round}`} battle={current} ctx={ctx} />
            : <BattleWaiting battle={current} data={data} t={t} />}

        <div className="grid grid-cols-[auto_1fr_auto] gap-2 pt-1">
          <button disabled={!prev} onClick={() => go(prev)} className="h-14 rounded-2xl bg-white px-4 font-bold disabled:opacity-30" aria-label={t("previous")}>‹</button>
          {solo && current.kind === "prelim" ? (
            <button onClick={toList} className={`h-14 rounded-2xl px-4 font-black ${doneByMe(data, current) ? "bg-kj text-ink" : "bg-white text-ink"}`}>‹ {t("backToNames")}</button>
          ) : nextOpen ? (
            <button onClick={() => go(nextOpen)} className={`h-14 rounded-2xl px-4 font-black ${doneByMe(data, current) ? "bg-kj text-ink" : "bg-white text-ink"}`}>
              {isSheet(nextOpen) ? t("nextScore", { item: itemLabel(t, cat, nextOpen) }) : t("nextVote", { item: itemLabel(t, cat, nextOpen) })}
            </button>
          ) : (
            <button onClick={toList} className="h-14 rounded-2xl bg-kj px-4 font-black text-ink">{current.kind === "showcase" ? t("allCrewsBack") : isSheet(current) ? t("allHeatsBack") : t("backToList")}</button>
          )}
          <button disabled={!next} onClick={() => go(next)} className="h-14 rounded-2xl bg-white px-4 font-bold disabled:opacity-30" aria-label={t("next")}>›</button>
        </div>
      </div>
    );
  }

  // ---------- Step 2 (solo prelims): tap a dancer's name ----------
  if (solo && cat.phase === "prelims") {
    return (
      <div className="space-y-3">
        {crumbs}
        <div className="flex items-center justify-between gap-2">
          <button onClick={toCats} className="h-11 rounded-full bg-white px-4 font-bold">{t("categoriesBack")}</button>
          <Pill tone="ink">{phase(cat)}</Pill>
        </div>
        <p className="display text-4xl leading-none">{cat.name}</p>
        {flash && <p className="rounded-2xl bg-kj px-4 py-3 font-black" role="status">{flash}</p>}
        <SoloList ctx={ctx} list={list} cat={cat} onOpen={(b) => open(cat.slug, b, !isSheet(b) && b.status === "live")} />
      </div>
    );
  }

  // ---------- Step 2: battle order ----------
  const first = list.find((b) => b.status === "live") ?? list.find((b) => !doneByMe(data, b) && (isSheet(b) || b.status !== "done"));
  const rounds = [...new Set(list.map((b) => `${b.kind}:${b.round}`))];
  return (
    <div className="space-y-3">
      {crumbs}
      <div className="flex items-center justify-between gap-2">
        <button onClick={toCats} className="h-11 rounded-full bg-white px-4 font-bold">{t("categoriesBack")}</button>
        <Pill tone="ink">{phase(cat)}</Pill>
      </div>
      <p className="display text-4xl leading-none">{cat.name}</p>
      {first ? (
        <button onClick={() => open(cat.slug, first, !isSheet(first))} className="flex h-16 w-full items-center justify-between rounded-2xl bg-ink px-5 text-paper active:scale-[.99]">
          <span className="text-left text-sm font-bold text-paper/70">{first.status === "live" ? t("onStageNow") : t("startWith")}<span className="display block text-2xl text-paper">{itemLabel(t, cat, first)}</span></span>
          <span className="text-lg font-black text-kj">{isSheet(first) ? t("scoreBtn") : t("voteBtn")} ›</span>
        </button>
      ) : (
        <Notice kind="ok">{cat.phase === "showcase" ? t("doneShowcase") : cat.phase === "prelims" ? t("donePrelims") : t("nothingToVote")}</Notice>
      )}
      {list.length === 0 && <p className="text-ink/60">{t("noBattles")}</p>}
      {rounds.map((r) => {
        const [kind, round] = r.split(":");
        const rows = list.filter((b) => b.kind === kind && String(b.round) === round);
        return (
          <section key={r}>
            {kind === "bracket" && <p className="label mb-1 mt-3 px-1 text-ink/55">{roundLabel(cat.bracket_size, Number(round))}</p>}
            {kind === "tiebreak" && <p className="label mb-1 mt-3 px-1 text-ink/55">{t("tiebreak")}</p>}
            <ol className="space-y-2">
              {rows.map((b) => {
                const mine = doneByMe(data, b);
                const status = b.status === "live" ? <Pill tone="live">{isSheet(b) ? t("live") : t("liveVote")}</Pill>
                  : isSheet(b) ? (mine ? <Pill tone="ok">{t("scored")}</Pill> : <Pill tone="warn">{t("toScore")}</Pill>)
                  : b.status === "done" ? <Pill>{t("done")}</Pill> : <Pill>{t("upcoming")}</Pill>;
                const winner = !isSheet(b) && b.winner_entry ? entryName(board, b.winner_entry) : null;
                return (
                  <li key={b.id}>
                    <button onClick={() => open(cat.slug, b, !isSheet(b) && b.status === "live")}
                      className={`flex min-h-16 w-full items-center gap-3 rounded-2xl px-4 py-3 text-left active:bg-kj ${b.status === "live" ? "bg-white ring-2 ring-stamp" : mine && isSheet(b) ? "bg-white/60" : "bg-white"}`}>
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs text-ink/55">{itemLabel(t, cat, b)}</span>
                        <b className="block truncate">{matchup(board, b)}{b.b_entry || b.kind === "showcase" ? "" : t("solo")}</b>
                        {winner && <span className="block text-xs text-ink/60">{t("winner", { name: winner })}</span>}
                      </span>
                      {status}
                      <span className="text-xl">›</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
    </div>
  );
}

/** Solo prelims: every dancer in running order as a big name button. Tap → score → save → back here.
 *  The dancer on stage is pinned on top; tie-break battles (a tie on the cut line) come after the names. */
function SoloList({ ctx, list, cat, onOpen }: { ctx: Ctx; list: Battle[]; cat: Category; onOpen: (b: Battle) => void }) {
  const { data, t } = ctx;
  const { board } = data;
  const [q, setQ] = useState("");
  const [todo, setTodo] = useState(false);
  const slots = list.filter((b) => b.kind === "prelim");
  const ties = list.filter((b) => b.kind === "tiebreak");
  const needle = q.trim().toLowerCase();
  const mineFor = (id: number | null) => data.scores.find((s) => s.entry_id === id);
  const shown = slots.filter((b) => {
    if (todo && doneByMe(data, b)) return false;
    if (!needle) return true;
    const e = b.a_entry != null ? board.entries.get(b.a_entry) : undefined;
    return [e?.label, e?.crew, e?.city, e?.code, `no. ${b.slot}`].join(" ").toLowerCase().includes(needle);
  });
  const live = slots.find((b) => b.status === "live");
  const done = slots.filter((b) => doneByMe(data, b)).length;
  const row = (b: Battle, pinned = false) => {
    const e = b.a_entry != null ? board.entries.get(b.a_entry) : undefined;
    const mine = mineFor(b.a_entry);
    return (
      <li key={`${b.id}${pinned ? "-live" : ""}`}>
        <button onClick={() => onOpen(b)}
          className={`flex min-h-[4.5rem] w-full items-center gap-3 rounded-2xl px-4 py-3 text-left active:bg-kj ${b.status === "live" ? "bg-white ring-4 ring-stamp" : mine ? "bg-white/60" : "bg-white"}`}>
          <span className="w-10 shrink-0 text-center text-sm font-black text-ink/50">{b.slot}</span>
          <span className="min-w-0 flex-1">
            <span className="display block truncate text-2xl leading-tight">{entryName(board, b.a_entry)}</span>
            <span className="block truncate text-xs text-ink/55">{[e?.crew, e?.city, e?.code].filter(Boolean).join(" · ")}</span>
          </span>
          {b.status === "live" && <Pill tone="live">{t("live")}</Pill>}
          {mine ? <span className="shrink-0 rounded-full bg-kj px-3 py-1.5 text-sm font-black">{mine.mind + mine.body + mine.soul}</span> : <Pill tone="warn">{t("toScore")}</Pill>}
          <span className="text-xl">›</span>
        </button>
      </li>
    );
  };
  return (
    <>
      <p className="text-sm text-ink/70">{t("soloLead")}</p>
      {done === slots.length && slots.length > 0 && <Notice kind="ok">{t("soloDone")}</Notice>}
      {live && !needle && !todo && <section><p className="label mb-1 px-1 text-stamp">{t("onStageNow")}</p><ol>{row(live, true)}</ol></section>}
      <div className="sticky top-0 z-20 -mx-1 space-y-2 bg-paper/95 px-1 py-2 backdrop-blur">
        {slots.length > 8 && (
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("soloSearch")} type="search" enterKeyHint="search"
            className="h-12 w-full rounded-2xl border-2 border-ink/15 bg-white px-4 text-base" />
        )}
        <div className="flex items-center justify-between gap-2 px-1 text-sm">
          <b>{t("subSolo", { done, n: slots.length })}</b>
          <label className="flex items-center gap-2 font-bold"><input type="checkbox" checked={todo} onChange={(e) => setTodo(e.target.checked)} className="h-5 w-5 accent-ink" />{t("soloToScore")}</label>
        </div>
      </div>
      <ol className="space-y-2">{shown.map((b) => row(b))}</ol>
      {shown.length === 0 && <p className="px-1 text-ink/60">{t("soloNone")}</p>}
      {ties.length > 0 && (
        <section>
          <p className="label mb-1 mt-3 px-1 text-ink/55">{t("tiebreak")}</p>
          <ol className="space-y-2">
            {ties.map((b) => (
              <li key={b.id}>
                <button onClick={() => onOpen(b)} className={`flex min-h-16 w-full items-center gap-3 rounded-2xl px-4 py-3 text-left active:bg-kj ${b.status === "live" ? "bg-white ring-2 ring-stamp" : "bg-white"}`}>
                  <b className="min-w-0 flex-1 truncate">{matchup(board, b)}</b>
                  {b.status === "live" ? <Pill tone="live">{t("liveVote")}</Pill> : b.status === "done" ? <Pill>{t("done")}</Pill> : <Pill>{t("upcoming")}</Pill>}
                  <span className="text-xl">›</span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}
      <p className="px-1 text-xs text-ink/50">{cat.name}</p>
    </>
  );
}

/** A bracket battle or tie-break that isn't on stage: votes only open while it is live. */
function BattleWaiting({ battle, data, t }: { battle: Battle; data: JudgeData; t: T }) {
  const { board } = data;
  const mine = data.votes.filter((v) => v.battle_id === battle.id).sort((a, b) => b.vote_round - a.vote_round)[0];
  const said = mine ? (mine.pick === "tie" ? t("extraRound") : entryName(board, mine.pick === "a" ? battle.a_entry : battle.b_entry)) : null;
  return (
    <div className="rounded-3xl bg-ink p-5 text-paper">
      <p className="display text-4xl leading-tight">{entryName(board, battle.a_entry)} <span className="text-paper/40">vs</span> {entryName(board, battle.b_entry)}</p>
      {battle.status === "done" ? (
        <p className="mt-3 text-lg">{t("winner", { name: "" })}<b className="text-kj">{entryName(board, battle.winner_entry)}</b>{battle.walkover ? t("walkover") : ""}{said ? <span className="block text-sm text-paper/60">{t("yourVote", { v: said })}</span> : null}</p>
      ) : (
        <p className="mt-3 text-paper/70">{t("waitingNotLive")}</p>
      )}
    </div>
  );
}

function MyOrder({ data, slug, name, t }: { data: JudgeData; slug: string; name: string; t: T }) {
  const ids = [...new Set(data.board.battles.filter((b) => b.kind === "prelim" && b.category === slug).flatMap(dancersOf))];
  const mine = data.scores.filter((s) => ids.includes(s.entry_id));
  if (!mine.length) return null;
  const ranked = rankPrelims([...new Set(mine.map((s) => s.entry_id))], mine);
  return (
    <details className="rounded-3xl bg-white p-4">
      <summary className="flex cursor-pointer list-none items-center justify-between">
        <span><span className="display text-2xl">{t("yourOrder", { cat: name })}</span><span className="block text-xs text-ink/55">{t("yourOrderSub", { n: mine.length, of: ids.length })}</span></span>
        <span className="text-xl">▾</span>
      </summary>
      <ol className="mt-2 text-sm">
        {ranked.map((r) => <li key={r.entry} className="flex justify-between border-t border-ink/10 py-2"><span><b>{r.rank}.</b> {entryName(data.board, r.entry)}</span><b>{r.total}</b></li>)}
      </ol>
    </details>
  );
}

/** "Saved on this phone · sends when there's signal" or why the server refused it. */
function SaveState({ ctx, table, id }: { ctx: Ctx; table: OutTable; id: string }) {
  const s = ctx.save.state(table, id);
  if (!s) return null;
  return s.kind === "queued"
    ? <p className="flex items-center gap-2 px-1 text-xs font-bold text-ink/60"><span className="h-2 w-2 animate-pulse rounded-full bg-gold ring-1 ring-ink/40" />{ctx.t("savedPhone")}</p>
    : <p className="px-1 text-xs font-bold text-stamp">{ctx.t("notSent", { why: s.why ?? "" })}</p>;
}

/** Average / lowest / highest of this judge's own totals in the category, so they stay consistent. */
function Consistency({ ctx, cat, totals }: { ctx: Ctx; cat: string; totals: number[] }) {
  if (totals.length < 2) return null;
  const avg = totals.reduce((a, b) => a + b, 0) / totals.length;
  const r = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
  return (
    <p className="rounded-2xl bg-white/60 px-4 py-2 text-xs text-ink/70" title={ctx.t("consistencyHint")}>
      {ctx.t("consistency", { cat, avg: r(avg), min: r(Math.min(...totals)), max: r(Math.max(...totals)), n: totals.length })}
    </p>
  );
}

/** One private line per dancer, for the judge and the team. */
function NoteBox({ ctx, entry }: { ctx: Ctx; entry: number }) {
  const saved = ctx.data.notes.find((n) => n.entry_id === entry)?.note ?? "";
  const [text, setText] = useState(saved);
  const [open, setOpen] = useState(!!saved);
  const t = ctx.t;
  const changed = text.trim() !== saved;
  if (!open) return <button onClick={() => setOpen(true)} className="px-1 text-sm font-bold text-ink/60 underline">✎ {t("noteLabel")}</button>;
  return (
    <section className="rounded-3xl bg-white p-3">
      <label className="block">
        <span className="block px-1 text-sm font-bold">{t("noteLabel")}</span>
        <span className="mb-1 block px-1 text-xs text-ink/55">{t("noteHint")}</span>
        <textarea value={text} maxLength={500} rows={2} onChange={(e) => setText(e.target.value)} placeholder={t("notePlaceholder")}
          className="w-full rounded-xl border-2 border-ink/15 px-3 py-2 text-base" />
      </label>
      <div className="mt-1 flex items-center justify-between gap-2">
        <SaveState ctx={ctx} table="kj_judge_notes" id={String(entry)} />
        <button disabled={!changed} onClick={() => { buzz(); ctx.save.put("kj_judge_notes", String(entry), { entry_id: entry, judge_id: ctx.uid, note: text.trim() }); }}
          className="ml-auto rounded-full bg-ink px-4 py-2 text-sm font-bold text-paper disabled:bg-ink/10 disabled:text-ink/50">
          {changed ? t("noteSave") : saved ? t("noteSaved") : t("noteSave")}
        </button>
      </div>
    </section>
  );
}

/** Prelim heat: pick a dancer, tap Mind, Body and Soul on big pads, save. Switches to the next unscored dancer after saving.
 *  A 3-way heat (odd number of dancers) has three tabs. */
function PrelimScorer({ heat, ctx, isLive = false, onSaved }: { heat: Battle; ctx: Ctx; isLive?: boolean; onSaved?: (name: string, total: number) => void }) {
  const { data, uid, t } = ctx;
  const { board } = data;
  const ids = dancersOf(heat);
  const savedFor = (id: number) => data.scores.find((s) => s.entry_id === id);
  const firstOpen = ids.find((id) => !savedFor(id)) ?? ids[0];
  const [who, setWho] = useState(firstOpen);
  const saved = savedFor(who);
  const [vals, setVals] = useState<Record<number, { mind: number; body: number; soul: number }>>(() =>
    Object.fromEntries(ids.map((id) => { const s = savedFor(id); return [id, { mind: s?.mind ?? 0, body: s?.body ?? 0, soul: s?.soul ?? 0 }]; })));
  const v = vals[who];
  const cat = board.cats.find((c) => c.slug === heat.category);
  const locked = cat?.phase !== "prelims";
  const complete = v.mind > 0 && v.body > 0 && v.soul > 0;
  const changed = !saved || saved.mind !== v.mind || saved.body !== v.body || saved.soul !== v.soul;
  const inCat = new Set(board.battles.filter((b) => b.category === heat.category && b.kind === "prelim").flatMap(dancersOf));
  const totals = data.scores.filter((s) => inCat.has(s.entry_id)).map((s) => s.mind + s.body + s.soul);

  const set = (k: "mind" | "body" | "soul", n: number) => { buzz(); setVals({ ...vals, [who]: { ...v, [k]: n } }); };
  const save = () => {
    ctx.save.put("kj_scores", String(who), { entry_id: who, judge_id: uid, battle_id: heat.id, ...v });
    buzz(30);
    if (onSaved) return onSaved(entryName(board, who), v.mind + v.body + v.soul);
    const other = ids.find((id) => id !== who && !savedFor(id));
    if (other) setWho(other);
  };

  return (
    <div className="space-y-3">
      {isLive && <p className="flex items-center gap-2 text-sm font-bold text-stamp"><span className="h-2.5 w-2.5 animate-pulse rounded-full bg-stamp" />{t("onStageNow")}</p>}
      <Consistency ctx={ctx} cat={cat?.name ?? ""} totals={totals} />

      {ids.length > 1 && (
        <div className={`grid gap-2 ${ids.length === 3 ? "grid-cols-3" : "grid-cols-2"}`} role="tablist">
          {ids.map((id) => {
            const s = savedFor(id);
            return (
              <button key={id} role="tab" aria-selected={who === id} onClick={() => { buzz(); setWho(id); }}
                className={`min-h-16 rounded-2xl px-3 py-2 text-left ${who === id ? "bg-ink text-paper" : "bg-white"}`}>
                <span className={`display block truncate ${ids.length === 3 ? "text-xl" : "text-2xl"}`}>{entryName(board, id)}</span>
                <span className={`text-xs font-bold ${s ? (who === id ? "text-kj" : "text-ink") : "opacity-60"}`}>{s ? t("savedN", { n: s.mind + s.body + s.soul }) : t("notScored")}</span>
              </button>
            );
          })}
        </div>
      )}
      {ids.length === 1 && <p className="display rounded-2xl bg-ink px-4 py-3 text-3xl text-paper">{entryName(board, who)}</p>}

      {locked && <Notice kind="err">{t("locked")}</Notice>}

      {(["mind", "body", "soul"] as const).map((k) => (
        <section key={k} className="rounded-3xl bg-white p-3">
          <div className="mb-2 flex items-baseline justify-between px-1">
            <p className="display text-2xl capitalize">{k}</p>
            <p className="display text-3xl">{v[k] || "–"}<span className="text-base text-ink/40">/10</span></p>
          </div>
          <div className="grid grid-cols-5 gap-2">
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
              <button key={n} disabled={locked} onClick={() => set(k, n)} aria-pressed={v[k] === n} aria-label={`${k} ${n}`}
                className={`h-14 rounded-xl text-xl font-black transition-transform active:scale-95 disabled:opacity-40 ${v[k] === n ? "bg-kj text-ink ring-2 ring-ink" : "bg-paper text-ink"}`}>{n}</button>
            ))}
          </div>
        </section>
      ))}
      <SaveState ctx={ctx} table="kj_scores" id={String(who)} />
      <NoteBox key={who} ctx={ctx} entry={who} />

      <div className="sticky bottom-20 z-30">
        <button disabled={locked || !complete || !changed} onClick={save}
          className="flex h-16 w-full items-center justify-between rounded-2xl bg-ink px-5 text-paper shadow-xl disabled:bg-ink/40">
          <span className="display text-3xl">{v.mind + v.body + v.soul}<span className="text-base text-paper/50">/30</span></span>
          <span className="text-lg font-black">{!complete ? t("tapAllThree") : saved && !changed ? t("savedOk") : saved ? t("updateScore") : t("saveName", { name: entryName(board, who) })}</span>
        </button>
      </div>
    </div>
  );
}

type Sheet = Record<ShowcaseCriterion, number> & { props: number; over_seconds: number; bad_words: number; crashes: number };
const blankSheet = (): Sheet => ({ performance: 0, technique: 0, choreography: 0, creativity: 0, presentation: 0, props: 0, over_seconds: 0, bad_words: 0, crashes: 0 });
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** Showcase score sheet: five criteria on 1–20 pads, then deduction counters, then save. */
function ShowcaseScorer({ slot, ctx, isLive = false }: { slot: Battle; ctx: Ctx; isLive?: boolean }) {
  const { data, uid, t, lang } = ctx;
  const { board } = data;
  const id = slot.a_entry!;
  const saved = data.sheets.find((s) => s.entry_id === id);
  const [v, setV] = useState<Sheet>(() => (saved ? { ...blankSheet(), ...Object.fromEntries(Object.keys(blankSheet()).map((k) => [k, saved[k as keyof Sheet]])) } : blankSheet()));
  const cat = board.cats.find((c) => c.slug === slot.category);
  const locked = cat?.phase !== "showcase";
  const complete = SHOWCASE_CRITERIA.every((k) => v[k] > 0);
  const changed = !saved || (Object.keys(v) as (keyof Sheet)[]).some((k) => saved[k] !== v[k]);
  const total = showcaseTotal(v);
  const ded = showcaseDeduction(v);
  const final = Math.max(0, total - ded);
  const inCat = new Set(board.battles.filter((b) => b.category === slot.category && b.kind === "showcase").map((b) => b.a_entry));
  const totals = data.sheets.filter((s) => inCat.has(s.entry_id)).map(showcaseFinal);

  const set = (k: keyof Sheet, n: number) => { buzz(); setV({ ...v, [k]: n }); };
  const save = () => { ctx.save.put("kj_showcase_scores", String(id), { entry_id: id, judge_id: uid, battle_id: slot.id, ...v }); buzz(30); };

  return (
    <div className="space-y-3">
      {isLive && <p className="flex items-center gap-2 text-sm font-bold text-stamp"><span className="h-2.5 w-2.5 animate-pulse rounded-full bg-stamp" />{t("onStageNow")}</p>}
      <p className="display rounded-2xl bg-ink px-4 py-3 text-3xl text-paper">{entryName(board, id)}{saved && <span className="block text-xs font-bold text-kj">{t("savedN", { n: fmt(showcaseFinal(saved)) })}</span>}</p>
      <Consistency ctx={ctx} cat={cat?.name ?? ""} totals={totals} />
      {locked && <Notice kind="err">{t("locked")}</Notice>}

      {SHOWCASE_CRITERIA.map((k) => (
        <section key={k} className="rounded-3xl bg-white p-3">
          <div className="mb-1 flex items-baseline justify-between gap-2 px-1">
            <p className="display text-2xl">{SHOWCASE_LABELS[k].name}</p>
            <p className="display shrink-0 text-3xl">{v[k] || "–"}<span className="text-base text-ink/40">/{SHOWCASE_MAX}</span></p>
          </div>
          <p className="mb-2 px-1 text-xs text-ink/55">{lang === "id" ? SHOWCASE_HINT_ID[k] : SHOWCASE_LABELS[k].hint}</p>
          <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-10">
            {Array.from({ length: SHOWCASE_MAX }, (_, i) => i + 1).map((n) => (
              <button key={n} disabled={locked} onClick={() => set(k, n)} aria-pressed={v[k] === n} aria-label={`${SHOWCASE_LABELS[k].name} ${n}`}
                className={`h-12 rounded-xl text-lg font-black transition-transform active:scale-95 disabled:opacity-40 ${v[k] === n ? "bg-kj text-ink ring-2 ring-ink" : "bg-paper text-ink"}`}>{n}</button>
            ))}
          </div>
        </section>
      ))}

      <section className="rounded-3xl bg-white p-3">
        <p className="display px-1 text-2xl">{t("deductions")}</p>
        <p className="mb-2 px-1 text-xs text-ink/55">{t("deductionsHint")}</p>
        <ul className="divide-y divide-ink/10">
          {SHOWCASE_DEDUCTIONS.map((x) => {
            const label = lang === "id" ? DEDUCTION_ID[x.key] : x;
            return (
              <li key={x.key} className="flex items-center gap-2 py-2">
                <span className="min-w-0 flex-1 px-1"><b className="block">{label.name}</b><span className="text-xs text-ink/55">{label.rule}</span></span>
                <button disabled={locked || v[x.key] <= 0} onClick={() => set(x.key, v[x.key] - 1)} className="h-12 w-12 rounded-xl bg-paper text-2xl font-black disabled:opacity-30" aria-label={t("less", { x: label.name })}>−</button>
                <input type="number" inputMode="numeric" min={0} max={x.max} value={v[x.key]} disabled={locked} aria-label={label.name}
                  onChange={(e) => set(x.key, Math.max(0, Math.min(x.max, Math.floor(Number(e.target.value) || 0))))}
                  className="h-12 w-16 rounded-xl border-2 border-ink/15 text-center text-xl font-black" />
                <button disabled={locked || v[x.key] >= x.max} onClick={() => set(x.key, v[x.key] + 1)} className="h-12 w-12 rounded-xl bg-paper text-2xl font-black disabled:opacity-30" aria-label={t("more", { x: label.name })}>+</button>
              </li>
            );
          })}
        </ul>
      </section>
      <SaveState ctx={ctx} table="kj_showcase_scores" id={String(id)} />
      <NoteBox ctx={ctx} entry={id} />

      <div className="sticky bottom-20 z-30">
        <button disabled={locked || !complete || !changed} onClick={save}
          className="flex h-16 w-full items-center justify-between rounded-2xl bg-ink px-5 text-paper shadow-xl disabled:bg-ink/40">
          <span className="text-left">
            <span className="display text-3xl">{fmt(final)}<span className="text-base text-paper/50">/100</span></span>
            {ded > 0 && <span className="block text-xs text-paper/60">{total} − {fmt(ded)}</span>}
          </span>
          <span className="text-lg font-black">{!complete ? t("scoreAllFive") : saved && !changed ? t("savedOk") : saved ? t("updateScore") : t("saveScore")}</span>
        </button>
      </div>
    </div>
  );
}

/** Battle vote: two huge buttons and an extra-round button between them. Bracket battles and tie-breaks. */
function VotePad({ battle, ctx }: { battle: Battle; ctx: Ctx }) {
  const { data, uid, t } = ctx;
  const { board } = data;
  const cat = board.cats.find((c) => c.slug === battle.category);
  const shown = data.votes.find((v) => v.battle_id === battle.id && v.vote_round === battle.vote_round)?.pick;
  const key = `${battle.id}:${battle.vote_round}`;
  const vote = (pick: "a" | "b" | "tie") => {
    buzz(25);
    ctx.save.put("kj_votes", key, { battle_id: battle.id, judge_id: uid, vote_round: battle.vote_round, pick });
  };
  const title = `${cat?.name ?? ""} · ${itemLabel(t, cat, battle)}`;
  const side = (pick: "a" | "b", id: number | null) => (
    <button onClick={() => vote(pick)} aria-pressed={shown === pick}
      className={`relative flex min-h-[26vh] w-full flex-col justify-end rounded-3xl p-5 text-left transition-transform active:scale-[.98] ${shown === pick ? "bg-kj text-ink" : "bg-ink text-paper"}`}>
      {shown === pick && <span className="absolute right-4 top-4 rounded-full bg-ink px-3 py-1 text-sm font-black text-kj">{t("yourVoteBadge")}</span>}
      <span className="display break-words text-[clamp(2.4rem,11vw,4.5rem)] leading-none">{entryName(board, id)}</span>
    </button>
  );
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Pill tone="live">{t("live")}</Pill>
        <p className="text-right text-sm font-semibold text-ink/60">{title}{battle.vote_round > 1 ? t("extraN", { n: battle.vote_round - 1 }) : ""}</p>
      </div>
      {battle.kind === "tiebreak" && <p className="rounded-2xl bg-white px-4 py-2 text-sm font-bold">{t("tiebreakLead")}</p>}
      {judgesDecide(cat) && <p className="rounded-2xl bg-white px-4 py-2 text-sm">{t("autoLead")}</p>}
      {battle.vote_round > 1 && <p className="rounded-2xl bg-gold px-4 py-2 text-center font-black">{t("extraVoteAgain")}</p>}
      {side("a", battle.a_entry)}
      <button onClick={() => vote("tie")} aria-pressed={shown === "tie"}
        className={`h-16 w-full rounded-2xl text-lg font-black ${shown === "tie" ? "bg-gold text-ink" : "bg-white text-ink"}`}>
        {shown === "tie" ? t("extraChosen") : t("tooClose")}
      </button>
      {side("b", battle.b_entry)}
      <p className="pt-1 text-center text-sm text-ink/60">{shown ? t(judgesDecide(cat) ? "voteSentAuto" : "voteSent") : t("votePrivate")}</p>
      <SaveState ctx={ctx} table="kj_votes" id={key} />
      {ctx.practice && shown && <p className="rounded-2xl bg-white px-4 py-2 text-center text-sm">{t("practiceVoteNote")}</p>}
    </div>
  );
}

function Rules({ t, lang }: { t: T; lang: Lang }) {
  return (
    <Card title={t("howJudging")}>
      <dl>
        {RULES[lang].map(([k, v]) => (
          <div key={k} className="grid gap-1 border-t border-ink/10 py-3 sm:grid-cols-[9rem_1fr]">
            <dt className="display text-xl">{k}</dt>
            <dd className="text-ink/80">{v}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

// ---------------- Practice ----------------

/** A made-up event to try the judge screen on: two prelim heats (the second a 3-way), solo prelims, a live battle and a showcase crew. */
function practiceData(uid: string, lang: Lang): JudgeData {
  const id = lang === "id";
  const base = { rule: "open", team: false, smoke: false, registration_open: false, smoke_qualifiers: 0, smoke_target: 7, age_ref_date: "2027-07-26", results_published: false } as const;
  const cats: Category[] = [
    { ...base, slug: "practice-prelims", name: id ? "Latihan · Prelim" : "Practice · Prelims", sort: 1, format: "prelims_bracket", phase: "prelims", bracket_size: 4 },
    { ...base, slug: "practice-solo", name: id ? "Latihan · Prelim solo" : "Practice · Solo prelims", sort: 1.5, format: "prelims_bracket", phase: "prelims", bracket_size: 4 },
    { ...base, slug: "practice-battle", name: id ? "Latihan · Battle" : "Practice · Battle", sort: 2, format: "bracket", phase: "bracket", bracket_size: 4 },
    { ...base, slug: "practice-showcase", name: id ? "Latihan · Showcase" : "Practice · Showcase", sort: 3, format: "showcase", phase: "showcase", bracket_size: 4 },
  ];
  const people: [number, string, string, string][] = [
    [1, "practice-prelims", "Bboy Kilat", "Semarang"], [2, "practice-prelims", "Bgirl Ratu", "Solo"], [3, "practice-prelims", "Bboy Ucup", "Jogja"], [4, "practice-prelims", "Bgirl Sari", "Jakarta"], [8, "practice-prelims", "Bboy Dimas", "Medan"],
    [5, "practice-battle", "Bboy Jaka", "Bandung"], [6, "practice-battle", "Bboy Bimo", "Malang"], [7, "practice-showcase", "Gendhis Crew", "Surabaya"],
    [11, "practice-solo", "Bgirl Wulan", "Bali"], [12, "practice-solo", "Bboy Arya", "Makassar"], [13, "practice-solo", "Bboy Tegar", "Bogor"], [14, "practice-solo", "Bgirl Nina", "Padang"],
  ];
  const entries = new Map<number, PublicEntry>(people.map(([n, category, label, city]) => [n, { id: n, category, seed: null, status: "active", invited: false, label, code: `KJ-90${n}0`, crew: "", city, country: "ID" }]));
  const battle = (n: number, category: string, kind: Battle["kind"], slot: number, a: number, b: number | null, status: Battle["status"] = "pending", c: number | null = null): Battle =>
    ({ id: -n, category, kind, round: 1, slot, a_entry: a, b_entry: b, c_entry: c, winner_entry: null, status, walkover: false, vote_round: 1, decided_at: null });
  return {
    board: {
      cats,
      battles: [
        battle(1, "practice-prelims", "prelim", 1, 1, 2), battle(2, "practice-prelims", "prelim", 2, 3, 4, "pending", 8),
        battle(3, "practice-battle", "bracket", 0, 5, 6, "live"),
        battle(4, "practice-showcase", "showcase", 1, 7, null),
        battle(5, "practice-solo", "prelim", 1, 11, null), battle(6, "practice-solo", "prelim", 2, 12, null), battle(7, "practice-solo", "prelim", 3, 13, null), battle(8, "practice-solo", "prelim", 4, 14, null),
      ],
      entries, smoke: new Map(), panels: new Map(cats.map((c) => [c.slug, [uid]])), screen: SCREEN_DEFAULT,
    },
    votes: [], scores: [], sheets: [], notes: [], preview: false, uid,
  };
}
