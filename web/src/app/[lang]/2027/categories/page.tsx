import Link from "next/link";
import { href, tx } from "@/lib/i18n";
import { getLang, pageMeta } from "@/lib/meta";
import { getContent } from "@/lib/cms";
import type { Category } from "@/lib/content";
import { PageHeader } from "@/components/bits";
import { CategoryRoster } from "@/components/CategoryRoster";

export const generateMetadata = ({ params }: PageProps<"/[lang]/2027/categories">) => pageMeta(params, "/2027/categories", "categories");

export default async function Categories({ params }: PageProps<"/[lang]/2027/categories">) {
  const lang = await getLang(params);
  const c = await getContent();
  const p = c.categories;
  const x = (v: Parameters<typeof tx>[0]) => tx(v, lang);
  const rows: [string, (cat: Category) => string][] = [
    [x(p.labelFormat), (cat) => x(cat.format)],
    [x(p.labelUnit), (cat) => x(cat.unit)],
    [x(p.labelWho), (cat) => x(cat.eligibility)],
    [x(p.labelSlots), (cat) => x(cat.slots)],
    [x(p.labelPrize), (cat) => x(cat.prize)],
  ];
  return (
    <>
      <PageHeader kicker={x(p.kicker)} title={x(p.title)}>
        <p>{x(p.intro)}</p>
      </PageHeader>

      {c.event.days.map((d, di) => (
        <section key={d.n} className={`mx-auto max-w-7xl px-4 md:px-8 ${di === 0 ? "mt-14 md:mt-20" : "mt-24 md:mt-32"}`}>
          <h2 className="display flex flex-col gap-3 text-5xl md:text-7xl">
            <span className="label normal-case text-ink">{x(c.ui.day)} {d.n}, {d.date}</span>
            {x(d.title)}
          </h2>
          <div className="mt-10 grid gap-x-12 gap-y-14 md:grid-cols-2 xl:grid-cols-3">
            {p.list.filter((cat) => cat.day === d.n).map((cat) => (
              <article id={cat.slug} key={cat.slug} className="scroll-mt-28 border-t-2 border-ink pt-5 target:rounded-b-xl target:bg-white target:px-4 target:pb-4">
                <h3 className="display text-4xl">{cat.name}</h3>
                <p className="mt-3 text-ink/75">{x(cat.blurb)}</p>
                <dl className="mt-5">
                  {rows.map(([k, f]) => (
                    <div key={k} className="grid grid-cols-[5.5rem_1fr] gap-2 border-t border-ink/15 py-2.5 text-sm">
                      <dt className="label text-ink/60">{k}</dt>
                      <dd>{f(cat)}</dd>
                    </div>
                  ))}
                </dl>
                <CategoryRoster slug={cat.slug} label={x(p.labelRegistered)} more={x(p.labelShowAll)} />
                <div className="flex gap-6 border-t border-ink/15 pt-4">
                  <Link href={href(lang, "/2027/rules")} className="label inline-flex min-h-11 items-center text-ink/75 transition-colors hover:text-ink">{x(p.labelRules)}</Link>
                  <Link href={href(lang, "/register")} className="label inline-flex min-h-11 items-center text-ink underline decoration-2 underline-offset-4 transition-opacity hover:opacity-70">{x(c.ui.register)}</Link>
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
