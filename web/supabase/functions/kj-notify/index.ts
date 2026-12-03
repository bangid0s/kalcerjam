// kj-notify: emails dancers when something changes that they would otherwise only see by
// opening the dashboard. Sends through Resend (https://resend.com, free tier is plenty).
//
// Secrets (Supabase → Edge Functions → Secrets):
//   RESEND_API_KEY   the Resend API key
//   KJ_MAIL_FROM     sender, e.g. "Kalcer Jam <hello@kalcerjam.site>" (domain verified in Resend)
//   KJ_SITE_URL      optional, defaults to https://kalcerjam.site
// Without RESEND_API_KEY the function answers { sent: false } and nothing breaks.
//
// POST { kind: "payment", dancer_id }   staff only: the dancer's payment was confirmed or rejected
// POST { kind: "invite", entry_id }     the captain (or staff): tell the invited partner
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const FROM = Deno.env.get("KJ_MAIL_FROM") ?? "";
const SITE = (Deno.env.get("KJ_SITE_URL") ?? "https://kalcerjam.site").replace(/\/$/, "");

type Lang = "en" | "id";
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

async function send(to: string, subject: string, lines: string[]) {
  if (!KEY || !FROM) return { sent: false, reason: "Email isn't set up (RESEND_API_KEY / KJ_MAIL_FROM)." };
  const html = `<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#111">${lines.map((l) => `<p>${l}</p>`).join("")}</div>`;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [to], subject, html }),
  });
  if (!res.ok) return { sent: false, reason: `Email service said ${res.status}: ${(await res.text()).slice(0, 200)}` };
  return { sent: true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "POST only" }, 405);

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: who } = await db.auth.getUser(token);
  const me = who?.user;
  if (!me?.email) return reply({ error: "Sign in first" }, 401);
  const [{ data: adm }, { data: myProfile }] = await Promise.all([
    db.from("kj_admins").select("email").eq("email", me.email.toLowerCase()).maybeSingle(),
    db.from("kj_profiles").select("role").eq("id", me.id).maybeSingle(),
  ]);
  const staff = !!adm || myProfile?.role === "team";

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply({ error: "Bad JSON" }, 400); }
  const link = `${SITE}/dashboard`;

  try {
    if (body.kind === "payment") {
      if (!staff) return reply({ error: "Staff only" }, 403);
      const id = String(body.dancer_id ?? "");
      const [{ data: pay }, { data: p }] = await Promise.all([
        db.from("kj_payments").select("status,note").eq("dancer_id", id).maybeSingle(),
        db.from("kj_profiles").select("email,lang,stage_name,code").eq("id", id).maybeSingle(),
      ]);
      if (!pay || !p?.email) return reply({ sent: false, reason: "No payment or email for this dancer." });
      const lang: Lang = p.lang === "id" ? "id" : "en";
      const name = esc(p.stage_name || p.code);
      if (pay.status === "paid") {
        return reply(await send(p.email, lang === "id" ? "Pembayaran dikonfirmasi — Kalcer Jam" : "Payment confirmed — Kalcer Jam", lang === "id"
          ? [`Halo ${name},`, "Pembayaranmu sudah dikonfirmasi. Kamu resmi terdaftar!", `QR pass-mu sudah terbuka di <a href="${link}">${link}</a>. Tunjukkan di pintu masuk saat hari H.`]
          : [`Hi ${name},`, "Your payment is confirmed. You're in!", `Your QR pass is ready at <a href="${link}">${link}</a>. Show it at the door on event day.`]));
      }
      if (pay.status === "rejected") {
        const why = pay.note ? esc(pay.note) : "";
        return reply(await send(p.email, lang === "id" ? "Pembayaran perlu dicek ulang — Kalcer Jam" : "Please check your payment — Kalcer Jam", lang === "id"
          ? [`Halo ${name},`, "Kami belum bisa mencocokkan pembayaranmu.", ...(why ? [`Catatan tim: ${why}`] : []), `Cek detailnya lalu kirim ulang di <a href="${link}">${link}</a>.`]
          : [`Hi ${name},`, "We couldn't match your payment yet.", ...(why ? [`Note from the team: ${why}`] : []), `Please check the details and send it again at <a href="${link}">${link}</a>.`]));
      }
      return reply({ sent: false, reason: "Payment is still pending." });
    }

    if (body.kind === "invite") {
      const { data: e } = await db.from("kj_entries").select("dancer_id,partner_id,partner_status,category").eq("id", Number(body.entry_id)).maybeSingle();
      if (!e?.partner_id || e.partner_status !== "pending") return reply({ sent: false, reason: "No pending invite." });
      if (!staff && e.dancer_id !== me.id) return reply({ error: "Not your team" }, 403);
      const [{ data: cap }, { data: mate }, { data: cat }] = await Promise.all([
        db.from("kj_profiles").select("stage_name,code").eq("id", e.dancer_id).maybeSingle(),
        db.from("kj_profiles").select("email,lang,stage_name,code").eq("id", e.partner_id).maybeSingle(),
        db.from("kj_categories").select("name").eq("slug", e.category).maybeSingle(),
      ]);
      if (!mate?.email) return reply({ sent: false, reason: "Partner has no email." });
      const from = esc(cap?.stage_name || cap?.code || "A dancer");
      const what = esc(cat?.name ?? e.category);
      return reply(await send(mate.email, mate.lang === "id" ? `${from} mengajakmu ke ${what} — Kalcer Jam` : `${from} invited you to ${what} — Kalcer Jam`, mate.lang === "id"
        ? [`${from} mengajakmu battle bareng di <b>${what}</b>.`, `Terima atau tolak di <a href="${link}">${link}</a>.`]
        : [`${from} invited you to battle with them in <b>${what}</b>.`, `Accept or decline at <a href="${link}">${link}</a>.`]));
    }

    return reply({ error: "Unknown kind" }, 400);
  } catch (err) {
    return reply({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
});
