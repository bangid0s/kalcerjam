"use client";

// Offline-safe saving for judges. Every score, vote and note is written to this phone first
// (localStorage), then sent to Supabase. If the venue Wi-Fi drops, it stays queued and is retried
// every few seconds and as soon as the phone is back online. A save the database refuses (scores
// locked, battle no longer live) is kept and shown in red so the judge knows it didn't count.

import { useCallback, useEffect, useRef, useState } from "react";
import { sb } from "./data";

export type OutTable = "kj_scores" | "kj_showcase_scores" | "kj_votes" | "kj_judge_notes";
export type OutItem = { id: string; table: OutTable; row: Record<string, unknown>; at: number; tries: number; error?: string };

const storeKey = (uid: string) => `kj-outbox-${uid}`;
const read = (uid: string): OutItem[] => { try { return JSON.parse(localStorage.getItem(storeKey(uid)) ?? "[]") as OutItem[]; } catch { return []; } };
const write = (uid: string, items: OutItem[]) => { try { localStorage.setItem(storeKey(uid), JSON.stringify(items)); } catch {} };

/** No error code and a fetch-style message means the request never reached the server. */
function isNetwork(err: { message?: string; code?: string } | null | undefined) {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  const m = (err?.message ?? "").toLowerCase();
  return !err?.code && /fetch|network|load failed|timed? ?out|abort/.test(m);
}

/** One queue per judge account. `onSynced` runs after something was delivered (to reload). */
export function useOutbox(uid: string, enabled: boolean, onSynced: () => void) {
  const [items, setItems] = useState<OutItem[]>([]);
  const busy = useRef(false);
  const synced = useRef(onSynced);
  useEffect(() => { synced.current = onSynced; });

  const save = useCallback((next: OutItem[]) => { write(uid, next); setItems(next); }, [uid]);

  const flush = useCallback(async () => {
    if (!enabled || busy.current) return;
    busy.current = true;
    let delivered = false;
    try {
      for (const it of read(uid)) {
        if (it.error) continue;
        const { error } = await sb().from(it.table).upsert(it.row);
        const now = read(uid);
        if (!error) {
          // Only drop it if it wasn't replaced by a newer tap while sending.
          save(now.filter((x) => !(x.id === it.id && x.at === it.at)));
          delivered = true;
        } else if (isNetwork(error)) {
          save(now.map((x) => (x.id === it.id && x.at === it.at ? { ...x, tries: x.tries + 1 } : x)));
          break; // no signal: try the rest later
        } else {
          save(now.map((x) => (x.id === it.id && x.at === it.at ? { ...x, error: error.message } : x)));
        }
      }
    } finally {
      busy.current = false;
    }
    if (delivered) synced.current();
  }, [uid, enabled, save]);

  // Load what was left from last time and keep retrying while anything is waiting.
  useEffect(() => {
    if (!enabled) return;
    const first = setTimeout(() => { setItems(read(uid)); flush(); }, 0);
    const tick = setInterval(() => { if (read(uid).some((x) => !x.error)) flush(); }, 5000);
    const wake = () => flush();
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    return () => { clearTimeout(first); clearInterval(tick); window.removeEventListener("online", wake); document.removeEventListener("visibilitychange", wake); };
  }, [uid, enabled, flush]);

  /** Queue a row (replacing an unsent one with the same id) and try to send it now. */
  const put = useCallback((table: OutTable, id: string, row: Record<string, unknown>) => {
    const key = `${table}:${id}`;
    save([...read(uid).filter((x) => x.id !== key), { id: key, table, row, at: Date.now(), tries: 0 }]);
    void flush();
  }, [uid, save, flush]);

  const retry = useCallback(() => { save(read(uid).map((x) => ({ ...x, error: undefined }))); void flush(); }, [uid, save, flush]);
  const drop = useCallback((id: string) => save(read(uid).filter((x) => x.id !== id)), [uid, save]);

  return { items, put, retry, drop, flush };
}
