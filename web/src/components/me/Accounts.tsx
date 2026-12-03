"use client";

import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import { errMsg, sb, type Role } from "./data";
import { Btn, Field, Notice, Pill, Stat, inputCls, useAction } from "./ui";
import { JudgeCategoryPicker, loadJudgeSetup, setJudge, type JudgeSetup } from "./Panels";

// Super admins only. All writes go through the kj-admin-users Edge Function, which holds the
// Supabase service-role key on the server and checks that the caller is a super admin.

type Account = {
  id: string; email: string; created_at: string; last_sign_in_at: string | null; banned: boolean;
  code: string | null; role: Role; name: string; stage_name: string; admin: boolean; super: boolean;
};

const ROLES: Role[] = ["spectator", "participant", "judge", "mc", "team"];
const ROLE_LABEL: Record<Role, string> = { spectator: "Spectator", participant: "Dancer", judge: "Judge", mc: "MC", team: "Team" };

async function call<T = { ok: true }>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb().functions.invoke("kj-admin-users", { body });
  if (error) {
    // Pull the function's own message out of the HTTP error when there is one.
    const ctx = (error as { context?: Response }).context;
    const msg = ctx && typeof ctx.json === "function" ? await ctx.json().then((j: { error?: string }) => j.error).catch(() => null) : null;
    throw new Error(msg || error.message);
  }
  if (data?.error) throw new Error(data.error);
  return data as T;
}

/** A readable random password: 12 characters, no look-alikes. */
function makePassword() {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const buf = new Uint32Array(12);
  crypto.getRandomValues(buf);
  return Array.from(buf, (n) => chars[n % chars.length]).join("");
}

export function Accounts() {
  const [rows, setRows] = useState<Account[] | null>(null);
  const [me, setMe] = useState("");
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "crew" | Role>("all");
  const [editing, setEditing] = useState<Account | null>(null);
  const [creating, setCreating] = useState(false);
  const [setup, setSetup] = useState<JudgeSetup>({ cats: [], seats: new Map() });

  const load = useCallback(async () => {
    try {
      const r = await call<{ me: string; users: Account[] }>({ action: "list" });
      setRows(r.users);
      setMe(r.me);
      setErr("");
      setSetup(await loadJudgeSetup().catch(() => ({ cats: [], seats: new Map() })));
    } catch (e) { setErr(errMsg(e)); }
  }, []);
  useEffect(() => { const f = setTimeout(load, 0); return () => clearTimeout(f); }, [load]);

  if (err) return <Notice kind="err">{err}</Notice>;
  if (!rows) return <p>Loading accounts…</p>;

  const needle = q.trim().toLowerCase();
  const shown = rows.filter((a) =>
    (filter === "all" || (filter === "crew" ? a.admin || ["judge", "mc", "team"].includes(a.role) : a.role === filter)) &&
    (!needle || [a.email, a.name, a.stage_name, a.code ?? ""].join(" ").toLowerCase().includes(needle)));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Accounts" value={rows.length} />
        <Stat label="Admins" value={rows.filter((a) => a.admin).length} />
        <Stat label="Judges" value={rows.filter((a) => a.role === "judge").length} />
        <Stat label="Dancers" value={rows.filter((a) => a.role === "participant").length} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Btn kind="kj" onClick={() => setCreating(true)} className="!py-3 !text-base">+ New account</Btn>
        <LoginCards rows={rows} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search email, name or dancer ID" className={`${inputCls} max-w-sm flex-1`} />
      </div>
      <div className="-mx-4 flex gap-1 overflow-x-auto px-4">
        {(["all", "crew", ...ROLES] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-bold ${filter === f ? "bg-ink text-paper" : "bg-white"}`}>
            {f === "all" ? "All" : f === "crew" ? "Crew & admins" : ROLE_LABEL[f]}
          </button>
        ))}
      </div>

      <ul className="space-y-2">
        {shown.map((a) => (
          <li key={a.id}>
            <button onClick={() => setEditing(a)} className={`flex w-full items-center justify-between gap-3 rounded-2xl bg-white p-4 text-left hover:ring-2 hover:ring-ink ${a.banned ? "opacity-50" : ""}`}>
              <span className="min-w-0">
                <span className="block truncate font-bold">{a.email}{a.id === me && <span className="ml-1 text-ink/50">(you)</span>}</span>
                <span className="block truncate text-sm text-ink/60">{[a.code, a.stage_name || a.name].filter(Boolean).join(" · ") || "—"} · last sign-in {a.last_sign_in_at ? new Date(a.last_sign_in_at).toLocaleDateString() : "never"}</span>
              </span>
              <span className="flex shrink-0 flex-wrap justify-end gap-1">
                {a.super ? <Pill tone="ink">Super admin</Pill> : a.admin ? <Pill tone="ink">Admin</Pill> : null}
                <Pill tone={a.role === "spectator" ? "muted" : "ok"}>{ROLE_LABEL[a.role]}</Pill>
                {a.banned && <Pill tone="live">Blocked</Pill>}
              </span>
            </button>
          </li>
        ))}
        {!shown.length && <li className="rounded-2xl bg-white p-6 text-center text-ink/55">No accounts match.</li>}
      </ul>

      {creating && <CreateDialog setup={setup} onClose={() => setCreating(false)} onDone={async () => { setCreating(false); await load(); }} />}
      {editing && <EditDialog setup={setup} acc={editing} isMe={editing.id === me} onClose={() => setEditing(null)} onDone={async () => { setEditing(null); await load(); }} />}
    </div>
  );
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/60 sm:items-center sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-paper p-5 sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="display text-3xl">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="grid h-10 w-10 place-items-center rounded-full bg-white text-xl">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function RolePicker({ value, onChange }: { value: Role; onChange: (r: Role) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
      {ROLES.map((r) => (
        <button key={r} type="button" onClick={() => onChange(r)} aria-pressed={value === r}
          className={`min-h-11 rounded-xl px-2 text-sm font-bold ${value === r ? "bg-ink text-paper" : "bg-white"}`}>{ROLE_LABEL[r]}</button>
      ))}
    </div>
  );
}

function PasswordField({ value, onChange, label, placeholder }: { value: string; onChange: (v: string) => void; label: string; placeholder?: string }) {
  const [show, setShow] = useState(true);
  return (
    <Field label={label} hint="At least 8 characters. Share it with the person privately (e.g. WhatsApp).">
      <div className="flex gap-2">
        <input type={show ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoComplete="new-password" className={`${inputCls} flex-1 font-mono`} />
        <button type="button" onClick={() => setShow(!show)} className="rounded-md bg-white px-3 text-sm font-bold">{show ? "Hide" : "Show"}</button>
        <button type="button" onClick={() => { onChange(makePassword()); setShow(true); }} className="rounded-md bg-white px-3 text-sm font-bold">Generate</button>
      </div>
    </Field>
  );
}

function CreateDialog({ setup, onClose, onDone }: { setup: JudgeSetup; onClose: () => void; onDone: () => Promise<void> }) {
  const [f, setF] = useState({ email: "", password: makePassword(), name: "", role: "judge" as Role, admin: false });
  const [cats, setCats] = useState<string[]>([]);
  const { busy, run, note } = useAction();
  const [made, setMade] = useState<{ email: string; password: string } | null>(null);
  const judge = f.role === "judge";
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      // A judge is created as a spectator, then gets the judge role and their categories in one step.
      const r = await call<{ ok: true; id: string }>({ action: "create", ...f, role: judge ? "spectator" : f.role });
      if (judge) {
        try { await setJudge(r.id, cats); }
        catch (err) { throw new Error(`Account created, but the judge role wasn't set: ${errMsg(err)}. Open it from the list to try again.`); }
      }
      setMade({ email: f.email.trim().toLowerCase(), password: f.password });
    });
  };
  if (made) {
    const text = `Kalcer Jam login\n${location.origin}/dashboard\nEmail: ${made.email}\nPassword: ${made.password}`;
    return (
      <Dialog title="Account created" onClose={onDone}>
        <p className="text-ink/70">Send these to the person. They sign in at <b>/dashboard</b> → <b>Password</b>.</p>
        <pre className="mt-3 whitespace-pre-wrap rounded-xl bg-white p-4 font-mono text-sm">{text}</pre>
        <div className="mt-4 flex gap-2">
          <Btn onClick={() => navigator.clipboard?.writeText(text)} className="!py-3">Copy</Btn>
          <Btn kind="ghost" onClick={onDone} className="!py-3">Done</Btn>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog title="New account" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Email"><input required type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} className={inputCls} autoComplete="off" /></Field>
        <PasswordField label="Password" value={f.password} onChange={(password) => setF({ ...f, password })} />
        <Field label="Name (optional)"><input value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} className={inputCls} /></Field>
        <div><span className="mb-1 block text-sm font-semibold">Role</span><RolePicker value={f.role} onChange={(role) => setF({ ...f, role })} /></div>
        {judge && <JudgeCategoryPicker cats={setup.cats} value={cats} onChange={setCats} isAdmin />}
        <label className="flex items-center gap-3 rounded-xl bg-white p-3">
          <input type="checkbox" checked={f.admin} onChange={(e) => setF({ ...f, admin: e.target.checked })} className="h-5 w-5 accent-ink" />
          <span><b>Admin</b><span className="block text-sm text-ink/60">Runs the event and competition, check-in, payments and roles. Can&apos;t edit the website.</span></span>
        </label>
        {note}
        <Btn type="submit" disabled={busy || f.password.length < 8 || (judge && !cats.length)} className="w-full !py-4 !text-base">{busy ? "Creating…" : judge && !cats.length ? "Pick the judge's categories" : "Create account"}</Btn>
      </form>
    </Dialog>
  );
}

function EditDialog({ setup, acc, isMe, onClose, onDone }: { setup: JudgeSetup; acc: Account; isMe: boolean; onClose: () => void; onDone: () => Promise<void> }) {
  const [f, setF] = useState({ email: acc.email, password: "", name: acc.name, role: acc.role, admin: acc.admin, super: acc.super, banned: acc.banned });
  const seats = acc.role === "judge" ? setup.seats.get(acc.id) ?? [] : [];
  const [cats, setCats] = useState<string[]>(seats);
  const { busy, run, note } = useAction();
  const judge = f.role === "judge";
  const catsChanged = cats.length !== seats.length || cats.some((c) => !seats.includes(c));
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (acc.role === "judge" && !judge && !confirm(`${acc.email} stops being a judge and leaves the panels of categories that haven't started. Continue?`)) return;
    run(async () => {
      const body: Record<string, unknown> = { action: "update", id: acc.id };
      if (f.email.trim().toLowerCase() !== acc.email) body.email = f.email;
      if (f.password) body.password = f.password;
      if (f.name !== acc.name) body.name = f.name;
      if (f.role !== acc.role && !judge) body.role = f.role; // becoming a judge goes through setJudge below, with the categories
      if (f.admin !== acc.admin) body.admin = f.admin;
      if (f.super !== acc.super) body.super = f.super;
      if (f.banned !== acc.banned) body.banned = f.banned;
      if (Object.keys(body).length > 2) await call(body);
      if (judge && (acc.role !== "judge" || catsChanged)) await setJudge(acc.id, cats);
      await onDone();
    });
  };
  const remove = () => {
    if (!confirm(`Delete ${acc.email}? This removes the login, the profile, their entries, payments and scores. It can't be undone.`)) return;
    if (prompt(`Type DELETE to confirm deleting ${acc.email}`) !== "DELETE") return;
    run(async () => { await call({ action: "delete", id: acc.id }); await onDone(); });
  };
  return (
    <Dialog title="Edit account" onClose={onClose}>
      <form onSubmit={save} className="space-y-4">
        <p className="text-sm text-ink/60">{acc.code ?? ""} · created {new Date(acc.created_at).toLocaleDateString()}{isMe ? " · this is you" : ""}</p>
        <Field label="Email"><input type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} className={inputCls} /></Field>
        <PasswordField label="New password (leave empty to keep)" value={f.password} placeholder="unchanged" onChange={(password) => setF({ ...f, password })} />
        <Field label="Name"><input value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} className={inputCls} /></Field>
        <div><span className="mb-1 block text-sm font-semibold">Role</span><RolePicker value={f.role} onChange={(role) => setF({ ...f, role })} /></div>
        {judge && <JudgeCategoryPicker cats={setup.cats} value={cats} initial={seats} onChange={setCats} isAdmin />}
        <div className="space-y-2 rounded-xl bg-white p-3">
          <label className="flex items-center gap-3">
            <input type="checkbox" checked={f.admin} disabled={isMe} onChange={(e) => setF({ ...f, admin: e.target.checked, super: e.target.checked && f.super })} className="h-5 w-5 accent-ink" />
            <span><b>Admin</b> <span className="text-sm text-ink/60">run the event &amp; competition</span></span>
          </label>
          <label className="flex items-center gap-3">
            <input type="checkbox" checked={f.super} disabled={isMe || !f.admin} onChange={(e) => setF({ ...f, super: e.target.checked })} className="h-5 w-5 accent-ink" />
            <span><b>Super admin</b> <span className="text-sm text-ink/60">also edit the website &amp; manage accounts</span></span>
          </label>
          <label className="flex items-center gap-3">
            <input type="checkbox" checked={f.banned} disabled={isMe} onChange={(e) => setF({ ...f, banned: e.target.checked })} className="h-5 w-5 accent-ink" />
            <span><b>Blocked</b> <span className="text-sm text-ink/60">can&apos;t sign in</span></span>
          </label>
        </div>
        {note}
        <Btn type="submit" disabled={busy || (!!f.password && f.password.length < 8) || (judge && !cats.length)} className="w-full !py-4 !text-base">{busy ? "Saving…" : judge && !cats.length ? "Pick the judge's categories" : "Save changes"}</Btn>
        {!isMe && <button type="button" onClick={remove} disabled={busy} className="w-full rounded-full py-3 font-bold text-stamp hover:bg-stamp hover:text-white">Delete account</button>}
      </form>
    </Dialog>
  );
}

const escHtml = (v: string) => v.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Printable sign-in QR cards for judges and MCs: they scan the card and are signed in on their own phone.
 *  Each link works once and expires (the project's email OTP expiry, 1 hour by default), so print them on the morning. */
function LoginCards({ rows }: { rows: Account[] }) {
  const crew = rows.filter((a) => (a.role === "judge" || a.role === "mc") && !a.admin && !a.banned);
  const { busy, run, note } = useAction();
  if (!crew.length) return null;
  const make = () => {
    // Open the window first (inside the click), so pop-up blockers allow it.
    const w = window.open("", "_blank");
    if (!w) { alert("Allow pop-ups for this site to print the cards."); return; }
    w.document.write("<p style='font-family:system-ui;padding:2rem'>Making cards…</p>");
    run(async () => {
      try {
        const { links } = await call<{ links: { id: string; email: string; link: string }[] }>({ action: "login_links", ids: crew.map((a) => a.id), redirect_to: `${location.origin}/dashboard` });
        const cards = await Promise.all(links.map(async (l) => {
          const a = crew.find((x) => x.id === l.id)!;
          const img = await QRCode.toDataURL(l.link, { margin: 1, width: 440, errorCorrectionLevel: "M" });
          return `<div class="card"><img src="${img}" alt=""><div><p class="role">${a.role === "mc" ? "MC" : "Judge"}</p><p class="name">${escHtml(a.stage_name || a.name || a.email)}</p><p class="mail">${escHtml(a.email)}</p><p class="how">Scan with your phone camera to sign in. Works once, expires in about an hour.</p></div></div>`;
        }));
        const made = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        w.document.open();
        w.document.write(`<!doctype html><html><head><title>Kalcer Jam · login cards</title><style>
          body{font-family:system-ui,sans-serif;margin:1.5rem;color:#111}h1{font-size:1.2rem;margin:0 0 .25rem}.top{margin-bottom:1rem}.top p{margin:0;color:#555}
          .grid{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}.card{display:flex;gap:14px;align-items:center;border:2px dashed #999;border-radius:12px;padding:12px;break-inside:avoid}
          .card img{width:150px;height:150px}.role{margin:0;font-size:.75rem;font-weight:800;text-transform:uppercase;letter-spacing:.08em}.name{margin:.1rem 0;font-size:1.3rem;font-weight:800}
          .mail{margin:0;font-size:.8rem;color:#555}.how{margin:.5rem 0 0;font-size:.8rem}@media print{.top button{display:none}}
        </style></head><body><div class="top"><h1>Kalcer Jam · sign-in cards</h1><p>Made at ${made}. Each card works once and expires in about an hour. Cut along the dashed lines; hand each card to its owner only.</p><button onclick="print()">Print</button></div><div class="grid">${cards.join("")}</div></body></html>`);
        w.document.close();
      } catch (e) { w.close(); throw e; }
    }, "Cards ready in the new tab.");
  };
  return (
    <span className="flex flex-col">
      <Btn kind="ghost" disabled={busy} onClick={make} className="!py-3 !text-base">🔑 Login QR cards ({crew.length})</Btn>
      {note}
    </span>
  );
}
