"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { sb } from "@/components/admin/supabase";
import { fromPanel, tally, type Pick, type ShowcaseCriterion, type ShowcaseSheet } from "@/lib/tournament";
import { boardFromJson, loadBoardWith, type Board } from "@/lib/board";

export { sb };

export type Role = "spectator" | "participant" | "judge" | "mc" | "team";
export type Phase = "setup" | "prelims" | "bracket" | "smoke" | "showcase" | "finished";

export type Profile = {
  id: string; email: string | null; role: Role; code: string; name: string; stage_name: string; crew: string; city: string;
  country: string; birth_date: string | null; gender: "f" | "m" | "x" | null; phone: string; instagram: string;
  guardian_name: string; lang: "en" | "id"; pass_token: string; checked_in_at: string | null;
};
export type Format = "smoke" | "prelims_bracket" | "bracket" | "showcase";
export type Category = {
  slug: string; name: string; sort: number; rule: "open" | "bgirl" | "u12" | "o35"; team: boolean; smoke: boolean; format?: Format;
  registration_open: boolean; phase: Phase; bracket_size: number; smoke_qualifiers: number; smoke_target: number;
  age_ref_date: string; results_published: boolean; podium?: number[];
  /** Keep dancers from the same crew apart in the first bracket round. */
  separate_crews?: boolean;
  /** Who confirms knockout results: the team after the votes (default), or the panel majority by itself. */
  decide_by?: DecideBy;
};
export type DecideBy = "team" | "judges";
/** Judges' majority confirms bracket / tie-break results by itself (needs the judges-decide migration). */
export const judgesDecide = (c: Category | undefined) => c?.decide_by === "judges";
export type Entry = {
  id: number; category: string; dancer_id: string | null; partner_id: string | null; partner_status: "pending" | "accepted" | "declined" | null;
  guest_name: string | null; invited: boolean; team_name: string; seed: number | null; status: "active" | "withdrawn" | "disqualified"; created_at: string;
  /** Secret for the partner invite link (/dashboard?join=…). Missing before the event-day migration. */
  join_token?: string;
  /** Walk-ins and invited dancers without an account (no dancer_id): paid at the door, not yet, or free. */
  guest_pay_status?: GuestPay; guest_pay_method?: string; guest_pay_amount?: string; guest_pay_note?: string; guest_pay_at?: string | null; guest_pay_by?: string | null;
};
export type GuestPay = "paid" | "unpaid" | "waived";
export type PublicEntry = { id: number; category: string; seed: number | null; status: string; invited: boolean; label: string; code: string | null; crew: string; city: string; country: string };
export type Battle = {
  id: number; category: string; kind: BattleKind; round: number; slot: number; a_entry: number | null; b_entry: number | null;
  winner_entry: number | null; status: "pending" | "live" | "done"; walkover: boolean; vote_round: number; decided_at: string | null;
  /** Third dancer of a 3-way prelim heat (odd number of dancers). Missing before the three-way-heats migration. */
  c_entry?: number | null;
};
/** prelim = scored heat, bracket = voted battle, smoke = team-called exchange, showcase = scored
 *  performance, tiebreak = voted battle that settles a prelim tie on the cut line. */
export type BattleKind = "prelim" | "bracket" | "smoke" | "showcase" | "tiebreak";
export type SmokeRow = { category: string; lineup: number[]; on_floor: number | null; queue: number[]; points: Record<string, number>; champion: number | null; started_at: string | null };
export type Payment = { dancer_id: string; status: "pending" | "paid" | "rejected"; method: string; amount: string; reference: string; proof_path: string | null; note: string; submitted_at: string; verified_at: string | null; verified_by: string | null };
export type Vote = { battle_id: number; judge_id: string; vote_round: number; pick: Pick };
export type ShowcaseRow = ShowcaseSheet & { battle_id: number | null };
export type ScoreRow = { entry_id: number; judge_id: string; battle_id: number | null; mind: number; body: number; soul: number };
export type NoteRow = { entry_id: number; judge_id: string; note: string };

export const errMsg = (e: unknown) => (e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e));

/** Throw on Supabase errors so callers can use try/catch. */
export async function must<T>(q: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data;
}

/** Re-run `load` whenever one of `tables` changes (Supabase Realtime), with a slow poll as a fallback. */
export function useLive<T>(load: () => Promise<T>, tables: string[], pollMs = 15000) {
  // tables = [] means polling only (no Realtime connection), e.g. for the public live page.
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const loadRef = useRef(load);
  useEffect(() => { loadRef.current = load; });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reload = useCallback(async () => {
    try { setData(await loadRef.current()); setError(""); } catch (e) { setError(errMsg(e)); }
  }, []);

  const key = tables.join(",");
  useEffect(() => {
    const first = setTimeout(reload, 0);
    const soon = () => { if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(reload, 250); };
    const ch = key ? sb().channel(`kj-live-${key}-${Math.random().toString(36).slice(2)}`) : null;
    if (ch) {
      for (const t of key.split(",")) ch.on("postgres_changes", { event: "*", schema: "public", table: t }, soon);
      ch.subscribe();
    }
    const poll = setInterval(reload, pollMs);
    const onFocus = () => reload();
    window.addEventListener("focus", onFocus);
    return () => { clearTimeout(first); clearInterval(poll); window.removeEventListener("focus", onFocus); if (ch) sb().removeChannel(ch); };
  }, [key, pollMs, reload]);

  return { data, error, reload };
}

export type { Board } from "@/lib/board";

/** Everything the live views need: categories, battles, entry names, smoke boards and judge panels. */
export const loadBoard = (): Promise<Board> => loadBoardWith(sb());

/** The public board from the cached /api/board endpoint: no Supabase connection per viewer. */
export async function loadPublicBoard(): Promise<Board> {
  const res = await fetch("/api/board", { cache: "no-store" });
  if (!res.ok) throw new Error(`Live board unavailable (${res.status})`);
  return boardFromJson(await res.json());
}
export const BOARD_TABLES = ["kj_battles", "kj_smoke", "kj_categories", "kj_entries", "kj_category_judges"];

export type PanelSeat = { category: string; judge_id: string };

/** The judges on a category's panel. 7 to Smoke never has one: the team decides each exchange. */
export const panelOf = (b: Board, slug: string): string[] => b.panels.get(slug) ?? [];

/** Does this category need a judge panel? Only formats with prelim scores or bracket votes do. */
export const needsPanel = (c: Category) => formatOf(c) !== "smoke";

export const entryName = (b: Board | null, id: number | null | undefined) => (id == null ? "TBA" : b?.entries.get(id)?.label ?? `#${id}`);

/** Where each kind of battle falls in a category's running order (tie-breaks come right after prelims). */
export const KIND_ORDER: Record<BattleKind, number> = { prelim: 0, tiebreak: 1, bracket: 2, smoke: 3, showcase: 4 };

/** Order battles the way they are called: by category order, prelims → bracket → smoke, then round and slot. */
export function runOrder(b: Board): Battle[] {
  const sort = new Map(b.cats.map((c) => [c.slug, c.sort]));
  return [...b.battles].sort((x, y) => (sort.get(x.category) ?? 0) - (sort.get(y.category) ?? 0) || KIND_ORDER[x.kind] - KIND_ORDER[y.kind] || x.round - y.round || x.slot - y.slot);
}

/** Vote count for the battle's current round. Only judges on the panel count; the majority is of the panel. */
export function tallyFor(votes: Vote[], battle: Battle, panel: string[]) {
  const picks = fromPanel(votes.filter((v) => v.battle_id === battle.id && v.vote_round === battle.vote_round), panel).map((v) => v.pick);
  return tally(picks, Math.max(panel.length, 1));
}

/** The category's format (falls back to the old `smoke` flag if the format migration isn't applied yet). */
export const formatOf = (c: Category): Format => c.format ?? (c.smoke ? "smoke" : "prelims_bracket");

export const FORMATS: Record<Format, { name: string; short: string; about: string; steps: string[] }> = {
  smoke: { name: "7 to Smoke", short: "7 to Smoke", about: "No prelims and no judge panel. Every confirmed dancer goes straight into the line; the team taps the winner of each exchange. Winner stays on the floor and takes a point; first to 7 is King.", steps: ["Entries", "7 to Smoke", "Champion"] },
  prelims_bracket: { name: "Prelims → Bracket", short: "Prelims + Bracket", about: "The category's judge panel scores every dancer in prelim heats (Mind, Body, Soul). The best go into a seeded Top 16/8/4 bracket decided by the panel's votes.", steps: ["Entries", "Prelims", "Bracket", "Champion"] },
  showcase: { name: "Showcase", short: "Showcase", about: "Dance competition. Each crew performs once; the judge panel scores Performance, Technique, Choreography, Creativity and Presentation (1–20 each, max 100) minus deductions. Highest average wins.", steps: ["Entries", "Showcase", "Results"] },
  bracket: { name: "Bracket only", short: "Bracket", about: "No prelims. Dancers are drawn at random into a bracket; every battle is decided by the panel's votes.", steps: ["Entries", "Bracket", "Champion"] },
};

export const RULES: Record<Category["rule"], string> = { open: "Open to everyone", bgirl: "Bgirls only", u12: "Kids under 12 (guardian needed)", o35: "35 and over" };

export const PHASES: Record<Phase, string> = { setup: "Registration", prelims: "Prelims", bracket: "Bracket", smoke: "7 to Smoke", showcase: "Showcase", finished: "Finished" };

/** A stage slot with one dancer or crew: a prelim heat for a solo, or a showcase performance. */
export const isSolo = (b: Battle) => !b.b_entry && (b.kind === "prelim" || b.kind === "showcase");

/** Everyone in a battle, in order: two dancers, three in a 3-way prelim heat, one in a solo / showcase slot. */
export const dancersOf = (b: Battle): number[] => [b.a_entry, b.b_entry, b.c_entry ?? null].filter((x): x is number => x != null);

/** Solo prelims (showcase style): every prelim slot of the category holds one dancer, who performs alone.
 *  Judges get a name list instead of heats. A heats draw never makes a one-dancer heat (an odd dancer joins a 3-way). */
export const soloPrelims = (board: Board | null, slug: string) => {
  const p = (board?.battles ?? []).filter((b) => b.category === slug && b.kind === "prelim");
  return p.length > 0 && p.every((b) => !b.b_entry);
};

/** A 3-way prelim heat (odd number of dancers in the category). */
export const isThreeWay = (b: Battle) => b.kind === "prelim" && dancersOf(b).length === 3;

/** "Kilat vs Ratu" / "Kilat vs Ratu vs Ucup" / "Kilat" for a solo slot. */
export const matchup = (board: Board | null, b: Battle) => dancersOf(b).map((id) => entryName(board, id)).join(" vs ");

/** The five showcase criteria with the form's sub-criteria as a reminder for the judges. */
export const SHOWCASE_LABELS: Record<ShowcaseCriterion, { name: string; hint: string }> = {
  performance: { name: "Performance", hint: "Expression, energy, stage presence, sync & cohesion, execution" },
  technique: { name: "Technique", hint: "Dynamics, musicality & timing, foundations" },
  choreography: { name: "Choreography", hint: "Originality, concept, use of space & transitions, storytelling" },
  creativity: { name: "Creativity", hint: "Music selection, theme, choreographic complexity" },
  presentation: { name: "Presentation", hint: "Staging & blocking, costume / hair / make-up, theme, attitude, aesthetic" },
};

/** The deductions each judge counts, as on the FDBI form. */
export const SHOWCASE_DEDUCTIONS = [
  { key: "props", name: "Illegal props", rule: "−1 each, max −5", max: 20 },
  { key: "over_seconds", name: "Music over time", rule: "−0.5 per second", max: 600 },
  { key: "bad_words", name: "Offensive words / SARA", rule: "−0.5 per word", max: 100 },
  { key: "crashes", name: "Sync errors / crashes", rule: "−0.5 each", max: 100 },
] as const;
