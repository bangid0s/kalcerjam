"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "./icons";
import { useConfirm, useNow, useToast } from "./kit";
import { timeAgo } from "./sections";
import { sb } from "./supabase";

type RsvpRow = { id: number; name: string; email: string; city: string; party: number; news: boolean; lang: string; created_at: string };
type Sort = "new" | "old" | "name" | "party";

export function Rsvps({ rsvpOpen, onOpenSettings }: { rsvpOpen: boolean; onOpenSettings: () => void }) {
  const [rows, setRows] = useState<RsvpRow[] | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("new");
  const [newsOnly, setNewsOnly] = useState(false);
  const toast = useToast();
  const confirm = useConfirm();
  const now = useNow();

  const fetchRows = () => sb().from("kj_rsvp").select("*").order("created_at", { ascending: false }).limit(5000);
  const apply = useCallback(({ data, error }: Awaited<ReturnType<typeof fetchRows>>) => {
    if (error) setErr(error.message);
    else setRows(data as RsvpRow[]);
  }, []);
  const load = async () => apply(await fetchRows());
  useEffect(() => { fetchRows().then(apply); }, [apply]);

  const shown = useMemo(() => {
    if (!rows) return [];
    const needle = q.trim().toLowerCase();
    const out = rows.filter((r) => (!newsOnly || r.news) && (!needle || `${r.name} ${r.email} ${r.city}`.toLowerCase().includes(needle)));
    const by: Record<Sort, (a: RsvpRow, b: RsvpRow) => number> = {
      new: (a, b) => b.created_at.localeCompare(a.created_at),
      old: (a, b) => a.created_at.localeCompare(b.created_at),
      name: (a, b) => a.name.localeCompare(b.name),
      party: (a, b) => b.party - a.party,
    };
    return out.sort(by[sort]);
  }, [rows, q, sort, newsOnly]);

  const cities = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows ?? []) { const c = r.city.trim() || "Not given"; m.set(c, (m.get(c) ?? 0) + r.party); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [rows]);

  const remove = async (r: RsvpRow) => {
    if (!(await confirm({ title: `Delete ${r.name}'s RSVP?`, body: <>Their free pass stops working. This can&apos;t be undone.</>, confirm: "Delete RSVP", danger: true }))) return;
    const { error } = await sb().from("kj_rsvp").delete().eq("id", r.id);
    if (error) toast("err", `Couldn't delete: ${error.message}`);
    else { toast("ok", "RSVP deleted"); load(); }
  };

  const csv = () => {
    const head = ["created_at", "name", "email", "city", "party", "news", "lang"] as const;
    const esc = (v: unknown) => `"${String(v).replace(/"/g, '""')}"`;
    const body = [head.join(","), ...shown.map((r) => head.map((h) => esc(r[h])).join(","))].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([body], { type: "text/csv" }));
    a.download = `kalcerjam-rsvp-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  if (err) return <p role="alert" className="rounded-xl bg-stamp px-4 py-3 font-semibold text-white">Couldn&apos;t load RSVPs: {err}</p>;
  if (!rows) return <Skeleton />;

  const people = rows.reduce((a, r) => a + r.party, 0);
  const week = rows.filter((r) => now - new Date(r.created_at).getTime() < 7 * 86400000).length;
  const maxCity = cities[0]?.[1] ?? 1;

  return (
    <div className="space-y-5">
      <div className={`flex flex-wrap items-center gap-3 rounded-2xl px-5 py-4 ${rsvpOpen ? "bg-kj" : "bg-ink text-paper"}`}>
        <span className={`h-2.5 w-2.5 rounded-full ${rsvpOpen ? "bg-ink" : "bg-stamp"}`} />
        <p className="flex-1 text-sm font-semibold">{rsvpOpen ? "The RSVP form is open and saving sign-ups." : "The RSVP form is closed. Visitors see the “closed” message."}</p>
        <button onClick={onOpenSettings} className={`rounded-lg px-3 py-1.5 text-sm font-bold ${rsvpOpen ? "bg-ink text-paper" : "bg-kj text-ink"}`}>{rsvpOpen ? "Close it" : "Open it"} in settings</button>
      </div>

      <div className="grid grid-cols-3 gap-3 sm:grid-cols-[repeat(3,minmax(0,1fr))_1.6fr]">
        <Figure label="RSVPs" value={rows.length} />
        <Figure label="People coming" value={people} />
        <Figure label="This week" value={week} />
        <div className="col-span-3 rounded-2xl border border-ink/10 bg-white px-5 py-4 sm:col-span-1">
          <p className="text-xs font-semibold text-ink/55">Where people come from</p>
          {cities.length === 0 ? <p className="mt-2 text-sm text-ink/45">No cities yet</p> : (
            <ul className="mt-2 space-y-1">
              {cities.map(([c, n]) => (
                <li key={c} className="flex items-center gap-2 text-xs">
                  <span className="w-20 truncate font-semibold">{c}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-paper"><span className="block h-full rounded-full bg-ink" style={{ width: `${(n / maxCity) * 100}%` }} /></span>
                  <span className="w-6 text-right tabular-nums text-ink/60">{n}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="rounded-2xl border border-ink/10 bg-white">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink/10 p-3">
          <label className="relative min-w-48 flex-1">
            <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink/40" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email or city" className="w-full rounded-lg border border-ink/15 py-2 pl-9 pr-3 text-sm focus:border-ink focus:outline-none focus:ring-2 focus:ring-kj" />
          </label>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort" className="rounded-lg border border-ink/15 bg-white px-3 py-2 text-sm font-semibold">
            <option value="new">Newest first</option><option value="old">Oldest first</option><option value="name">Name A–Z</option><option value="party">Biggest groups</option>
          </select>
          <button onClick={() => setNewsOnly(!newsOnly)} aria-pressed={newsOnly} className={`rounded-lg px-3 py-2 text-sm font-semibold ${newsOnly ? "bg-ink text-paper" : "border border-ink/15 hover:border-ink"}`}>Wants news</button>
          <button onClick={csv} disabled={!shown.length} className="inline-flex items-center gap-1.5 rounded-lg bg-ink px-3 py-2 text-sm font-bold text-paper hover:bg-kj hover:text-ink disabled:opacity-30">
            <Icon name="download" /> CSV{shown.length !== rows.length ? ` (${shown.length})` : ""}
          </button>
        </div>
        {rows.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <Icon name="inbox" className="mx-auto h-8 w-8 text-ink/30" />
            <p className="mt-3 font-semibold">No RSVPs yet</p>
            <p className="mt-1 text-sm text-ink/55">{rsvpOpen ? "Share the register page to get the first ones in." : "Open the RSVP form in Event settings to start taking sign-ups."}</p>
          </div>
        ) : shown.length === 0 ? (
          <p className="px-6 py-10 text-center text-sm text-ink/55">Nobody matches “{q}”.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-ink/55"><tr>{["Name", "City", "People", "News", "Signed up", ""].map((h) => <th key={h} className="px-4 py-2.5 font-semibold">{h}</th>)}</tr></thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} className="group border-t border-ink/8 hover:bg-paper/60">
                    <td className="px-4 py-2.5"><p className="font-semibold">{r.name}</p><a href={`mailto:${r.email}`} className="text-xs text-ink/55 hover:underline">{r.email}</a></td>
                    <td className="px-4 py-2.5">{r.city || <span className="text-ink/35">—</span>}</td>
                    <td className="px-4 py-2.5 tabular-nums">{r.party}</td>
                    <td className="px-4 py-2.5">{r.news ? <Icon name="check" className="text-ink" strokeWidth={2.6} /> : <span className="text-ink/30">—</span>}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-ink/60" title={new Date(r.created_at).toLocaleString()}>{timeAgo(r.created_at)}</td>
                    <td className="px-2 py-2.5 text-right">
                      <button onClick={() => remove(r)} aria-label={`Delete ${r.name}`} className="grid h-8 w-8 place-items-center rounded-md text-ink/40 hover:bg-stamp hover:text-white md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100"><Icon name="trash" /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function Figure({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-ink/10 bg-white px-3 py-3 sm:px-5 sm:py-4">
      <p className="truncate text-xs font-semibold text-ink/55">{label}</p>
      <p className="display mt-1 text-4xl tabular-nums sm:text-5xl">{value}</p>
    </div>
  );
}

function Skeleton() {
  return <div className="space-y-3" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-ink/5" />)}</div>;
}
