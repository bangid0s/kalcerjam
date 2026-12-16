import type { ContentKey } from "@/lib/content";
import type { IconName } from "./icons";

export type Json = string | number | boolean | null | Json[] | { [k: string]: Json };
export type Obj = { [k: string]: Json };
export type Path = (string | number)[];

export type SectionMeta = { label: string; group: "Site" | "Pages"; icon: IconName; preview: string; hint?: string };

export const SECTIONS: Record<ContentKey, SectionMeta> = {
  brand: { label: "Logo & brand", group: "Site", icon: "sparkle", preview: "/", hint: "Logo, hero logo, organizer mark, browser-tab icon and link-preview image. Empty image fields fall back to the built-in files." },
  settings: { label: "Event settings", group: "Site", icon: "settings", preview: "/", hint: "Dates, city, fees, contacts, sign-up switches, footer and search defaults." },
  nav: { label: "Navigation", group: "Site", icon: "menu", preview: "/", hint: "Main is the top menu. More holds the extra links in the mobile menu and footer." },
  ui: { label: "Shared labels", group: "Site", icon: "text", preview: "/", hint: "Small bits of copy reused on every page: buttons, countdown units, footer line, screen-reader labels." },
  home: { label: "Home", group: "Pages", icon: "overview", preview: "/", hint: "The landing page, top to bottom." },
  event: { label: "Event", group: "Pages", icon: "calendar", preview: "/2027", hint: "Schedule and venue. Each day's number also groups the categories with the same Day." },
  categories: { label: "Categories", group: "Pages", icon: "trophy", preview: "/2027/categories" },
  lineup: { label: "Lineup", group: "Pages", icon: "users", preview: "/2027/lineup" },
  rules: { label: "Rules", group: "Pages", icon: "rules", preview: "/2027/rules" },
  live: { label: "Live", group: "Pages", icon: "live", preview: "/live", hint: "Sample content shown before the event runs from the dashboard." },
  about: { label: "About", group: "Pages", icon: "info", preview: "/about" },
  sponsors: { label: "Sponsors", group: "Pages", icon: "star", preview: "/sponsors" },
  gallery: { label: "Gallery", group: "Pages", icon: "image", preview: "/gallery" },
  news: { label: "News", group: "Pages", icon: "news", preview: "/news", hint: "Newest first. The top three also show on the home page." },
  travel: { label: "Travel", group: "Pages", icon: "plane", preview: "/travel" },
  merch: { label: "Merch", group: "Pages", icon: "shirt", preview: "/merch" },
  faq: { label: "FAQ", group: "Pages", icon: "help", preview: "/faq" },
  contact: { label: "Contact", group: "Pages", icon: "mail", preview: "/contact" },
  register: { label: "Register & RSVP", group: "Pages", icon: "ticket", preview: "/register" },
};

export const isT = (v: Json | undefined): v is { en: string; id: string } =>
  !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 2 && typeof v.en === "string" && typeof v.id === "string";

export function humanize(key: string) {
  const s = key.replace(/([a-z])([A-Z0-9])/g, "$1 $2").replace(/[_-]/g, " ").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Readable names for keys whose humanized form says little. */
const KEY_LABEL: Record<string, string> = {
  meta: "Search & sharing", q: "Question", a: "Answer", n: "Day number", feeIdr: "Fee (IDR)", feeUsd: "Fee (USD)", feeShort: "Fee, short",
  nowA: "Dancer A", nowB: "Dancer B", rsvpOpen: "RSVP form open", googleLogin: "Google sign-in", siteTitle: "Site title",
  siteDescription: "Site description", list: "Categories", lightLogo: "Logo for light backgrounds", heroLogo: "Hero logo", heroLogoBlack: "Hero logo in black",
  heroYear: "Big year in the banner", crewLogo: "Organizer logo", faviconImage: "Browser-tab icon", shareImage: "Link preview image", eventName: "Event name", name: "Brand name",
  mapPin: "Map pin label", seeAllPhotos: "“See all photos” link", fightTitle1: "Title, line 1", fightTitle2: "Title, line 2", url: "Link", ctaEmailSubject: "Email subject",
};
export const labelFor = (k: string) => KEY_LABEL[k] ?? humanize(k);

/** Plain getter: no template fallback. */
export function at(root: Json | undefined, path: Path): Json | undefined {
  let cur: Json | undefined = root;
  for (const p of path) {
    if (cur == null || typeof cur !== "object") return undefined;
    cur = (cur as Obj)[p as string];
  }
  return cur;
}

export function setAt(root: Json, path: Path, value: Json): Json {
  if (!path.length) return value;
  const [head, ...rest] = path;
  if (Array.isArray(root)) {
    const copy = [...root];
    copy[head as number] = setAt(copy[head as number], rest, value);
    return copy;
  }
  const obj = (root ?? {}) as Obj;
  return { ...obj, [head]: setAt(obj[head as string], rest, value) };
}

export const same = (a: Json | undefined, b: Json | undefined) => JSON.stringify(a) === JSON.stringify(b);
export const fieldId = (path: Path) => `f-${path.join(".")}`;

// ── Grouping a section's top-level fields into cards ─────────────────────────────

export type Group = { id: string; title: string; keys: string[] };

const HEADER = new Set(["kicker", "title", "intro", "tagline"]);
const PREFIX_TITLE: Record<string, string> = {
  smoke: "7 to Smoke", fee: "Fee box", fight: "Fight card", how: "How to enter", numbers: "Numbers",
  dates: "Dates & city", city: "Dates & city", info: "Info lines", countdown: "Countdown", news: "News strip", sponsors: "Sponsors strip",
  venue: "Venue", rundown: "Rundown", travel: "Travel link", categories: "Categories link", battle: "Battle rules", conduct: "Code of conduct",
  refund: "Refunds", now: "Now on stage", next: "Up next", stream: "Stream", brackets: "Brackets", bracket: "Brackets", rounds: "Brackets",
  photo: "Photo", crew: "Crew", timeline: "Timeline", history: "Timeline", cta: "Call to action", shot: "Credits",
  dancers: "Dancers", status: "Status box", spectators: "Spectators", rsvp: "Spectators", form: "RSVP form", payment: "Payment",
  guests: "International guests", email: "Email", instagram: "Instagram", search: "Search", empty: "Search",
  label: "Card labels", footnote: "Footnotes", list: "Categories", items: "Items", posts: "Posts", blocks: "Blocks", years: "Photos by year", tiers: "Sponsor tiers", groups: "Groups",
};

/** Hand-made groups where key prefixes don't tell the story. */
const OVERRIDE: Partial<Record<ContentKey, Group[]>> = {
  brand: [
    { id: "logo", title: "Logo", keys: ["logo", "lightLogo"] },
    { id: "hero", title: "Home banner", keys: ["heroLogo", "heroLogoBlack", "heroYear"] },
    { id: "crew", title: "Organizer", keys: ["organizer", "crewLogo"] },
    { id: "icons", title: "Browser tab & link previews", keys: ["faviconImage", "shareImage"] },
    { id: "names", title: "Names", keys: ["name", "eventName"] },
  ],
  settings: [
    { id: "when", title: "When & where", keys: ["start", "startDate", "endDate", "dates", "city", "venueName"] },
    { id: "fees", title: "Fees", keys: ["feeIdr", "feeShort", "feeUsd"] },
    { id: "signups", title: "Sign-ups", keys: ["rsvpOpen", "googleLogin"] },
    { id: "contact", title: "Contact", keys: ["email", "instagram"] },
    { id: "seo", title: "Search & sharing", keys: ["siteTitle", "siteDescription"] },
    { id: "footer", title: "Footer", keys: ["footerCrew", "footerCopyright", "footerRight"] },
  ],
  ui: [
    { id: "buttons", title: "Buttons & menu", keys: ["register", "account", "rsvp", "menu", "more", "language", "close"] },
    { id: "hero", title: "Hero & countdown", keys: ["presents", "venueSoon", "countdown", "unitDays", "unitHours", "unitMinutes", "unitSeconds"] },
    { id: "misc", title: "Everywhere else", keys: ["allCategories", "free", "day", "soon", "footerLine", "vs", "seeAllPhotos", "mapTitle", "mapPin", "streamTitle"] },
    { id: "a11y", title: "Screen readers & small controls", keys: ["skipToContent", "home", "switchLanguage", "pauseVideo", "playVideo", "backToTop"] },
  ],
  nav: [
    { id: "main", title: "Main menu", keys: ["main"] },
    { id: "more", title: "More links", keys: ["more"] },
  ],
  event: [
    { id: "header", title: "Page header", keys: ["kicker", "title", "intro"] },
    { id: "days", title: "Days & rundown", keys: ["days", "rundownNote"] },
    { id: "venue", title: "Venue", keys: ["venueTag", "venueCity", "venueBody", "venueMapUrl", "travelCta"] },
    { id: "cats", title: "Categories strip", keys: ["categoriesTag"] },
    { id: "meta", title: "Search & sharing", keys: ["meta"] },
  ],
  register: [
    { id: "header", title: "Page header", keys: ["kicker", "title", "intro"] },
    { id: "dancers", title: "Dancer steps", keys: ["dancersTag", "steps"] },
    { id: "status", title: "Status box", keys: ["statusLabel", "statusTitle", "statusBody", "statusButton", "statusButtonUrl", "statusNote"] },
    { id: "payment", title: "Payment details", keys: ["paymentInfo", "qrisImage", "paymentCheckNote"] },
    { id: "spectators", title: "Spectators", keys: ["spectatorsTag", "rsvpTitle", "rsvpBody"] },
    { id: "form", title: "RSVP form", keys: ["form"] },
    { id: "meta", title: "Search & sharing", keys: ["meta"] },
  ],
};

/** What a section's main list is called, where its key says little. */
const LIST_TITLE: Partial<Record<ContentKey, Record<string, string>>> = {
  faq: { groups: "Questions" }, lineup: { groups: "People" }, travel: { blocks: "Travel tips" }, merch: { items: "Products" },
  news: { posts: "Posts" }, about: { paragraphs: "Story" },
};

const prefix = (k: string) => k.match(/^[a-z]+/)?.[0] ?? k;
const stem = (p: string) => p.replace(/s$/, "");
const titleOf = (p: string) => PREFIX_TITLE[p] ?? PREFIX_TITLE[stem(p)] ?? PREFIX_TITLE[`${stem(p)}s`];

export function groupsFor(section: ContentKey, value: Json): Group[] {
  const keys = value && typeof value === "object" && !Array.isArray(value) ? Object.keys(value) : [];
  const fixed = OVERRIDE[section];
  if (fixed) {
    const used = new Set(fixed.flatMap((g) => g.keys));
    const rest = keys.filter((k) => !used.has(k));
    const out = fixed.map((g) => ({ ...g, keys: g.keys.filter((k) => keys.includes(k)) })).filter((g) => g.keys.length);
    return rest.length ? [...out, { id: "other", title: "Other", keys: rest }] : out;
  }
  const obj = value as Obj;
  const isScalar = (k: string) => typeof obj[k] !== "object" || isT(obj[k]);
  const header = keys.filter((k) => HEADER.has(k));
  const groups: Group[] = [];
  if (header.length) groups.push({ id: "header", title: "Page header", keys: header });
  let cur: { p: string; keys: string[] } | null = null;
  const runs: { p: string; keys: string[] }[] = [];
  for (const k of keys) {
    if (k === "meta" || HEADER.has(k)) continue;
    const p = prefix(k);
    if (cur && (stem(cur.p) === stem(p) || (titleOf(cur.p) && titleOf(cur.p) === titleOf(p)))) cur.keys.push(k);
    else runs.push((cur = { p, keys: [k] }));
  }
  // A lone text field usually labels whatever follows it (howToEnter → steps): fold it forward.
  for (let i = 0; i < runs.length - 1; i++) {
    if (runs[i].keys.length === 1 && isScalar(runs[i].keys[0]) && runs[i + 1].keys.some((k) => !isScalar(k))) {
      runs[i + 1] = { p: runs[i + 1].p, keys: [...runs[i].keys, ...runs[i + 1].keys] };
      runs[i].keys = [];
    }
  }
  for (const r of runs.filter((r) => r.keys.length)) {
    const lead = r.keys.find((k) => !isScalar(k));
    const title = (r.keys.length === 1 || lead ? LIST_TITLE[section]?.[lead ?? r.keys[0]] : undefined) ?? titleOf(r.p) ?? titleOf(prefix(r.keys[0])) ?? labelFor(lead ?? r.keys[0]);
    groups.push({ id: r.keys[0], title, keys: r.keys });
  }
  // Search & sharing is set once and rarely touched: last.
  if (keys.includes("meta")) groups.push({ id: "meta", title: "Search & sharing", keys: ["meta"] });
  return groups;
}

// ── Content scans for the overview ───────────────────────────────────────────────

const PLACEHOLDER = /lorem ipsum|\bTBA\b|placeholder|Rp—/i;

export type Hit = { path: Path; text: string };

/** Every text value that still reads like placeholder copy. */
export function placeholders(v: Json | undefined, path: Path = []): Hit[] {
  if (typeof v === "string") return PLACEHOLDER.test(v) ? [{ path, text: v }] : [];
  if (isT(v)) return PLACEHOLDER.test(v.en) || PLACEHOLDER.test(v.id) ? [{ path, text: v.en || v.id }] : [];
  if (Array.isArray(v)) return v.flatMap((x, i) => placeholders(x, [...path, i]));
  if (v && typeof v === "object") return Object.entries(v).flatMap(([k, x]) => placeholders(x, [...path, k]));
  return [];
}

/** Translated fields with English but no Indonesian (or the reverse). */
export function missingTranslations(v: Json | undefined, path: Path = []): Hit[] {
  if (isT(v)) return !!v.en.trim() !== !!v.id.trim() ? [{ path, text: v.en || v.id }] : [];
  if (Array.isArray(v)) return v.flatMap((x, i) => missingTranslations(x, [...path, i]));
  if (v && typeof v === "object") return Object.entries(v).flatMap(([k, x]) => missingTranslations(x, [...path, k]));
  return [];
}

/** Flat list of editable fields, for the jump-to palette. */
export function fieldIndex(v: Json | undefined, path: Path = []): { path: Path; label: string; text: string }[] {
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean" || isT(v)) {
    const named = [...path].reverse().filter((p) => typeof p === "string") as string[];
    const label = named.length ? labelFor(named[0]) : "Item";
    const text = isT(v) ? v.en : String(v);
    return [{ path, label, text }];
  }
  if (Array.isArray(v)) return v.flatMap((x, i) => fieldIndex(x, [...path, i]));
  if (v && typeof v === "object") return Object.entries(v).flatMap(([k, x]) => fieldIndex(x, [...path, k]));
  return [];
}

/** "Steps › 2 › Title" style trail for a path. */
export function trail(path: Path) {
  return path.map((p) => (typeof p === "number" ? `#${p + 1}` : labelFor(p))).join(" › ");
}

export function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
