"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { href, swapLang, tx, type Lang, type T } from "@/lib/i18n";
import type { NavItem } from "@/lib/content";
import type { Brand } from "@/lib/brand";
import { Ico, Logo } from "./bits";

type NavUi = { register: T; account: T; menu: T; close: T; home: T; switchLanguage: T };

export function Nav({ lang, nav, navMore, ui, brand }: { lang: Lang; nav: NavItem[]; navMore: NavItem[]; ui: NavUi; brand: Brand }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const other: Lang = lang === "en" ? "id" : "en";
  const bare = pathname.replace(/^\/id(?=\/|$)/, "") || "/";
  const isActive = (path: string) => bare === path || (path !== "/2027" && path !== "/" && bare.startsWith(`${path}/`));

  // Close the menu whenever the page changes (a link inside it was followed).
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(false);
  }

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    if (!open) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      toggle.current?.focus();
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <>
      <header className={`fixed inset-x-3 top-3 z-50 mx-auto max-w-7xl rounded-2xl bg-ink text-paper transition-shadow duration-300 ${scrolled || open ? "shadow-[0_10px_30px_-10px_rgb(0_0_0/.45)]" : ""}`}>
        <div className="flex items-center justify-between gap-4 px-3 py-2 md:px-5">
          <Link href={href(lang, "/")} aria-label={`${brand.name} — ${tx(ui.home, lang)}`} className="-m-1 rounded-lg p-1">
            <Logo src={brand.logo} alt={brand.name} priority className="max-h-11 w-28 md:w-32" />
          </Link>

          <nav className="hidden items-center gap-0.5 lg:flex" aria-label="Main">
            {nav.map((n) => {
              const active = isActive(n.path);
              return (
                <Link key={n.path} href={href(lang, n.path)} aria-current={active ? "page" : undefined}
                  className={`label relative rounded-lg px-3 py-2.5 transition-colors duration-200 ${active ? "text-kj" : "text-paper/75 hover:bg-paper/10 hover:text-paper"}`}>
                  {n.path === "/live" && <span aria-hidden className="mr-1.5 inline-block h-2 w-2 rounded-full bg-stamp align-middle motion-safe:animate-pulse" />}
                  {tx(n.label, lang)}
                  {active && <span aria-hidden className="absolute inset-x-3 -bottom-0.5 h-0.5 rounded-full bg-kj" />}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5">
            <Link href={swapLang(pathname, other)} hrefLang={other} lang={other} title={tx(ui.switchLanguage, lang)}
              className="label grid h-11 min-w-11 place-items-center rounded-lg px-2 text-paper/75 transition-colors hover:bg-paper/10 hover:text-kj"
              aria-label={tx(ui.switchLanguage, lang)}>
              {other.toUpperCase()}
            </Link>
            <Link href="/dashboard" className="label hidden h-11 items-center rounded-lg px-3 text-paper/75 transition-colors hover:bg-paper/10 hover:text-kj sm:inline-flex">{tx(ui.account, lang)}</Link>
            <Link href={href(lang, "/register")} className="btn btn-kj hidden !px-4 !py-2.5 !text-base sm:inline-flex">{tx(ui.register, lang)}</Link>
            <button ref={toggle} type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="mobile-menu"
              className="grid h-11 w-11 place-items-center rounded-lg text-paper transition-colors hover:bg-paper/10 lg:hidden">
              <Ico name={open ? "x" : "menu"} className="h-6 w-6" />
              <span className="sr-only">{tx(open ? ui.close : ui.menu, lang)}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile: full-screen menu */}
      <div id="mobile-menu" hidden={!open} className="kj-menu fixed inset-0 z-40 overflow-y-auto bg-ink pb-10 pt-24 text-paper lg:hidden">
        <nav className="relative px-4" aria-label="Mobile">
          <ul>
            {[...nav, ...navMore].map((n, i) => {
              const active = isActive(n.path);
              return (
                <li key={n.path} style={{ animationDelay: `${Math.min(i, 10) * 25}ms` }} className="kj-menu-item">
                  <Link href={href(lang, n.path)} aria-current={active ? "page" : undefined} onClick={() => setOpen(false)}
                    className={`display flex items-center justify-between border-b border-paper/15 py-3 text-[clamp(2rem,9vw,3.25rem)] transition-colors hover:text-kj ${active ? "text-kj" : ""}`}>
                    {tx(n.label, lang)}
                    {n.path === "/live" && <span aria-hidden className="h-3 w-3 rounded-full bg-stamp motion-safe:animate-pulse" />}
                  </Link>
                </li>
              );
            })}
          </ul>
          <div className="mt-8 grid gap-3 sm:grid-cols-2">
            <Link href={href(lang, "/register")} onClick={() => setOpen(false)} className="btn btn-kj w-full">{tx(ui.register, lang)}</Link>
            <Link href="/dashboard" className="btn btn-ghost w-full border-paper text-paper hover:!bg-paper hover:!text-ink">{tx(ui.account, lang)}</Link>
          </div>
        </nav>
      </div>
    </>
  );
}
