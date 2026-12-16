import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { Anton, Archivo } from "next/font/google";
import { isLang, locales } from "@/lib/i18n";
import { getContent } from "@/lib/cms";
import { Nav } from "@/components/Nav";
import { Footer } from "@/components/Footer";
import { BackToTop } from "@/components/client";
import { resolveBrand } from "@/lib/brand";
import { tx } from "@/lib/i18n";
import "../globals.css";

const anton = Anton({ weight: "400", subsets: ["latin"], variable: "--nf-anton" });
const archivo = Archivo({ subsets: ["latin"], variable: "--nf-archivo" });

export async function generateMetadata(): Promise<Metadata> {
  const { settings, brand } = await getContent();
  const b = resolveBrand(brand);
  return {
    metadataBase: new URL("https://kalcerjam.site"),
    title: { default: settings.siteTitle, template: `%s — ${b.eventName}` },
    description: settings.siteDescription,
    // Logo & brand in /admin: a custom tab icon and share image replace the built-in ones.
    ...(b.favicon ? { icons: { icon: b.favicon, apple: b.favicon } } : {}),
    // The share image itself is drawn by opengraph-image.tsx (custom upload or generated card).
    openGraph: { siteName: b.name, type: "website" },
    twitter: { card: "summary_large_image" },
  };
}

export const viewport: Viewport = { themeColor: "#0a0a0a" };

export function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

export default async function RootLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  const c = await getContent();
  const brand = resolveBrand(c.brand);
  // Site paths are all lowercase; a link typed as "/Gallery" in /admin would 404, so normalise it.
  const tidy = (items: typeof c.nav.main) => items.map((n) => (n.path.startsWith("/") ? { ...n, path: n.path.toLowerCase() } : n));
  const nav = { main: tidy(c.nav.main), more: tidy(c.nav.more) };
  return (
    <html lang={lang} className={`${anton.variable} ${archivo.variable}`}>
      <body className="min-h-screen antialiased">
        <a href="#main" className="label sr-only z-[70] rounded-lg bg-kj px-4 py-3 text-ink focus:not-sr-only focus:fixed focus:left-3 focus:top-3">{tx(c.ui.skipToContent, lang)}</a>
        <Nav lang={lang} nav={nav.main} navMore={nav.more} ui={c.ui} brand={brand} />
        <main id="main">{children}</main>
        <Footer lang={lang} c={{ ...c, nav }} brand={brand} />
        <BackToTop label={tx(c.ui.backToTop, lang)} />
      </body>
    </html>
  );
}
