"use client";

import { useEffect, useState } from "react";
import { sb } from "@/components/admin/supabase";

// Partner invite links: /dashboard?join=<token>. The token is kept in this browser until the
// invited dancer has signed in and finished their profile, then they tap Join.
const KEY = "kj-join";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Move ?join=… from the address bar into storage (so it survives the sign-in step). */
export function captureJoin() {
  try {
    const url = new URL(window.location.href);
    const token = url.searchParams.get("join");
    if (!token) return;
    if (UUID.test(token)) localStorage.setItem(KEY, token.toLowerCase());
    url.searchParams.delete("join");
    window.history.replaceState(null, "", url.toString());
  } catch {}
}

export const pendingJoin = (): string | null => { try { return localStorage.getItem(KEY); } catch { return null; } };
export const clearJoin = () => { try { localStorage.removeItem(KEY); } catch {} };

/** The link a captain sends to their partner. */
export const joinLink = (token: string) => `${window.location.origin}/dashboard?join=${token}`;

/** Open WhatsApp with a ready message (works on phones and WhatsApp Web). */
export const waLink = (text: string, phone = "") => `https://wa.me/${phone.replace(/\D/g, "").replace(/^0/, "62")}?text=${encodeURIComponent(text)}`;

export type JoinPreview = { category: string; category_name: string; captain: string; captain_code: string; full: boolean; open: boolean };

/** "Kilat invited you to 2vs2", for a pending invite token. */
export function useJoinPreview(token: string | null) {
  const [p, setP] = useState<JoinPreview | null>(null);
  useEffect(() => {
    if (!token) return;
    sb().rpc("kj_join_preview", { token }).then(({ data }) => setP((data as JoinPreview | null) ?? null));
  }, [token]);
  return token ? p : null;
}
