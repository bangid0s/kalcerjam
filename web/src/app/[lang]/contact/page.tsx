import { tx } from "@/lib/i18n";
import { getLang, pageMeta } from "@/lib/meta";
import { getContent } from "@/lib/cms";
import { Ico, PageHeader } from "@/components/bits";

export const generateMetadata = ({ params }: PageProps<"/[lang]/contact">) => pageMeta(params, "/contact", "contact");

export default async function Contact({ params }: PageProps<"/[lang]/contact">) {
  const lang = await getLang(params);
  const { contact: k, settings: s } = await getContent();
  const x = (v: Parameters<typeof tx>[0]) => tx(v, lang);
  return (
    <>
      <PageHeader kicker={x(k.kicker)} title={x(k.title)} />
      <section className="mx-auto mt-16 grid max-w-7xl gap-12 px-4 md:grid-cols-2 md:px-8">
        <a href={`mailto:${s.email}`} className="group paper block p-6 transition-colors duration-200 hover:bg-ink hover:text-paper md:p-10">
          <p className="label flex items-center gap-2 opacity-70"><Ico name="mail" className="h-4 w-4" />{x(k.emailLabel)}</p>
          <p className="display mt-4 break-all text-[clamp(2rem,6vw,3.5rem)]">{s.email}</p>
          <p className="label mt-6 inline-flex items-center gap-2 group-hover:text-kj">{x(k.emailCta)} <Ico name="arrow" className="h-4 w-4 transition-transform group-hover:translate-x-1" /></p>
        </a>
        <a href={`https://instagram.com/${s.instagram}`} target="_blank" rel="noreferrer" className="group block rounded-2xl bg-kj p-6 transition-colors duration-200 hover:bg-ink hover:text-paper md:p-10">
          <p className="label flex items-center gap-2 opacity-70"><Ico name="instagram" className="h-4 w-4" />{x(k.instagramLabel)}</p>
          <p className="display mt-4 text-[clamp(2.5rem,8vw,5rem)]">@{s.instagram}</p>
          <p className="label mt-6 inline-flex items-center gap-2 group-hover:text-kj">{x(k.instagramCta)} <Ico name="arrow" className="h-4 w-4 transition-transform group-hover:translate-x-1" /></p>
        </a>
      </section>
    </>
  );
}
