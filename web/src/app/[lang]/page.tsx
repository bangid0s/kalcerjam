import Link from "next/link";
import { href, tx } from "@/lib/i18n";
import { getLang } from "@/lib/meta";
import { getContent } from "@/lib/cms";
import { SectionTag, SponsorLogo } from "@/components/bits";
import { Countdown, HeroBackdrop } from "@/components/client";
import { resolveBrand } from "@/lib/brand";
import { youtubeId, youtubeBackgroundSrc, youtubeStart } from "@/lib/youtube";

const wrap = "mx-auto max-w-7xl px-4 md:px-8";
const h2 = "display text-[clamp(3rem,9vw,6rem)]";
const card = "rounded-2xl p-6 md:p-10";

/** Full-bleed image and/or muted looping YouTube video behind the hero, tinted with Kalcer green. */
function HeroMedia({ image, video, videoStart, overlay, labels }: { image: string; video: string; videoStart: number; overlay: number; labels: { pause: string; play: string } }) {
  const id = youtubeId(video);
  // Start time: the admin field wins; otherwise the link's own ?t=34.
  const start = Number.isFinite(videoStart) && videoStart > 0 ? Math.floor(videoStart) : youtubeStart(video);
  if (!id && !image) return null;
  const tint = Math.min(100, Math.max(0, Number.isFinite(overlay) ? overlay : 60)) / 100;
  return <HeroBackdrop image={image} video={id ? youtubeBackgroundSrc(id, start) : ""} start={start} tint={tint} labels={labels} />;
}

export default async function Home({ params }: PageProps<"/[lang]">) {
  const lang = await getLang(params);
  const c = await getContent();
  const { settings: s, home: h, register: r, ui } = c;
  const brand = resolveBrand(c.brand);
  const x = (v: Parameters<typeof tx>[0]) => tx(v, lang);
  const days = c.event.days;
  const sp = c.sponsors;
  const tiers = sp.tiers.filter((t) => t.logos.length > 0);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Event",
    name: brand.eventName,
    startDate: s.startDate,
    endDate: s.endDate,
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    eventStatus: "https://schema.org/EventScheduled",
    location: { "@type": "Place", name: s.venueName, address: { "@type": "PostalAddress", addressLocality: "Semarang", addressCountry: "ID" } },
    organizer: { "@type": "Organization", name: brand.organizer, url: "https://kalcerjam.site" },
    isAccessibleForFree: true,
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />

      {/* ───── HERO: logo over the year, then one ink band that answers when / where / how long / what next. ───── */}
      <section className="relative isolate overflow-hidden bg-kj pt-24 md:pt-28">
        <HeroMedia image={h.hero.image} video={h.hero.video} videoStart={h.hero.videoStart} overlay={h.hero.overlay} labels={{ pause: x(ui.pauseVideo), play: x(ui.playVideo) }} />
        <div className={`${wrap} ${youtubeId(h.hero.video) ? "pb-16 md:pb-20" : "pb-8 md:pb-12"}`}>
          <div className="flex items-center justify-end gap-3">
            <p className="label text-right">{x(ui.presents)}</p>
            <span aria-hidden className="h-9 w-[4.5rem] [background:repeating-conic-gradient(var(--color-ink)_0_25%,transparent_0_50%)_0_0/18px_18px]" />
          </div>
          <div className="mx-auto max-w-5xl">
            {brand.heroYear && <p aria-hidden className="display mt-2 select-none text-center text-[clamp(7rem,30vw,22rem)] leading-[.82] text-white">{brand.heroYear}</p>}
            <h1 className={`relative ${brand.heroYear ? "-mt-[19%]" : "mt-6"}`}>
              <span className="sr-only">{brand.eventName}</span>
              {/* eslint-disable-next-line @next/next/no-img-element -- CMS image from any host, transparent art */}
              <img src={brand.heroLogo} alt="" width={900} height={375} fetchPriority="high"
                className={`block h-auto max-h-[60vh] w-full object-contain ${brand.heroLogoBlack ? "brightness-0" : ""} ${brand.heroYear ? "[mask-image:linear-gradient(#000_78%,transparent)]" : ""}`} />
            </h1>
          </div>

          {/* The facts a first-time visitor needs, in reading order: when, where, how long, then the two ways in. */}
          <div className="relative mt-6 grid gap-x-10 gap-y-7 rounded-2xl bg-ink p-6 text-paper sm:grid-cols-2 md:p-8 lg:grid-cols-[auto_auto_1fr_auto] lg:items-end">
            <div>
              <p className="label text-paper/60">{x(h.datesLabel)}</p>
              <p className="display mt-2 text-4xl md:text-5xl">{s.dates}</p>
            </div>
            <div>
              <p className="label text-paper/60">{x(h.cityLabel)}</p>
              <p className="mt-2 flex flex-wrap items-end gap-x-3 gap-y-2">
                <span className="display text-4xl md:text-5xl">{s.city}</span>
                <span className="label mb-1 rounded-full bg-kj px-2.5 py-1 text-ink">{x(ui.free)}</span>
              </p>
            </div>
            <div className="sm:col-span-2 lg:col-span-1 lg:justify-self-center">
              <p className="label mb-2 text-paper/60">{x(ui.countdown)}</p>
              <Countdown inline to={s.start} units={[x(ui.unitDays), x(ui.unitHours), x(ui.unitMinutes), x(ui.unitSeconds)]} />
            </div>
            <div className="grid gap-2 sm:col-span-2 sm:grid-cols-2 lg:col-span-1 lg:grid-cols-1">
              <Link href={href(lang, "/register")} className="btn btn-kj">{x(ui.register)}</Link>
              <Link href={href(lang, "/register#rsvp")} className="btn border-paper/40 text-paper hover:border-paper hover:bg-paper hover:text-ink">{x(ui.rsvp)}</Link>
            </div>
            {h.infoLines.length > 0 && (
              <ul className="flex flex-col gap-1.5 border-t border-paper/15 pt-5 text-sm text-paper/70 sm:col-span-2 lg:col-span-4 lg:flex-row lg:flex-wrap lg:gap-x-8">
                {h.infoLines.map((l, i) => <li key={i} className="flex items-baseline gap-2"><span aria-hidden className="h-1.5 w-1.5 shrink-0 -translate-y-0.5 rounded-full bg-kj" />{x(l)}</li>)}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* ───── WHAT HAPPENS: the two days, then the format that headlines them. ───── */}
      <section className={`${wrap} mt-20 md:mt-28`}>
        <SectionTag>{x(h.fightTag)}</SectionTag>
        <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_auto] lg:items-end">
          <h2 className={h2}>{x(h.fightTitle1)}<br />{x(h.fightTitle2)}</h2>
          {h.numbers.length > 0 && (
            <dl aria-label={x(h.numbersTitle)} className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4 lg:pb-3">
              {h.numbers.map((n, i) => (
                <div key={i} className="flex flex-col-reverse border-t-2 border-ink pt-2">
                  <dt className="label mt-1 text-ink/70">{x(n.label)}</dt>
                  <dd className="display text-4xl">{n.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>

        <div className="mt-10 grid gap-4 lg:grid-cols-2">
          {days.map((d, di) => {
            const dark = di % 2 === 0;
            return (
              <article key={d.n} className={`${card} ${dark ? "bg-ink text-white" : "bg-kj"}`}>
                <p className={`label ${dark ? "text-kj" : ""}`}>{x(ui.day)} {d.n}, {d.date}</p>
                <h3 className="display mt-2 text-5xl md:text-6xl">{x(d.title)}</h3>
                <ul className="mt-8">
                  {c.categories.list.filter((cat) => cat.day === d.n).map((cat) => (
                    <li key={cat.slug} className={`flex items-baseline justify-between gap-3 border-t py-3.5 ${dark ? "border-white/20" : "border-ink/25"}`}>
                      <span className="display text-2xl md:text-3xl">{cat.name}</span>
                      <span className="label shrink-0 text-right opacity-70">{x(cat.unit)}</span>
                    </li>
                  ))}
                </ul>
              </article>
            );
          })}
        </div>
        <Link href={href(lang, "/2027/categories")} className="btn btn-ghost mt-6">{x(ui.allCategories)}</Link>

        {/* 7 to Smoke sits inside this section: it explains the headline format, it is not a new topic. */}
        <div className="mt-16 grid gap-8 border-t-2 border-ink pt-10 md:mt-20 lg:grid-cols-[1fr_1.1fr] lg:items-center lg:gap-16">
          <div>
            <p className="label flex items-center gap-2"><span aria-hidden className="h-2.5 w-2.5 rounded-sm bg-gold ring-1 ring-ink" />{x(h.smokeTag)}</p>
            <h3 className="display mt-3 text-[clamp(2.75rem,6vw,4.5rem)]">{x(h.smokeTitle)}</h3>
            <p className="mt-4 max-w-lg text-lg text-ink/75">{x(h.smokeBody)}</p>
          </div>
          <div>
            <div aria-hidden className="grid grid-cols-7 gap-1.5 md:gap-2">
              {Array.from({ length: 7 }, (_, i) => (
                <div key={i} className={`display grid aspect-square place-items-center rounded-lg text-3xl md:text-5xl ${i === 6 ? "bg-gold" : i < 4 ? "bg-ink text-kj" : "border border-ink/25 text-ink/35"}`}>{i + 1}</div>
              ))}
            </div>
            <p className="label mt-4 text-right text-ink/60">{x(h.smokeCaption)}</p>
          </div>
        </div>
      </section>

      {/* ───── TWO WAYS IN: dancers and spectators side by side, equal weight. ───── */}
      <section className={`${wrap} mt-28 md:mt-40`} aria-labelledby="ways-in">
        <h2 id="ways-in" className="sr-only">{x(r.kicker)}</h2>
        <div className="grid gap-4 lg:grid-cols-2">
          <article className={`${card} flex flex-col bg-kj`}>
            <h3 className="display text-5xl md:text-6xl">{x(r.dancersTag)}</h3>
            <p className="label mt-2">{x(h.feeKicker)}</p>
            <p className="display mt-8 text-[clamp(4rem,11vw,7.5rem)]">{s.feeShort}</p>
            <p className="label mt-1">{s.feeUsd} {x(h.feeUsdNote)}</p>

            <p className="label mt-10">{x(h.howToEnter)}</p>
            <ol className="mt-3 flex flex-wrap gap-2">
              {h.steps.map((st, i) => (
                <li key={i} className="label flex items-center gap-2 rounded-full bg-white px-3 py-2">
                  <span className="display text-base text-ink/55">{i + 1}</span>{x(st)}
                </li>
              ))}
            </ol>

            <dl className="mt-10 border-b-2 border-ink">
              {h.feeRows.map((row, i) => (
                <div key={i} className="flex items-baseline justify-between gap-4 border-t-2 border-ink py-3"><dt className="label">{x(row.label)}</dt><dd className="display text-2xl md:text-3xl">{x(row.value)}</dd></div>
              ))}
            </dl>
            <div className="mt-auto pt-8">
              <Link href={href(lang, "/register")} className="btn btn-ink w-full sm:w-auto">{x(h.feeCta)}</Link>
            </div>
          </article>

          <article className={`${card} flex flex-col bg-ink text-paper`}>
            <h3 className="display text-5xl md:text-6xl">{x(r.spectatorsTag)}</h3>
            <p className="label mt-2 text-kj">{x(ui.free)}</p>
            <p className="display mt-8 text-[clamp(4rem,11vw,7.5rem)] text-kj">{x(r.rsvpTitle)}</p>
            <p className="mt-4 max-w-md text-lg text-paper/75">{x(r.rsvpBody)}</p>
            <div className="mt-auto pt-10">
              <Link href={href(lang, "/register#rsvp")} className="btn btn-kj w-full sm:w-auto">{x(ui.rsvp)}</Link>
            </div>
          </article>
        </div>
      </section>

      {/* ───── SPONSORS: the only place they live. Title tier gets a full-width slot, each tier below gets smaller. ───── */}
      <section id="sponsors" className={`${wrap} mt-28 scroll-mt-24 md:mt-36`}>
        <SectionTag>{x(h.sponsorsTag)}</SectionTag>
        <div className="mt-8 space-y-8">
          {tiers.map((t, i) => (
            <div key={i}>
              <h3 className="label text-ink/60">{x(t.tier)}</h3>
              <div className={`mt-3 grid gap-2 ${i === 0 ? "grid-cols-1" : i === 1 ? "grid-cols-2" : i === 2 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3 sm:grid-cols-4 lg:grid-cols-6"}`}>
                {t.logos.map((l, k) => (
                  <SponsorLogo key={k} {...l} className={`rounded-lg ${["h-28 md:h-40", "h-24 md:h-32", "h-20 md:h-24"][i] ?? "h-16 md:h-20"}`} />
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className={`${card} mt-10 flex flex-col gap-6 border-2 border-ink md:flex-row md:items-end md:justify-between`}>
          <div>
            <h3 className="display text-4xl md:text-5xl">{x(sp.ctaTitle)}</h3>
            <p className="mt-3 max-w-xl text-ink/75">{x(sp.ctaBody)}</p>
          </div>
          <a href={`mailto:${s.email}?subject=${encodeURIComponent(sp.ctaEmailSubject)}`} className="btn btn-ink shrink-0">{x(sp.ctaButton)}</a>
        </div>
      </section>
    </>
  );
}
