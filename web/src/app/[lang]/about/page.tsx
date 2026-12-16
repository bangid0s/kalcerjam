import Link from "next/link";
import { href, tx } from "@/lib/i18n";
import { getLang, pageMeta } from "@/lib/meta";
import { getContent } from "@/lib/cms";
import { defaults } from "@/lib/content";
import { CrewLogo, PageHeader, Photo, SectionTag } from "@/components/bits";
import { resolveBrand } from "@/lib/brand";

export const generateMetadata = ({ params }: PageProps<"/[lang]/about">) => pageMeta(params, "/about", "about");

export default async function About({ params }: PageProps<"/[lang]/about">) {
  const lang = await getLang(params);
  const { about: a, gallery, ui, brand: rawBrand } = await getContent();
  const brand = resolveBrand(rawBrand);
  const x = (v: Parameters<typeof tx>[0]) => tx(v, lang);
  // An empty photo saved in /admin falls back to the built-in one (crew matched by name).
  const photo = a.photo || defaults.about.photo;
  const crewPhoto = (m: { name: string; photo: string }) => m.photo || defaults.about.crew.find((d) => d.name === m.name)?.photo || "";
  // Each timeline year shows a few photos from that year's gallery, linking to it.
  const yearPhotos = (year: string) => gallery.years.find((y) => y.year === year)?.photos.filter((p) => p.image) ?? [];
  const more = (n: number) => x(ui.seeAllPhotos).replace("{n}", String(n));
  return (
    <>
      <PageHeader kicker={x(a.kicker)} title={x(a.title)}>
        <p>{x(a.intro)}</p>
      </PageHeader>

      <section className="mx-auto mt-14 grid max-w-7xl gap-12 px-4 md:mt-20 md:px-8 lg:grid-cols-2">
        <div className="space-y-5 text-lg text-ink/85">
          <p className="display text-5xl text-ink md:text-6xl">{x(a.tagline)}</p>
          {a.paragraphs.map((p, i) => <p key={i}>{x(p)}</p>)}
        </div>
        <div className="relative">
          <Photo src={photo || undefined} alt={x(a.photoAlt)} credit={a.photoCredit} className="aspect-[4/3]" />
        </div>
      </section>

      <section className="mx-auto mt-24 max-w-7xl px-4 md:mt-32 md:px-8">
        <SectionTag>{x(a.crewTag)}</SectionTag>
        <CrewLogo src={brand.crewLogo} alt={brand.organizer} className="mt-10 w-40 md:w-52" />
        <div className="mt-10 grid gap-x-6 gap-y-10 sm:grid-cols-3">
          {a.crew.map((m, i) => (
            <div key={i}>
              <Photo src={crewPhoto(m) || undefined} alt={m.name} className="aspect-square" />
              <p className="display pt-3 text-4xl">{m.name}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto mt-24 max-w-7xl px-4 md:mt-32 md:px-8">
        <SectionTag>{x(a.timelineTag)}</SectionTag>
        <ol className="mt-10 border-l-2 border-ink/20">
          {a.history.map((h, i) => (
            <li key={i} className="relative pb-12 pl-8 md:pl-12">
              <span className="absolute -left-[7px] top-1 h-3 w-3 bg-kj" aria-hidden />
              <p className="label text-ink">{h.year}</p>
              <h3 className="display mt-2 text-4xl md:text-5xl">{x(h.title)}</h3>
              <p className="mt-2 max-w-xl text-ink/75">{x(h.body)}</p>
              {yearPhotos(h.year).length > 0 && (
                <Link href={href(lang, `/gallery#y${h.year}`)} className="group mt-6 block max-w-3xl">
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {yearPhotos(h.year).slice(0, 4).map((p, j) => (
                      <Photo key={j} src={p.image} alt={p.alt} className={`aspect-square transition-opacity group-hover:opacity-90 ${j === 3 ? "max-sm:hidden" : ""}`} />
                    ))}
                  </div>
                  <span className="label mt-3 inline-flex items-center gap-1.5 text-ink underline-offset-4 group-hover:underline">{more(yearPhotos(h.year).length)} <span aria-hidden className="transition-transform group-hover:translate-x-1">→</span></span>
                </Link>
              )}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
