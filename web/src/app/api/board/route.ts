// Public live board for /live and the projector screen. Every viewer polls this URL; the CDN
// keeps one copy for a couple of seconds, so Supabase sees a handful of requests per second no
// matter how many people are watching (and no Realtime connection per spectator).
import { createClient } from "@supabase/supabase-js";
import { boardToJson, loadBoardWith } from "@/lib/board";
import { SUPABASE_KEY, SUPABASE_URL } from "@/lib/supabase-env";

export const dynamic = "force-dynamic";

const db = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

export async function GET() {
  try {
    const board = await loadBoardWith(db);
    // Judge panels are crew-only; the anonymous client gets none, but never send them anyway.
    board.panels = new Map();
    return Response.json(boardToJson(board), {
      headers: { "Cache-Control": "public, max-age=0, s-maxage=2, stale-while-revalidate=10" },
    });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
