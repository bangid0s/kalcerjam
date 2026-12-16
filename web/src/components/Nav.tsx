"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { href, swapLang, tx, type Lang, type T } from "@/lib/i18n";
import type { NavItem } from "@/lib/content";
import type { Brand } from "@/lib/brand";
import { Ico, Logo } from "./bits";

type NavUi = { register: T; account: T; menu: T; more: T; language: T; close: T; home: T; switchLanguage: T };

const LiveDot = ({ className = "" }: { className?: string }) => (
  <span aria-hidden className={`relative inline-flex h-2 w-2 ${className}`}>
    <span className="absolute inset-0 rounded-full bg-stamp opacity-70 motion-safe:animate-ping" />
    <span className="relative h-2 w-2 rounded-full bg-stamp" />
  </span>
);

/** EN | ID switch: both languages always visible, the current one filled. */
function LangToggle({ lang, pathname, label, dark = true, size = "sm" }: { lang: Lang; pathname: string; label: string; dark?: boolean; size?: "sm" | "lg" }) {
  const h = size === "lg" ? "h-12 px-5" : "h-9 px-2.5";
  return (
    <div role="group" aria-label={label} className={`label inline-flex shrink-0 rounded-full p-1 ${dark ? "bg-paper/10" : "bg-ink/10"}`}>
      {(["en", "id"] as const).map((l) => (
        <Link key={l} href={swapLang(pathname, l)} hrefLang={l} lang={l} aria-current={l === lang ? "true" : undefined}
          className={`grid ${h} place-items-center rounded-full transition-colors duration-200 ${l === lang ? "bg-kj text-ink" : dark ? "text-paper/70 hover:text-paper" : "text-ink/70 hover:text-ink"}`}>
          {l.toUpperCase()}
        </Link>
      ))}
    </div>
  );
}

export function Nav({ lang, nav, navMore, ui, brand }: { lang: Lang; nav: NavItem[]; navMore: NavItem[]; ui: NavUi; brand: Brand }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false); // mobile sheet
  const [more, setMore] = useState(false); // desktop "More" dropdown
  const [scrolled, setScrolled] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const moreBox = useRef<HTMLLIElement>(null);
  const moreBtn = useRef<HTMLButtonElement>(null);
  const x = (v: T) => tx(v, lang);
  const bare = pathname.replace(/^\/id(?=\/|$)/, "") || "/";
  const isActive = (path: string) => bare === path || (path !== "/2027" && path !== "/" && bare.startsWith(`${path}/`));
  const moreActive = navMore.some((n) => isActive(n.path));

  // Close both menus whenever the page changes.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(false);
    setMore(false);
  }

  // Mobile sheet: lock scroll, Esc closes, Tab stays inside, focus starts on the first link.
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    if (!open) return;
    const panel = sheet.current;
    panel?.querySelector<HTMLElement>("a")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        toggle.current?.focus();
        return;
      }
      if (e.key !== "Tab" || !panel) return;
      const items = [toggle.current, ...panel.querySelectorAll<HTMLElement>("a,button")].filter(Boolean) as HTMLElement[];
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [open]);

  // Desktop dropdown: closes on outside click and Esc.
  useEffect(() => {
    if (!more) return;
    const onDown = (e: PointerEvent) => { if (!moreBox.current?.contains(e.target as Node)) setMore(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setMore(false); moreBtn.current?.focus(); } };
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); window.removeEventListener("keydown", onKey); };
  }, [more]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const pill = (active: boolean) =>
    `label relative inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 transition-colors duration-200 ${active ? "bg-kj text-ink" : "text-paper/80 hover:bg-paper/10 hover:text-paper"}`;

  return (
    <>
      <header className={`fixed inset-x-2 top-2 z-50 mx-auto max-w-7xl rounded-[1.25rem] bg-ink text-paper transition-[box-shadow,top] duration-300 sm:inset-x-3 sm:top-3 ${scrolled || open ? "shadow-[0_12px_32px_-12px_rgb(0_0_0/.55)]" : ""}`}>
        <div className={`flex items-center gap-3 px-3 transition-[padding] duration-300 md:px-4 ${scrolled ? "py-1.5" : "py-2.5"}`}>
          <Link href={href(lang, "/")} aria-label={`${brand.name} — ${x(ui.home)}`} className="-m-1 mr-auto shrink-0 rounded-lg p-1 lg:mr-0">
            <Logo src={brand.logo} alt={brand.name} priority className={`transition-[width] duration-300 ${scrolled ? "w-24 md:w-28" : "w-28 md:w-32"}`} />
          </Link>

          {/* Desktop: main pages as pills, the rest under More */}
          <nav aria-label="Main" className="mx-auto hidden lg:block">
            <ul className="flex items-center gap-0.5 rounded-full bg-paper/[.06] p-1">
              {nav.map((n) => {
                const active = isActive(n.path);
                return (
                  <li key={n.path}>
                    <Link href={href(lang, n.path)} aria-current={active ? "page" : undefined} className={pill(active)}>
                      {n.path === "/live" && <LiveDot />}
                      {x(n.label)}
                    </Link>
                  </li>
                );
              })}
              {navMore.length > 0 && (
                <li className="relative" ref={moreBox}>
                  <button ref={moreBtn} type="button" aria-expanded={more} aria-controls="nav-more" onClick={() => setMore((m) => !m)}
                    className={`${pill(moreActive)} ${more && !moreActive ? "bg-paper/10 text-paper" : ""}`}>
                    {x(ui.more)}
                    <Ico name="down" className={`h-4 w-4 transition-transform duration-200 ${more ? "rotate-180" : ""}`} />
                  </button>
                  <div id="nav-more" hidden={!more}
                    className="kj-drop absolute right-0 top-[calc(100%+.75rem)] w-[22rem] rounded-2xl bg-ink p-2 shadow-[0_24px_48px_-16px_rgb(0_0_0/.6)] ring-1 ring-paper/10">
                    <ul className="grid grid-cols-2 gap-1">
                      {navMore.map((n) => {
                        const active = isActive(n.path);
                        return (
                          <li key={n.path}>
                            <Link href={href(lang, n.path)} aria-current={active ? "page" : undefined} onClick={() => setMore(false)}
                              className={`group flex items-center justify-between rounded-xl px-3.5 py-3 transition-colors duration-200 ${active ? "bg-kj text-ink" : "hover:bg-paper/10"}`}>
                              <span className="display text-xl">{x(n.label)}</span>
                              <Ico name="arrow" className={`h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5 ${active ? "" : "text-paper/40 group-hover:text-kj"}`} />
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </li>
              )}
            </ul>
          </nav>

          <div className="flex shrink-0 items-center gap-1.5">
            <div className="hidden lg:block"><LangToggle lang={lang} pathname={pathname} label={x(ui.language)} /></div>
            <Link href="/dashboard" className="label hidden h-10 items-center gap-1.5 rounded-full px-3 text-paper/80 transition-colors hover:bg-paper/10 hover:text-paper lg:inline-flex">
              <Ico name="user" className="h-4 w-4" />{x(ui.account)}
            </Link>
            <Link href={href(lang, "/register")} className={`btn btn-kj !min-h-10 !px-4 !py-2 !text-base ${open ? "max-lg:invisible" : ""}`}>{x(ui.register)}</Link>
            <button ref={toggle} type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="mobile-menu"
              className="grid h-11 w-11 place-items-center rounded-full bg-paper/10 text-paper transition-colors hover:bg-paper/20 lg:hidden">
              <Ico name={open ? "x" : "menu"} className="h-5 w-5" />
              <span className="sr-only">{x(open ? ui.close : ui.menu)}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile: main pages big, the rest as a compact grid, actions pinned at the bottom */}
      <div id="mobile-menu" ref={sheet} hidden={!open} role="dialog" aria-modal="true" aria-label={x(ui.menu)}
        className="kj-menu fixed inset-0 z-40 flex flex-col bg-ink text-paper lg:hidden">
        <nav aria-label="Mobile" className="flex-1 overflow-y-auto px-4 pb-6 pt-24">
          <ul>
            {nav.map((n, i) => {
              const active = isActive(n.path);
              return (
                <li key={n.path} className="kj-menu-item" style={{ animationDelay: `${i * 30}ms` }}>
                  <Link href={href(lang, n.path)} aria-current={active ? "page" : undefined} onClick={() => setOpen(false)}
                    className={`group flex items-baseline gap-4 border-b border-paper/10 py-2.5 transition-colors ${active ? "text-kj" : "hover:text-kj"}`}>
                    <span className="label w-6 shrink-0 text-paper/45 tabular-nums">{String(i + 1).padStart(2, "0")}</span>
                    <span className="display flex-1 text-[clamp(2.25rem,11vw,3.5rem)]">{x(n.label)}</span>
                    {n.path === "/live" && <LiveDot className="self-center" />}
                    {active && <span aria-hidden className="h-2.5 w-2.5 self-center rounded-full bg-kj" />}
                  </Link>
                </li>
              );
            })}
          </ul>

          {navMore.length > 0 && (
            <div className="kj-menu-item mt-8" style={{ animationDelay: `${nav.length * 30}ms` }}>
              <p className="label text-paper/55">{x(ui.more)}</p>
              <ul className="mt-3 grid grid-cols-2 gap-2">
                {navMore.map((n) => {
                  const active = isActive(n.path);
                  return (
                    <li key={n.path}>
                      <Link href={href(lang, n.path)} aria-current={active ? "page" : undefined} onClick={() => setOpen(false)}
                        className={`label flex min-h-12 items-center justify-between rounded-xl px-4 transition-colors ${active ? "bg-kj text-ink" : "bg-paper/[.07] hover:bg-paper/15"}`}>
                        {x(n.label)}
                        <Ico name="arrow" className={`h-3.5 w-3.5 ${active ? "" : "text-paper/40"}`} />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="kj-menu-item mt-8 flex items-center justify-between gap-3" style={{ animationDelay: `${(nav.length + 1) * 30}ms` }}>
            <p className="label text-paper/55">{x(ui.language)}</p>
            <LangToggle lang={lang} pathname={pathname} label={x(ui.language)} size="lg" />
          </div>
        </nav>

        <div className="grid grid-cols-2 gap-2 border-t border-paper/10 bg-ink px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
          <Link href="/dashboard" className="btn w-full border-paper/30 !text-base text-paper hover:bg-paper hover:text-ink">
            <Ico name="user" className="h-4 w-4" />{x(ui.account)}
          </Link>
          <Link href={href(lang, "/register")} onClick={() => setOpen(false)} className="btn btn-kj w-full !text-base">{x(ui.register)}</Link>
        </div>
      </div>
    </>
  );
}
