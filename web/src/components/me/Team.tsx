"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { errMsg, must, sb, type Category, type Entry, type GuestPay, type Payment, type Profile, type Role } from "./data";
import { Comp, log } from "./Comp";
import { Show } from "./Show";
import { Accounts } from "./Accounts";
import { Ready } from "./Ready";
import { JudgeCategoryPicker, loadJudgeSetup, setJudge, type JudgeSetup } from "./Panels";
import type { Site } from "./MeApp";
import { Btn, Card, Field, Notice, Pill, Stat, inputCls, useAction } from "./ui";
import { waLink } from "./join";

type Tab = "ready" | "show" | "run" | "checkin" | "payments" | "dancers" | "people" | "accounts" | "log";

export function Team({ isAdmin, isSuper = false, site }: { isAdmin: boolean; isSuper?: boolean; site: Site }) {
  const [tab, setTab] = useState<Tab>("show");
  const [focus, setFocus] = useState<string | null>(null);
  const tabs: [Tab, string][] = [["show", "▶ Run show"], ["ready", "✓ Ready?"], ["run", "Categories"], ["checkin", "Check-in"], ["payments", "Payments"], ["dancers", "Dancers"], ...(isAdmin ? [["people", "Roles"] as [Tab, string]] : []), ...(isSuper ? [["accounts", "★ Accounts"] as [Tab, string]] : []), ["log", "Log"]];
  return (
    <div className="space-y-5">
      <nav className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 [scrollbar-width:none]" aria-label="Team tools">
        {tabs.map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} className={`shrink-0 rounded-full px-4 py-2.5 text-sm font-bold ${tab === k ? "bg-ink text-paper" : "bg-white hover:bg-ink/10"}`}>{label}</button>
        ))}
      </nav>
      {tab === "ready" && <Ready site={site} />}
      {tab === "show" && <Show openCategory={(slug) => { setFocus(slug); setTab("run"); }} />}
      {tab === "run" && <Comp key={focus ?? "all"} isAdmin={isAdmin} initial={focus} />}
      {tab === "checkin" && <CheckIn />}
      {tab === "payments" && <Payments />}
      {tab === "dancers" && <Dancers isSuper={isSuper} />}
      {tab === "people" && isAdmin && <People />}
      {tab === "accounts" && isSuper && <Accounts />}
      {tab === "log" && <Log />}
    </div>
  );
}

// ---------------- Check-in ----------------

type CheckResult =
  | { kind: "none" }
  | { kind: "dancer"; first: boolean; code: string; name: string; stage_name: string; role: Role; crew: string; city: string; checked_in_at: string | null; paid: boolean; categories: string[] }
  | { kind: "spectator"; first: boolean; name: string; city: string; party: number; checked_in_at: string | null };

function CheckIn() {
  const [code, setCode] = useState("");
  const [res, setRes] = useState<{ token: string; r: CheckResult; confirmed: boolean } | null>(null);
  const [scan, setScan] = useState(false);
  const { busy, run, note } = useAction();
  const [counts, setCounts] = useState<{ dancers: number; dancersIn: number; rsvps: number; rsvpsIn: number } | null>(null);

  const loadCounts = useCallback(async () => {
    const c = (q: PromiseLike<{ count: number | null }>) => Promise.resolve(q).then((x) => x.count ?? 0);
    const [dancers, dancersIn, rsvps, rsvpsIn] = await Promise.all([
      c(sb().from("kj_payments").select("dancer_id", { count: "exact", head: true }).eq("status", "paid")),
      c(sb().from("kj_profiles").select("id", { count: "exact", head: true }).not("checked_in_at", "is", null)),
      c(sb().from("kj_rsvp").select("id", { count: "exact", head: true })),
      c(sb().from("kj_rsvp").select("id", { count: "exact", head: true }).not("checked_in_at", "is", null)),
    ]);
    setCounts({ dancers, dancersIn, rsvps, rsvpsIn });
  }, []);
  useEffect(() => { const f = setTimeout(loadCounts, 0); return () => clearTimeout(f); }, [loadCounts]);

  const lookup = (token: string) => run(async () => {
    const t = token.trim();
    if (!t) return;
    let r = (await must(sb().rpc("kj_check_in", { token: t, confirm: false }))) as CheckResult;
    let confirmed = false;
    // Paid dancers, crew and spectators go straight in; unpaid dancers need a human decision.
    if ((r.kind === "spectator" || (r.kind === "dancer" && (r.paid || r.role !== "participant"))) && r.first) {
      r = (await must(sb().rpc("kj_check_in", { token: t, confirm: true }))) as CheckResult;
      confirmed = true;
    }
    setRes({ token: t, r, confirmed });
    setCode("");
    await loadCounts();
  });
  const force = () => res && run(async () => {
    const r = (await must(sb().rpc("kj_check_in", { token: res.token, confirm: true }))) as CheckResult;
    setRes({ ...res, r, confirmed: true });
    await log("checkin.unpaid", { token: res.token });
    await loadCounts();
  });

  const r = res?.r;
  const tone = !r ? "" : r.kind === "none" ? "bg-stamp text-white" : !r.first ? "bg-gold" : r.kind === "dancer" && !r.paid && r.role === "participant" ? "bg-stamp text-white" : "bg-kj";

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-5">
        <Card title="Scan a pass">
          <form onSubmit={(e) => { e.preventDefault(); lookup(code); }} className="flex flex-wrap gap-2">
            <input autoFocus value={code} onChange={(e) => setCode(e.target.value)} placeholder="QR token or dancer ID (KJ-0042 or 42)" className={`${inputCls} flex-1`} />
            <Btn type="submit" disabled={busy}>Look up</Btn>
            <Btn kind="ghost" onClick={() => setScan((s) => !s)}>{scan ? "Stop camera" : "Use camera"}</Btn>
          </form>
          {scan && <Scanner onCode={(c) => { setScan(false); lookup(c); }} />}
          {note && <div className="mt-3">{note}</div>}
        </Card>
        {r && (
          <div className={`rounded-2xl p-6 ${tone}`}>
            {r.kind === "none" && <p className="display text-4xl">No pass found</p>}
            {r.kind === "dancer" && (
              <>
                <p className="label">{r.role === "participant" ? "Dancer" : r.role.toUpperCase()} · {r.code}</p>
                <p className="display text-5xl">{r.stage_name || r.name}</p>
                <p>{r.name}{r.crew ? ` · ${r.crew}` : ""}{r.city ? ` · ${r.city}` : ""}</p>
                {r.categories.length > 0 && <p className="mt-2 font-semibold">{r.categories.join(" · ")}</p>}
                <p className="mt-3 text-lg font-bold">
                  {!r.first ? `Already checked in ${r.checked_in_at ? new Date(r.checked_in_at).toLocaleTimeString() : ""}` : res.confirmed ? "✓ Checked in" : r.paid ? "" : "NOT PAID"}
                </p>
                {r.first && !res.confirmed && <Btn kind="ink" className="mt-3" onClick={force} disabled={busy}>Check in anyway</Btn>}
              </>
            )}
            {r.kind === "spectator" && (
              <>
                <p className="label">Spectator</p>
                <p className="display text-5xl">{r.name}</p>
                <p>{r.city} · {r.party} {r.party === 1 ? "person" : "people"}</p>
                <p className="mt-3 text-lg font-bold">{r.first ? "✓ Checked in" : `Already checked in ${r.checked_in_at ? new Date(r.checked_in_at).toLocaleTimeString() : ""}`}</p>
              </>
            )}
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3 self-start lg:grid-cols-1">
        {counts && (
          <>
            <Stat label="Paid dancers" value={counts.dancers} />
            <Stat label="Dancers & crew in" value={counts.dancersIn} />
            <Stat label="Spectator passes" value={counts.rsvps} />
            <Stat label="Spectators in" value={counts.rsvpsIn} />
          </>
        )}
      </div>
    </div>
  );
}

type Detector = { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> };

/** Camera QR scanner using the browser's BarcodeDetector (Chrome / Android). Others type the code. */
function Scanner({ onCode }: { onCode: (c: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState("");
  const cb = useRef(onCode);
  useEffect(() => { cb.current = onCode; });
  useEffect(() => {
    const Ctor = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
    if (!Ctor) { const f = setTimeout(() => setErr("This browser can't scan QR codes. Type the dancer ID instead, or use Chrome on Android."), 0); return () => clearTimeout(f); }
    const det = new Ctor({ formats: ["qr_code"] });
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let done = false;
    navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } }).then((s) => {
      stream = s;
      if (!video.current) return;
      video.current.srcObject = s;
      video.current.play();
      timer = setInterval(async () => {
        if (done || !video.current || video.current.readyState < 2) return;
        const found = await det.detect(video.current).catch(() => []);
        if (found[0]?.rawValue) { done = true; cb.current(found[0].rawValue); }
      }, 300);
    }).catch((e) => setErr(errMsg(e)));
    return () => { done = true; if (timer) clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return err ? <p className="mt-3 text-sm text-stamp">{err}</p> : <video ref={video} muted playsInline className="mt-3 aspect-square w-full max-w-sm rounded-xl bg-ink object-cover" />;
}

// ---------------- Payments ----------------

type PayRow = Payment & { profile?: Pick<Profile, "code" | "name" | "stage_name" | "email" | "phone" | "lang"> };

/** Ready-made WhatsApp message for a payment decision, in the dancer's language. */
function payMessage(p: PayRow, siteUrl: string) {
  const name = p.profile?.stage_name || p.profile?.name || "";
  const id = p.profile?.lang === "id";
  if (p.status === "paid") return id
    ? `Halo ${name}! Pembayaran Kalcer Jam kamu sudah dikonfirmasi ✅ QR pass-mu sudah terbuka di ${siteUrl}/dashboard. Sampai jumpa di hari H!`
    : `Hi ${name}! Your Kalcer Jam payment is confirmed ✅ Your QR pass is ready at ${siteUrl}/dashboard. See you on event day!`;
  return id
    ? `Halo ${name}, pembayaran Kalcer Jam kamu belum bisa kami cocokkan${p.note ? ` (${p.note})` : ""}. Tolong cek lalu kirim ulang di ${siteUrl}/dashboard. Terima kasih!`
    : `Hi ${name}, we couldn't match your Kalcer Jam payment yet${p.note ? ` (${p.note})` : ""}. Please check and send it again at ${siteUrl}/dashboard. Thanks!`;
}

/** Email the dancer (if email sending is set up). Never blocks the decision itself. */
async function notifyByEmail(dancer_id: string): Promise<string> {
  try {
    const { data, error } = await sb().functions.invoke("kj-notify", { body: { kind: "payment", dancer_id } });
    if (error) return " Email not sent (the kj-notify function isn't deployed yet).";
    return (data as { sent?: boolean })?.sent ? " Email sent." : "";
  } catch { return ""; }
}

function Payments() {
  const [rows, setRows] = useState<PayRow[] | null>(null);
  const [filter, setFilter] = useState<"pending" | "paid" | "rejected" | "all">("pending");
  const [err, setErr] = useState("");
  const { busy, run, note } = useAction();

  const load = useCallback(async () => {
    try {
      const pays = (await must(sb().from("kj_payments").select("*").order("submitted_at", { ascending: false }))) as Payment[];
      const ids = pays.map((p) => p.dancer_id);
      const profs = ids.length ? ((await must(sb().from("kj_profiles").select("id,code,name,stage_name,email,phone,lang").in("id", ids))) as (Profile & { id: string })[]) : [];
      const by = new Map(profs.map((p) => [p.id, p]));
      setRows(pays.map((p) => ({ ...p, profile: by.get(p.dancer_id) })));
    } catch (e) { setErr(errMsg(e)); }
  }, []);
  useEffect(() => { const f = setTimeout(load, 0); return () => clearTimeout(f); }, [load]);

  const proof = (path: string) => run(async () => {
    const { data, error } = await sb().storage.from("kj-proofs").createSignedUrl(path, 300);
    if (error) throw new Error(error.message);
    window.open(data.signedUrl, "_blank", "noopener");
  });
  const [told, setTold] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState("");
  const decide = (p: PayRow, status: "paid" | "rejected" | "pending") => {
    let note = p.note;
    if (status === "rejected") {
      const why = prompt("Why? The dancer sees this reason, so they know what to fix (e.g. \"amount is Rp150.000, should be Rp200.000\").", p.note);
      if (why === null) return;
      note = why;
    }
    let mailed = "";
    run(async () => {
      await must(sb().from("kj_payments").update({ status, note }).eq("dancer_id", p.dancer_id));
      await log(`payment.${status}`, { dancer: p.profile?.code, reference: p.reference });
      if (status !== "pending") mailed = await notifyByEmail(p.dancer_id);
      await load();
    }).then((ok) => { if (ok && status !== "pending") setMsg(`${p.profile?.stage_name || p.profile?.code}: ${status === "paid" ? "confirmed" : "rejected"}.${mailed} Tap WhatsApp in the row to tell them.`); });
  };


  if (err) return <Notice kind="err">{err}</Notice>;
  if (!rows) return <p>Loading…</p>;
  const shown = rows.filter((r) => filter === "all" || r.status === filter);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <Stat label="To check" value={rows.filter((r) => r.status === "pending").length} />
        <Stat label="Paid" value={rows.filter((r) => r.status === "paid").length} />
        <Stat label="Rejected" value={rows.filter((r) => r.status === "rejected").length} />
      </div>
      <div className="flex flex-wrap gap-1">
        {(["pending", "paid", "rejected", "all"] as const).map((f) => <button key={f} onClick={() => setFilter(f)} className={`rounded-full px-3 py-1 text-sm font-bold capitalize ${filter === f ? "bg-ink text-paper" : "bg-white"}`}>{f}</button>)}
      </div>
      {note}
      {msg && <Notice kind="ok" onClose={() => setMsg("")}>{msg}</Notice>}
      <div className="paper overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-ink/15 text-ink/60"><tr>{["Dancer", "Method", "Reference", "Amount", "Sent", "Proof", ""].map((h) => <th key={h} className="px-3 py-2.5 font-semibold">{h}</th>)}</tr></thead>
          <tbody>
            {shown.map((p) => (
              <tr key={p.dancer_id} className="border-b border-ink/10 last:border-0">
                <td className="px-3 py-2"><b>{p.profile?.stage_name || p.profile?.name || "—"}</b><br /><span className="text-ink/55">{p.profile?.code} · {p.profile?.email}</span></td>
                <td className="px-3 py-2">{p.method}</td>
                <td className="px-3 py-2">{p.reference}{p.note && <><br /><span className="text-stamp">{p.note}</span></>}</td>
                <td className="px-3 py-2">{p.amount}</td>
                <td className="whitespace-nowrap px-3 py-2">{new Date(p.submitted_at).toLocaleString()}</td>
                <td className="px-3 py-2">{p.proof_path ? <button className="underline" onClick={() => proof(p.proof_path!)}>View</button> : "—"}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  {p.status === "pending" && <><Btn kind="kj" disabled={busy} onClick={() => decide(p, "paid")}>Confirm</Btn> <Btn kind="ghost" disabled={busy} onClick={() => decide(p, "rejected")}>Reject</Btn></>}
                  {p.status === "paid" && <span title={`by ${p.verified_by}`}><Pill tone="ok">Paid</Pill></span>}
                  {p.status === "rejected" && <Btn kind="ghost" disabled={busy} onClick={() => decide(p, "pending")}>Reopen</Btn>}
                  {p.status !== "pending" && p.profile?.phone && (
                    <a href={waLink(payMessage(p, window.location.origin), p.profile.phone)} target="_blank" rel="noopener noreferrer"
                      onClick={() => setTold(new Set(told).add(p.dancer_id))}
                      className={`ml-2 inline-flex rounded-full px-3 py-1.5 text-sm font-bold ${told.has(p.dancer_id) ? "bg-ink/10 text-ink/60" : "bg-kj text-ink"}`}>
                      {told.has(p.dancer_id) ? "✓ WhatsApp" : "WhatsApp"}
                    </a>
                  )}
                </td>
              </tr>
            ))}
            {!shown.length && <tr><td colSpan={7} className="px-3 py-6 text-center text-ink/55">Nothing here.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------- Dancers ----------------

/** One line in the dancer list: a dancer account, or an entry added by hand for someone without one. */
type Registrant = { key: string; profile: Profile | null; guest: Entry | null; entries: Entry[] };

const GUEST_PAY: Record<GuestPay, { label: string; tone: "ok" | "warn" | "ink" }> = {
  paid: { label: "Paid", tone: "ok" }, unpaid: { label: "Not paid", tone: "warn" }, waived: { label: "Free", tone: "ink" },
};
const guestPay = (e: Entry): GuestPay => e.guest_pay_status ?? (e.invited ? "waived" : "paid");
/** Turn "column guest_pay_status does not exist" into something the team can act on. */
const payErr = (e: unknown) => {
  const m = errMsg(e);
  return /guest_pay/.test(m) ? new Error("Walk-in payments need the database update first: run supabase/migrations/20261122000000_kalcerjam_walkin_payments.sql in the Supabase SQL editor.") : e;
};

type ProfileForm = Record<"stage_name" | "name" | "crew" | "city" | "country" | "birth_date" | "gender" | "phone" | "instagram" | "guardian_name", string>;
const toForm = (p: Profile): ProfileForm => ({
  stage_name: p.stage_name, name: p.name, crew: p.crew, city: p.city, country: p.country, birth_date: p.birth_date ?? "",
  gender: p.gender ?? "", phone: p.phone, instagram: p.instagram, guardian_name: p.guardian_name,
});

function Dancers({ isSuper }: { isSuper: boolean }) {
  const [data, setData] = useState<{ profiles: Profile[]; entries: Entry[]; payments: Payment[]; cats: Category[] } | null>(null);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string>("all");
  const [editing, setEditing] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const { busy, run, note } = useAction();
  const [guest, setGuest] = useState<{ category: string; name: string; code: string; invited: boolean; pay: GuestPay; amount: string }>({ category: "", name: "", code: "", invited: false, pay: "paid", amount: "" });
  const [payFilter, setPayFilter] = useState<"any" | "paid" | "unpaid">("any");
  const [payOpen, setPayOpen] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const [participants, entries, payments, cats] = await Promise.all([
        must(sb().from("kj_profiles").select("*").eq("role", "participant").order("dancer_no")),
        must(sb().from("kj_entries").select("*").order("id")),
        must(sb().from("kj_payments").select("*")),
        must(sb().from("kj_categories").select("*").order("sort")),
      ]);
      // Anyone with an entry belongs on the list, even if their account isn't set to dancer
      // (added by ID by the team, or switched back to spectator after registering).
      const have = new Set((participants as Profile[]).map((p) => p.id));
      const missing = [...new Set((entries as Entry[]).flatMap((e) => [e.dancer_id, e.partner_status === "accepted" ? e.partner_id : null]).filter((id): id is string => !!id && !have.has(id)))];
      const extra = missing.length ? ((await must(sb().from("kj_profiles").select("*").in("id", missing))) as Profile[]) : [];
      const profiles = [...(participants as Profile[]), ...extra].sort((a, b) => a.code.localeCompare(b.code));
      setData({ profiles, entries: entries as Entry[], payments: payments as Payment[], cats: cats as Category[] });
    } catch (e) { setErr(errMsg(e)); }
  }, []);
  useEffect(() => { const f = setTimeout(load, 0); return () => clearTimeout(f); }, [load]);

  if (err) return <Notice kind="err">{err}</Notice>;
  if (!data) return <p>Loading…</p>;
  const pay = new Map(data.payments.map((p) => [p.dancer_id, p.status]));
  const catName = (s: string) => data.cats.find((c) => c.slug === s)?.name ?? s;
  const byCode = (code: string) => {
    const n = code.replace(/\D/g, "");
    return data.profiles.find((p) => p.code === `KJ-${n.padStart(4, "0")}`);
  };
  const isDemo = (e: Entry) => !e.dancer_id && !!e.guest_name?.startsWith("Demo · ");
  const entriesOf = (id: string) => data.entries.filter((e) => e.dancer_id === id || (e.partner_id === id && e.partner_status === "accepted"));

  // Every registration, whoever made it: dancer accounts first, then hand-added dancers without one.
  const all: Registrant[] = [
    ...data.profiles.map((p) => ({ key: p.id, profile: p, guest: null, entries: entriesOf(p.id) })),
    ...data.entries.filter((e) => !e.dancer_id && !isDemo(e)).map((e) => ({ key: `g${e.id}`, profile: null, guest: e, entries: [e] })),
  ];
  const label = (r: Registrant) => r.profile ? r.profile.stage_name || r.profile.name || r.profile.code : r.guest?.guest_name ?? "—";
  const inCat = (r: Registrant) => cat === "all" || r.entries.some((e) => e.category === cat);
  const needle = q.trim().toLowerCase();
  const matches = (r: Registrant) => !needle || [r.profile?.code, r.profile?.name, r.profile?.stage_name, r.profile?.crew, r.profile?.city, r.profile?.email, r.guest?.guest_name, ...r.entries.map((e) => e.team_name)].join(" ").toLowerCase().includes(needle);
  const isPaid = (r: Registrant) => (r.guest ? guestPay(r.guest) !== "unpaid" : pay.get(r.profile!.id) === "paid");
  const payOk = (r: Registrant) => payFilter === "any" || (payFilter === "paid") === isPaid(r);
  const shown = all.filter((r) => inCat(r) && matches(r) && payOk(r));
  const payRec = new Map(data.payments.map((x) => [x.dancer_id, x]));
  const visibleEntries = (r: Registrant) => (cat === "all" ? r.entries : r.entries.filter((e) => e.category === cat));
  const countIn = (slug: string) => all.filter((r) => r.entries.some((e) => e.category === slug && e.status === "active")).length;
  const started = (e: Entry) => data.cats.find((c) => c.slug === e.category)?.phase !== "setup";

  const transfer = (e: Entry) => {
    const to = prompt(`Transfer ${catName(e.category)} entry to which dancer ID?`);
    if (!to) return;
    run(async () => {
      const target = byCode(to);
      if (!target) throw new Error("No dancer with that ID.");
      const from = data.profiles.find((p) => p.id === e.dancer_id);
      await must(sb().from("kj_entries").update({ dancer_id: target.id, guest_name: null }).eq("id", e.id));
      await log("entry.transfer", { entry: e.id, category: e.category, from: from?.code ?? e.guest_name, to: target.code });
      await load();
    }, `Transferred to ${to}.`);
  };
  const setStatus = (e: Entry, status: Entry["status"]) => run(async () => {
    await must(sb().from("kj_entries").update({ status }).eq("id", e.id));
    await log(`entry.${status}`, { entry: e.id, category: e.category });
    await load();
  });
  const removeEntry = (e: Entry, who: string) => {
    const warn = started(e) ? `\n\n${catName(e.category)} has already started: this dancer's battles lose their name and their scores are deleted.` : "";
    if (!confirm(`Delete ${who}'s ${catName(e.category)} entry for good?${warn}\n\nTo keep a record, use "withdraw" instead.`)) return;
    run(async () => {
      await must(sb().from("kj_entries").delete().eq("id", e.id));
      await log("entry.delete", { entry: e.id, category: e.category, dancer: who });
      await load();
    }, "Entry deleted.");
  };
  const removeDancer = (p: Profile) => {
    const own = data.entries.filter((e) => e.dancer_id === p.id);
    const partnered = data.entries.filter((e) => e.partner_id === p.id);
    if (!confirm(`Delete ${p.code} ${p.stage_name || p.name} from the competition?\n\nThis deletes ${own.length} entr${own.length === 1 ? "y" : "ies"}, takes them off ${partnered.length} team${partnered.length === 1 ? "" : "s"} as a partner and turns the account back into a spectator. Their login and payment record stay (delete the login in ★ Accounts).`)) return;
    run(async () => {
      if (own.length) await must(sb().from("kj_entries").delete().in("id", own.map((e) => e.id)));
      if (partnered.length) await must(sb().from("kj_entries").update({ partner_id: null, partner_status: null }).in("id", partnered.map((e) => e.id)));
      if (p.role === "participant") await must(sb().from("kj_profiles").update({ role: "spectator" }).eq("id", p.id));
      await log("dancer.delete", { dancer: p.code, entries: own.map((e) => e.category) });
      setEditing(null);
      await load();
    }, `${p.code} deleted from the competition.`);
  };
  const addGuest = (ev: React.FormEvent) => {
    ev.preventDefault();
    run(async () => {
      const target = guest.code ? byCode(guest.code) : null;
      if (guest.code && !target) throw new Error("No dancer with that ID.");
      if (!target && !guest.name.trim()) throw new Error("Give a name or a dancer ID.");
      const payment = target ? {} : { guest_pay_status: guest.pay, guest_pay_amount: guest.pay === "paid" ? guest.amount.trim() : "", guest_pay_method: guest.pay === "paid" ? "cash" : "" };
      try {
        await must(sb().from("kj_entries").insert({ category: guest.category, dancer_id: target?.id ?? null, guest_name: target ? null : guest.name.trim(), invited: guest.invited, ...payment }));
      } catch (e) { throw payErr(e); }
      await log(guest.invited ? "entry.invited" : "entry.manual", { category: guest.category, dancer: target?.code ?? guest.name, ...(target ? {} : { payment: guest.pay }) });
      setGuest({ ...guest, name: "", code: "", amount: "" });
      await load();
    }, guest.invited ? "Invited dancer added." : "Dancer added.");
  };
  const csv = () => {
    const head = ["code", "stage_name", "name", "crew", "city", "country", "birth_date", "gender", "email", "phone", "instagram", "paid", "pay_method", "pay_amount", "checked_in", "added_by_hand", "categories"];
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const line = (r: Registrant) => {
      const p = r.profile;
      const cats = visibleEntries(r).map((e) => catName(e.category) + (e.status !== "active" ? ` (${e.status})` : "")).join(" | ");
      if (!p) { const g = r.guest!; return ["", g.guest_name, g.guest_name, "", "", "", "", "", "", "", "", guestPay(g), g.guest_pay_method ?? "", g.guest_pay_amount ?? "", "", g.invited ? "invited" : "walk-in", cats]; }
      const rec = payRec.get(p.id);
      return [p.code, p.stage_name, p.name, p.crew, p.city, p.country, p.birth_date, p.gender, p.email, p.phone, p.instagram, rec?.status ?? "", rec?.method ?? "", rec?.amount ?? "", p.checked_in_at ?? "", r.entries.some((e) => e.invited) ? "invited" : "", cats];
    };
    const body = [head.join(","), ...shown.map((r) => line(r).map(esc).join(","))].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([body], { type: "text/csv" }));
    a.download = `kalcerjam-dancers-${cat === "all" ? "all" : cat}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };
  const handAdded = all.filter((r) => r.guest || r.entries.some((e) => e.invited)).length;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Registered" value={all.filter((r) => r.entries.length || r.profile?.role === "participant").length} />
        <Stat label="Paid or free" value={all.filter(isPaid).length} />
        <Stat label="Entries" value={data.entries.filter((e) => e.status === "active" && !isDemo(e)).length} />
        <Stat label="Added by hand" value={handAdded} />
      </div>
      {note}
      <Card title="Add a dancer by hand" aside={<span className="text-sm text-ink/55">Walk-ins and invited dancers. Not-paid walk-ins can&apos;t be drawn into battles until you mark them paid in the list below.</span>}>
        <form onSubmit={addGuest} className="grid gap-3 sm:grid-cols-3">
          <Field label="Category">
            <select required value={guest.category} onChange={(e) => setGuest({ ...guest, category: e.target.value })} className={inputCls}>
              <option value="" disabled>—</option>
              {data.cats.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Dancer ID (if they have an account)"><input value={guest.code} onChange={(e) => setGuest({ ...guest, code: e.target.value })} placeholder="KJ-0042" className={inputCls} /></Field>
          <Field label="…or name"><input value={guest.name} maxLength={120} onChange={(e) => setGuest({ ...guest, name: e.target.value })} className={inputCls} /></Field>
          <Field label="Payment" hint={guest.code ? "Dancers with an account pay through the Payments tab." : undefined}>
            <select disabled={!!guest.code} value={guest.pay} onChange={(e) => setGuest({ ...guest, pay: e.target.value as GuestPay })} className={inputCls}>
              <option value="paid">Paid at the door</option><option value="unpaid">Not paid yet</option><option value="waived">Free (invited / guest)</option>
            </select>
          </Field>
          <Field label="Amount received"><input disabled={!!guest.code || guest.pay !== "paid"} value={guest.amount} maxLength={30} onChange={(e) => setGuest({ ...guest, amount: e.target.value })} placeholder="Rp 150.000" className={inputCls} /></Field>
          <div className="flex flex-col gap-2 self-end"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={guest.invited} onChange={(e) => setGuest({ ...guest, invited: e.target.checked, pay: e.target.checked && guest.pay === "paid" ? "waived" : guest.pay })} className="h-4 w-4 accent-ink" />Invited (skips prelims)</label><Btn type="submit" disabled={busy}>Add</Btn></div>
        </form>
      </Card>
      <nav className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 [scrollbar-width:none]" aria-label="Filter by category">
        {[["all", `All · ${all.length}`] as const, ...data.cats.map((c) => [c.slug, `${c.name} · ${countIn(c.slug)}`] as const)].map(([k, text]) => (
          <button key={k} onClick={() => { setCat(k); setEditing(null); }} className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-bold ${cat === k ? "bg-ink text-paper" : "bg-white hover:bg-ink/10"}`}>{text}</button>
        ))}
      </nav>
      <div className="flex flex-wrap items-center gap-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, ID, crew, city, email" className={`${inputCls} max-w-md`} />
        <Btn kind="ghost" onClick={csv}>Download CSV{cat !== "all" ? ` (${catName(cat)})` : ""}</Btn>
        <div className="flex gap-1">
          {([["any", "Any payment"], ["paid", "Paid / free"], ["unpaid", "Not paid"]] as const).map(([k, t]) => <button key={k} onClick={() => setPayFilter(k)} className={`rounded-full px-3 py-1 text-sm font-bold ${payFilter === k ? "bg-ink text-paper" : "bg-white"}`}>{t}</button>)}
        </div>
        <span className="text-sm text-ink/55">{shown.length} shown</span>
      </div>
      <div className="paper overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-ink/15 text-ink/60"><tr>{["ID", "Dancer", "From", "Paid", "In", "Entries", ...(isSuper ? [""] : [])].map((h, i) => <th key={i} className="px-3 py-2.5 font-semibold">{h}</th>)}</tr></thead>
          <tbody>
            {shown.map((r) => {
              const p = r.profile;
              const open = editing === r.key;
              return (
                <Fragment key={r.key}>
                  <tr className={`border-b border-ink/10 align-top last:border-0 ${open ? "bg-kj/20" : ""}`}>
                    <td className="px-3 py-2 font-bold">{p ? p.code : <Pill>{r.guest?.invited ? "invited" : "walk-in"}</Pill>}</td>
                    <td className="px-3 py-2"><b>{label(r)}</b>{p && <><br /><span className="text-ink/55">{p.name}</span></>}{p && p.role !== "participant" && <><br /><span className="text-xs text-stamp">account is {p.role}</span></>}</td>
                    <td className="px-3 py-2">{p ? [p.crew, p.city, p.country].filter(Boolean).join(" · ") : <span className="text-ink/55">added by the team</span>}</td>
                    <td className="px-3 py-2">{r.guest ? (
                      <div className="space-y-1">
                        <button disabled={busy} onClick={() => setPayOpen(payOpen === r.guest!.id ? null : r.guest!.id)} title="Change payment"><Pill tone={GUEST_PAY[guestPay(r.guest)].tone}>{GUEST_PAY[guestPay(r.guest)].label} ✎</Pill></button>
                        {(r.guest.guest_pay_amount || r.guest.guest_pay_method) && <p className="text-xs text-ink/55">{[r.guest.guest_pay_amount, r.guest.guest_pay_method].filter(Boolean).join(" · ")}</p>}
                      </div>
                    ) : pay.get(p!.id) === "paid" ? <Pill tone="ok">Paid</Pill> : pay.get(p!.id) ? <Pill tone="warn">{pay.get(p!.id)}</Pill> : <Pill>—</Pill>}</td>
                    <td className="px-3 py-2">{p?.checked_in_at ? "✓" : ""}</td>
                    <td className="px-3 py-2">
                      {visibleEntries(r).map((e) => (
                        <div key={e.id} className="flex flex-wrap items-center gap-1.5 py-0.5">
                          <span className={e.status !== "active" ? "line-through opacity-50" : ""}>{catName(e.category)}{e.team_name ? ` · ${e.team_name}` : ""}{e.partner_id && e.partner_status !== "accepted" ? " (partner pending)" : ""}</span>
                          {e.invited && p && <Pill>invited</Pill>}
                          {(e.dancer_id === p?.id || !p) && e.status === "active" && <button disabled={busy} className="text-xs underline" onClick={() => transfer(e)}>transfer</button>}
                          {(e.dancer_id === p?.id || !p) && (e.status === "active"
                            ? <button disabled={busy} className="text-xs text-ink/50 underline hover:text-stamp" onClick={() => confirm("Withdraw this entry?") && setStatus(e, "withdrawn")}>withdraw</button>
                            : <button disabled={busy} className="text-xs underline" onClick={() => setStatus(e, "active")}>restore</button>)}
                          {isSuper && (e.dancer_id === p?.id || !p) && <button disabled={busy} className="text-xs font-semibold text-stamp underline" onClick={() => removeEntry(e, label(r))}>delete</button>}
                        </div>
                      ))}
                      {!visibleEntries(r).length && <span className="text-ink/45">No entries yet</span>}
                    </td>
                    {isSuper && <td className="whitespace-nowrap px-3 py-2 text-right"><button disabled={busy} onClick={() => setEditing(open ? null : r.key)} className="font-semibold underline">{open ? "Close" : "Edit"}</button></td>}
                  </tr>
                  {r.guest && payOpen === r.guest.id && (
                    <tr className="border-b border-ink/10 bg-gold/20">
                      <td colSpan={7} className="px-3 pb-4 pt-1">
                        <GuestPayment e={r.guest} busy={busy} run={run} onDone={async () => { setPayOpen(null); await load(); }} />
                      </td>
                    </tr>
                  )}
                  {open && isSuper && (
                    <tr className="border-b border-ink/10 bg-kj/20">
                      <td colSpan={7} className="px-3 pb-4 pt-1">
                        <EditRegistrant r={r} cats={data.cats} busy={busy} run={run} onSaved={load} onDeleteDancer={removeDancer} onDeleteEntry={(e) => removeEntry(e, label(r))} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {!shown.length && <tr><td colSpan={7} className="px-3 py-6 text-center text-ink/55">No one registered{cat !== "all" ? ` in ${catName(cat)}` : ""} yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Payment for a dancer added by hand (no account): status, how, how much and a note. Any team member. */
function GuestPayment({ e, busy, run, onDone }: { e: Entry; busy: boolean; run: (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>; onDone: () => Promise<void> }) {
  const [v, setV] = useState({ status: guestPay(e), method: e.guest_pay_method ?? "", amount: e.guest_pay_amount ?? "", note: e.guest_pay_note ?? "" });
  const save = () => run(async () => {
    try {
      await must(sb().from("kj_entries").update({ guest_pay_status: v.status, guest_pay_method: v.method.trim(), guest_pay_amount: v.amount.trim(), guest_pay_note: v.note.trim() }).eq("id", e.id));
    } catch (x) { throw payErr(x); }
    await log("payment.walkin", { entry: e.id, dancer: e.guest_name, status: v.status, amount: v.amount.trim(), method: v.method.trim() });
    await onDone();
  }, `${e.guest_name}: ${GUEST_PAY[v.status].label.toLowerCase()}.`);
  return (
    <div className="space-y-3">
      <p className="label text-ink/60">Payment · {e.guest_name}{e.guest_pay_by ? ` · last changed by ${e.guest_pay_by}${e.guest_pay_at ? `, ${new Date(e.guest_pay_at).toLocaleString()}` : ""}` : ""}</p>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Status">
          <select value={v.status} onChange={(x) => setV({ ...v, status: x.target.value as GuestPay })} className={inputCls}>
            <option value="paid">Paid</option><option value="unpaid">Not paid yet</option><option value="waived">Free (invited / guest)</option>
          </select>
        </Field>
        <Field label="Method">
          <input list="kj-pay-methods" value={v.method} maxLength={30} onChange={(x) => setV({ ...v, method: x.target.value })} placeholder="cash, QRIS, transfer" className={inputCls} />
        </Field>
        <Field label="Amount"><input value={v.amount} maxLength={30} onChange={(x) => setV({ ...v, amount: x.target.value })} placeholder="Rp 150.000" className={inputCls} /></Field>
        <Field label="Note"><input value={v.note} maxLength={300} onChange={(x) => setV({ ...v, note: x.target.value })} className={inputCls} /></Field>
      </div>
      <datalist id="kj-pay-methods"><option value="cash" /><option value="QRIS" /><option value="transfer" /><option value="PayPal" /></datalist>
      <div className="flex gap-2">
        <Btn disabled={busy} onClick={save}>Save payment</Btn>
        <Btn kind="ghost" disabled={busy} onClick={() => onDone()}>Cancel</Btn>
      </div>
    </div>
  );
}

/** Super admins only: edit a dancer's profile and every entry they own, or delete them. */
function EditRegistrant({ r, cats, busy, run, onSaved, onDeleteDancer, onDeleteEntry }: {
  r: Registrant; cats: Category[]; busy: boolean; run: (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;
  onSaved: () => Promise<void>; onDeleteDancer: (p: Profile) => void; onDeleteEntry: (e: Entry) => void;
}) {
  const p = r.profile;
  const [form, setForm] = useState<ProfileForm | null>(p ? toForm(p) : null);
  const own = r.entries.filter((e) => !p || e.dancer_id === p.id);
  const [ents, setEnts] = useState(() => Object.fromEntries(own.map((e) => [e.id, { category: e.category, team_name: e.team_name, guest_name: e.guest_name ?? "", invited: e.invited, status: e.status }])));

  const saveProfile = () => p && form && run(async () => {
    const patch = { ...form, stage_name: form.stage_name.trim(), name: form.name.trim(), crew: form.crew.trim(), city: form.city.trim(), country: form.country.trim().toUpperCase().slice(0, 2) || "ID", birth_date: form.birth_date || null, gender: form.gender || null };
    await must(sb().from("kj_profiles").update(patch).eq("id", p.id));
    await log("dancer.edit", { dancer: p.code });
    await onSaved();
  }, `${p.code} saved.`);
  const saveEntry = (e: Entry) => run(async () => {
    const v = ents[e.id];
    if (!e.dancer_id && !v.guest_name.trim()) throw new Error("Give the dancer a name.");
    await must(sb().from("kj_entries").update({ category: v.category, team_name: v.team_name.trim(), invited: v.invited, status: v.status, ...(e.dancer_id ? {} : { guest_name: v.guest_name.trim() }) }).eq("id", e.id));
    await log("entry.edit", { entry: e.id, category: v.category, was: e.category });
    await onSaved();
  }, "Entry saved.");

  const text = (k: keyof ProfileForm, lbl: string, max: number) => form && (
    <Field label={lbl}><input value={form[k]} maxLength={max} onChange={(e) => setForm({ ...form, [k]: e.target.value })} className={inputCls} /></Field>
  );

  return (
    <div className="space-y-4">
      {p && form && (
        <div className="space-y-3">
          <p className="label text-ink/60">Profile · {p.code} · {p.email}</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {text("stage_name", "Dancer name", 60)}
            {text("name", "Full name", 120)}
            {text("crew", "Crew", 80)}
            {text("city", "City", 80)}
            {text("country", "Country (2 letters)", 2)}
            <Field label="Birth date"><input type="date" value={form.birth_date} onChange={(e) => setForm({ ...form, birth_date: e.target.value })} className={inputCls} /></Field>
            <Field label="Gender">
              <select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })} className={inputCls}>
                <option value="">—</option><option value="f">Female</option><option value="m">Male</option><option value="x">Other</option>
              </select>
            </Field>
            {text("phone", "Phone", 30)}
            {text("instagram", "Instagram", 60)}
            {text("guardian_name", "Guardian (kids)", 120)}
          </div>
          <Btn disabled={busy} onClick={saveProfile}>Save profile</Btn>
        </div>
      )}
      {own.length > 0 && (
        <div className="space-y-2">
          <p className="label text-ink/60">Entries</p>
          {own.map((e) => {
            const v = ents[e.id];
            const set = (patch: Partial<typeof v>) => setEnts({ ...ents, [e.id]: { ...v, ...patch } });
            return (
              <div key={e.id} className="grid items-end gap-2 rounded-xl bg-white p-3 sm:grid-cols-[repeat(4,minmax(0,1fr))_auto]">
                {!e.dancer_id && <Field label="Name"><input value={v.guest_name} maxLength={120} onChange={(x) => set({ guest_name: x.target.value })} className={inputCls} /></Field>}
                <Field label="Category">
                  <select value={v.category} onChange={(x) => set({ category: x.target.value })} className={inputCls}>
                    {cats.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
                  </select>
                </Field>
                <Field label="Team name"><input value={v.team_name} maxLength={60} onChange={(x) => set({ team_name: x.target.value })} className={inputCls} /></Field>
                <Field label="Status">
                  <select value={v.status} onChange={(x) => set({ status: x.target.value as Entry["status"] })} className={inputCls}>
                    <option value="active">Active</option><option value="withdrawn">Withdrawn</option><option value="disqualified">Disqualified</option>
                  </select>
                </Field>
                <label className="flex items-center gap-2 pb-3 text-sm"><input type="checkbox" checked={v.invited} onChange={(x) => set({ invited: x.target.checked })} className="h-4 w-4 accent-ink" />Invited</label>
                <div className="flex gap-2 sm:col-span-full">
                  <Btn disabled={busy} onClick={() => saveEntry(e)}>Save entry</Btn>
                  <Btn kind="danger" disabled={busy} onClick={() => onDeleteEntry(e)}>Delete entry</Btn>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {p && <div className="border-t border-ink/15 pt-3"><Btn kind="danger" disabled={busy} onClick={() => onDeleteDancer(p)}>Delete dancer from the competition</Btn></div>}
    </div>
  );
}

// ---------------- Roles (admins only) ----------------

const ROLES: Role[] = ["spectator", "participant", "judge", "mc", "team"];

function People() {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Profile[] | null>(null);
  const [setup, setSetup] = useState<JudgeSetup | null>(null);
  const [pick, setPick] = useState<{ id: string; cats: string[] } | null>(null); // judge whose categories are being picked
  const { busy, run, note } = useAction();
  const reloadSetup = useCallback(() => loadJudgeSetup().then(setSetup).catch(() => setSetup({ cats: [], seats: new Map() })), []);
  useEffect(() => { reloadSetup(); }, [reloadSetup]);

  const search = useCallback(async (term: string) => {
    const t = term.trim().replace(/[%,()]/g, "");
    let query = sb().from("kj_profiles").select("*").order("dancer_no").limit(50);
    query = t ? query.or(`email.ilike.%${t}%,name.ilike.%${t}%,stage_name.ilike.%${t}%,code.ilike.%${t}%`) : query.in("role", ["judge", "mc", "team"]);
    setRows((await must(query)) as Profile[]);
  }, []);
  useEffect(() => { const f = setTimeout(() => search(""), 0); return () => clearTimeout(f); }, [search]);

  const setRole = (p: Profile, role: Role) => {
    // A judge always gets their categories in the same step: open the picker instead of saving.
    if (role === "judge") { setPick({ id: p.id, cats: setup?.seats.get(p.id) ?? [] }); return; }
    if (p.role === "judge" && !confirm(`${p.email} stops being a judge and leaves the panels of categories that haven't started. Continue?`)) return;
    run(async () => {
      await must(sb().from("kj_profiles").update({ role }).eq("id", p.id));
      await log("role.set", { who: p.email, role });
      await Promise.all([search(q), reloadSetup()]);
    }, `${p.email} is now ${role}.`);
  };
  const saveJudge = (p: Profile, cats: string[]) => run(async () => {
    await setJudge(p.id, cats);
    setPick(null);
    await Promise.all([search(q), reloadSetup()]);
  }, `${p.email} judges ${cats.length} categor${cats.length === 1 ? "y" : "ies"}.`);
  const catName = (slug: string) => setup?.cats.find((c) => c.slug === slug)?.name ?? slug;

  return (
    <div className="space-y-4">
      <Card title="Roles">
        <p className="mb-3 text-sm text-ink/65">Judges, MCs and team members sign in at <b>/dashboard</b> like anyone else, then you give them a role here. When you make someone a judge you also pick the categories they judge; they can&apos;t see or judge any other. Leave the search empty to see the current crew.</p>
        <form onSubmit={(e) => { e.preventDefault(); run(() => search(q)); }} className="flex flex-wrap gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Email, name or dancer ID" className={`${inputCls} max-w-md`} />
          <Btn type="submit" disabled={busy}>Search</Btn>
        </form>
        {note && <div className="mt-3">{note}</div>}
      </Card>
      <div className="paper overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-ink/15 text-ink/60"><tr>{["ID", "Email", "Name", "Role"].map((h) => <th key={h} className="px-3 py-2.5 font-semibold">{h}</th>)}</tr></thead>
          <tbody>
            {(rows ?? []).map((p) => {
              const seats = setup?.seats.get(p.id) ?? [];
              const picking = pick?.id === p.id;
              return (
                <Fragment key={p.id}>
                  <tr className={`border-b border-ink/10 last:border-0 ${picking ? "bg-kj/20" : ""}`}>
                    <td className="px-3 py-2 font-bold">{p.code}</td>
                    <td className="px-3 py-2">{p.email}</td>
                    <td className="px-3 py-2">{p.stage_name || p.name || "—"}</td>
                    <td className="px-3 py-2">
                      <select disabled={busy || picking} value={picking ? "judge" : p.role} onChange={(e) => setRole(p, e.target.value as Role)} className="rounded border-2 border-ink px-2 py-1 font-semibold">
                        {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                      </select>
                      {p.role === "judge" && !picking && (
                        <div className="mt-1 text-xs">
                          {seats.length ? <span className="text-ink/70">{seats.map(catName).join(", ")}</span> : <span className="font-bold text-stamp">No categories: can&apos;t judge anything</span>}
                          {" "}<button disabled={busy} onClick={() => setPick({ id: p.id, cats: seats })} className="font-semibold underline">Change</button>
                        </div>
                      )}
                    </td>
                  </tr>
                  {picking && setup && (
                    <tr className="border-b border-ink/10 bg-kj/20">
                      <td colSpan={4} className="space-y-3 px-3 pb-4 pt-1">
                        <JudgeCategoryPicker cats={setup.cats} value={pick.cats} initial={seats} isAdmin onChange={(cats) => setPick({ id: p.id, cats })} />
                        <div className="flex flex-wrap gap-2">
                          <Btn disabled={busy || !pick.cats.length} onClick={() => saveJudge(p, pick.cats)}>{p.role === "judge" ? "Save categories" : `Make judge for ${pick.cats.length || "…"} categor${pick.cats.length === 1 ? "y" : "ies"}`}</Btn>
                          <Btn kind="ghost" disabled={busy} onClick={() => setPick(null)}>Cancel</Btn>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {rows && !rows.length && <tr><td colSpan={4} className="px-3 py-6 text-center text-ink/55">No one found.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------- Log ----------------

function Log() {
  const [rows, setRows] = useState<{ id: number; at: string; actor: string | null; action: string; detail: Record<string, unknown> }[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    sb().from("kj_log").select("*").order("at", { ascending: false }).limit(300).then(({ data, error }) => (error ? setErr(error.message) : setRows(data)));
  }, []);
  if (err) return <Notice kind="err">{err}</Notice>;
  if (!rows) return <p>Loading…</p>;
  return (
    <div className="paper overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-ink/15 text-ink/60"><tr>{["When", "Who", "What", "Details"].map((h) => <th key={h} className="px-3 py-2.5 font-semibold">{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-ink/10 align-top last:border-0">
              <td className="whitespace-nowrap px-3 py-2">{new Date(r.at).toLocaleString()}</td>
              <td className="px-3 py-2">{r.actor}</td>
              <td className="px-3 py-2 font-semibold">{r.action}</td>
              <td className="px-3 py-2 font-mono text-xs">{JSON.stringify(r.detail)}</td>
            </tr>
          ))}
          {!rows.length && <tr><td colSpan={4} className="px-3 py-6 text-center text-ink/55">Nothing logged yet.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
