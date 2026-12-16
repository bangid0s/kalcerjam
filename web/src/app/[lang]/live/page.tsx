import { tx } from "@/lib/i18n";
import { getLang, pageMeta } from "@/lib/meta";
import { getContent } from "@/lib/cms";
import { PageHeader } from "@/components/bits";
import { LiveBoard } from "@/components/LiveBoard";

export const generateMetadata = ({ params }: PageProps<"/[lang]/live">) => pageMeta(params, "/live", "live");

export default async function Live({ params }: PageProps<"/[lang]/live">) {
  const lang = await getLang(params);
  const { live: l, ui } = await getContent();
  const x = (v: Parameters<typeof tx>[0]) => tx(v, lang);

  // Only render the player once a stream link is set in the CMS.
  const stream = l.streamUrl ? (
    <iframe src={l.streamUrl} title={x(ui.streamTitle)} className="mt-6 aspect-video w-full rounded-2xl border-0 bg-ink-2" allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen />
  ) : null;

  // Shown until the team draws the first heat; then LiveBoard switches to real data.
  // Brackets and 7 to Smoke boards only appear once real data exists (see LiveBoard).
  const preview = (
    <>
      <section className="mx-auto mt-16 max-w-7xl px-4 md:px-8">
        <div className="grid gap-px overflow-hidden rounded-2xl bg-ink text-paper md:grid-cols-[1.6fr_1fr]">
          <div className="bg-ink p-6">
            <p className="label flex items-center gap-2 text-stamp"><span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-stamp" />{x(l.nowLabel)} · {l.nowRound}</p>
            <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-3">
              <p className="display text-[clamp(2.2rem,7vw,4.5rem)]">{l.nowA}</p>
              <p className="display text-2xl text-kj">{x(ui.vs)}</p>
              <p className="display text-right text-[clamp(2.2rem,7vw,4.5rem)]">{l.nowB}</p>
            </div>
          </div>
          <div className="bg-ink-2 p-6">
            <p className="label text-paper/60">{x(l.nextLabel)}</p>
            {l.next.map((m, i) => (
              <p key={i} className={i === 0 ? "display mt-3 text-3xl" : "display mt-1 text-xl text-paper/60"}>
                {m.a} <span className={i === 0 ? "text-kj" : ""}>{x(ui.vs)}</span> {m.b}
              </p>
            ))}
          </div>
        </div>
        {stream}
      </section>

      <p className="label mx-auto mt-10 max-w-7xl px-4 text-ink/60 md:px-8">{x(l.footnote)}</p>
    </>
  );

  return (
    <>
      <PageHeader kicker={x(l.kicker)} title={x(l.title)} />
      <LiveBoard
        preview={preview}
        copy={{ vs: x(ui.vs), nowLabel: x(l.nowLabel), nextLabel: x(l.nextLabel), bracketsTag: x(l.bracketsTag), smokeTag: x(l.smokeTag), footnote: x(l.footnoteLive), stream }}
      />
    </>
  );
}
