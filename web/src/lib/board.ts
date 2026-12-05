// The live board (categories, battles, entry names, 7 to Smoke boards, judge panels), loaded with
// any Supabase client. The dashboards use the signed-in browser client; /api/board uses an
// anonymous server client and caches the result so spectators don't each hold a connection.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Battle, Category, PanelSeat, PublicEntry, SmokeRow } from "@/components/me/data";

export type Board = {
  cats: Category[];
  battles: Battle[];
  entries: Map<number, PublicEntry>;
  smoke: Map<string, SmokeRow>;
  /** Judge ids on each category's panel (accounts that still have the judge role). Crew only. */
  panels: Map<string, string[]>;
  /** What the projector shows, set by the team. Defaults when the screen migration isn't applied yet. */
  screen: ScreenSettings;
};

export type ScreenView = "auto" | "stage" | "board" | "logo";
export type ScreenSettings = { cats: string[]; view: ScreenView; theme: "light" | "dark" };
export const SCREEN_DEFAULT: ScreenSettings = { cats: [], view: "auto", theme: "light" };

/** Plain-JSON form of a Board (Maps become arrays of pairs). */
export type BoardJson = {
  cats: Category[];
  battles: Battle[];
  entries: [number, PublicEntry][];
  smoke: [string, SmokeRow][];
  panels: [string, string[]][];
  screen?: ScreenSettings;
};

async function must<T>(q: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data;
}

export async function loadBoardWith(db: SupabaseClient): Promise<Board> {
  const [cats, battles, entries, smoke, seats, judges, screen] = await Promise.all([
    must(db.from("kj_categories").select("*").order("sort")),
    must(db.from("kj_battles").select("*").order("id")),
    must(db.from("kj_public_entries").select("*")),
    must(db.from("kj_smoke").select("*")),
    // Panels are crew-only; for anyone else these come back empty. Before the panels migration the table is missing: treat as empty.
    db.from("kj_category_judges").select("category, judge_id"),
    db.from("kj_people").select("id").eq("role", "judge"),
    // Projector settings (judges-decide-and-screen migration). Missing table = defaults.
    db.from("kj_screen").select("cats, view, theme").eq("id", 1).maybeSingle(),
  ]);
  const isJudge = new Set(((judges.data ?? []) as { id: string }[]).map((j) => j.id));
  const panels = new Map<string, string[]>();
  for (const s of (seats.data ?? []) as PanelSeat[]) {
    if (!isJudge.has(s.judge_id)) continue;
    panels.set(s.category, [...(panels.get(s.category) ?? []), s.judge_id]);
  }
  return {
    cats: cats as Category[],
    battles: battles as Battle[],
    entries: new Map((entries as PublicEntry[]).map((e) => [e.id, e])),
    smoke: new Map((smoke as SmokeRow[]).map((s) => [s.category, s])),
    panels,
    screen: { ...SCREEN_DEFAULT, ...((screen.data ?? {}) as Partial<ScreenSettings>) },
  };
}

export const boardToJson = (b: Board): BoardJson => ({
  cats: b.cats, battles: b.battles, entries: [...b.entries], smoke: [...b.smoke], panels: [...b.panels], screen: b.screen,
});

export const boardFromJson = (j: BoardJson): Board => ({
  cats: j.cats, battles: j.battles, entries: new Map(j.entries), smoke: new Map(j.smoke), panels: new Map(j.panels), screen: j.screen ?? SCREEN_DEFAULT,
});
