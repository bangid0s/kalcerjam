import Link from "next/link";
import { href, tx, type Lang } from "@/lib/i18n";
import type { Content } from "@/lib/content";
import type { Brand } from "@/lib/brand";
import { CrewLogo, Ico, Logo } from "./bits";

export function Footer({ lang, c, brand }: { lang: Lang; c: Content; brand: Brand }) {
  const s = c.settings;
  return (
    <footer className="mt-24 bg-ink text-paper md:mt-32">
      <div className="mx-auto max-w-7xl px-4 py-16 md:px-8 md:py-24">
        <p className="display max-w-5xl text-balance text-[clamp(2.75rem,8vw,7rem)]">{tx(c.ui.footerLine, lang)}</p>
        <div className="mt-14 grid gap-12 border-t border-paper/15 pt-10 md:grid-cols-[1.4fr_1fr_1fr]">
          <div className="flex flex-col items-start gap-6">
            <Logo src={brand.logo} alt={brand.name} className="w-48" />
            <CrewLogo src={brand.crewLogo} alt={brand.organizer} className="w-14" />
          </div>
          <nav aria-label="Footer">
            <ul className="grid grid-cols-2 gap-x-6 gap-y-1">
              {[...c.nav.main, ...c.nav.more].map((n) => (
                <li key={n.path}>
                  <Link href={href(lang, n.path)} className="label inline-block py-1.5 text-paper/75 transition-colors hover:text-kj">{tx(n.label, lang)}</Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="space-y-3">
            <a href={`https://instagram.com/${s.instagram}`} target="_blank" rel="noreferrer" className="display flex items-center gap-3 text-3xl transition-colors hover:text-kj">
              <Ico name="instagram" className="h-7 w-7" />@{s.instagram}
            </a>
            <a href={`mailto:${s.email}`} className="label flex items-center gap-2 py-1 text-paper/75 transition-colors hover:text-kj">
              <Ico name="mail" className="h-4 w-4" />{s.email}
            </a>
            <p className="label text-paper/60">{s.footerCrew}</p>
          </div>
        </div>
        <div className="label mt-12 flex flex-wrap justify-between gap-2 border-t border-paper/10 pt-6 text-paper/55">
          <span>{s.footerCopyright}</span>
          <span>{s.footerRight}</span>
        </div>
      </div>
    </footer>
  );
}
