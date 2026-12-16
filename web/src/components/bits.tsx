import type { ReactNode } from "react";

/** Site logo (set in /admin → Logo & brand). `ink` turns it black for light backgrounds. */
export function Logo({ src, alt, className = "", ink = false, priority = false }: { src: string; alt: string; className?: string; ink?: boolean; priority?: boolean }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- CMS image from any host, transparent art
    <img src={src} alt={alt} width={900} height={375} decoding="async" fetchPriority={priority ? "high" : undefined}
      className={`h-auto object-contain ${ink ? "brightness-0" : ""} ${className}`} />
  );
}

export function CrewLogo({ src, alt, className = "" }: { src: string; alt: string; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- CMS image from any host, transparent art
    <img src={src} alt={alt} width={900} height={886} loading="lazy" decoding="async" className={`h-auto object-contain ${className}`} />
  );
}

/** Photo slot: real image if src is given, else a plain placeholder block. */
export function Photo({ src, alt, credit, className = "", priority = false }: { src?: string; alt: string; credit?: string; className?: string; priority?: boolean }) {
  return (
    <figure className={`group/photo relative overflow-hidden rounded-xl bg-paper-2 ${className}`}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- CMS image from any host
        <img src={src} alt={alt} loading={priority ? "eager" : "lazy"} decoding="async"
          className="h-full w-full object-cover transition-transform duration-500 ease-out motion-safe:group-hover/photo:scale-[1.03]" />
      ) : (
        <div role="img" aria-label={alt} className="absolute inset-0 grid place-items-center p-3 [background:repeating-linear-gradient(135deg,transparent_0_14px,rgb(10_10_10/.04)_14px_15px)]">
          <svg aria-hidden viewBox="0 0 24 24" className="mb-6 h-8 w-8 text-ink/25" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="m21 17-5-5-9 8" /></svg>
          <span className="label absolute inset-x-3 bottom-4 text-center text-ink/55">{alt}</span>
        </div>
      )}
      {credit && <figcaption className={`label absolute bottom-2 left-2 text-[.7rem] ${src ? "rounded bg-ink/70 px-1.5 py-0.5 text-white" : "text-ink/60"}`}>{credit}</figcaption>}
    </figure>
  );
}

/** Page top: lime slab with the page title. */
export function PageHeader({ kicker, title, children }: { kicker: string; title: string; children?: ReactNode }) {
  return (
    <header className="relative isolate overflow-hidden bg-kj pb-12 pt-32 text-ink md:pb-16 md:pt-40">
      {/* Checker strip along the bottom edge: the jam's floor tape, used as a quiet signature. */}
      <span aria-hidden className="absolute inset-x-0 bottom-0 -z-10 h-3 opacity-90 [background:repeating-conic-gradient(var(--color-ink)_0_25%,transparent_0_50%)_0_0/12px_12px]" />
      <div className="mx-auto max-w-7xl px-4 md:px-8">
        {kicker && <p className="label inline-flex items-center gap-2 rounded-full bg-ink px-3 py-1.5 text-kj">{kicker}</p>}
        <h1 className="display mt-4 text-balance break-words text-[clamp(3.5rem,12vw,10rem)]">{title}</h1>
        {children && <div className="mt-6 max-w-2xl text-pretty text-lg md:text-xl">{children}</div>}
      </div>
    </header>
  );
}

/** Section label with a rule running to the edge. */
export function SectionTag({ children }: { children: ReactNode }) {
  return (
    <p className="label flex items-center gap-3">
      <span className="h-2.5 w-2.5 bg-kj ring-1 ring-ink" aria-hidden />
      {children}
      <span className="h-px flex-1 bg-ink/15" />
    </p>
  );
}

export function SponsorLogo({ name, logo, url, className = "" }: { name: string; logo: string; url: string; className?: string }) {
  const inner = logo ? (
    // eslint-disable-next-line @next/next/no-img-element -- CMS image from any host
    <img src={logo} alt={name || "Sponsor"} loading="lazy" decoding="async" className="max-h-[70%] max-w-[80%] object-contain grayscale transition duration-300 group-hover:grayscale-0" />
  ) : (
    <span className="label text-ink/45">{name || "Logo"}</span>
  );
  const cls = `group grid place-items-center bg-paper-2 transition-colors ${className}`;
  return url ? <a href={url} target="_blank" rel="noreferrer" aria-label={name || undefined} className={`${cls} hover:bg-white`}>{inner}</a> : <div className={cls}>{inner}</div>;
}

/** Small inline SVG icons for the public site (no emoji, no icon font). */
export function Ico({ name, className = "h-5 w-5" }: { name: "menu" | "x" | "arrow" | "search" | "plus" | "pause" | "play" | "up" | "instagram" | "mail" | "down" | "user"; className?: string }) {
  const p: Record<typeof name, ReactNode> = {
    menu: <path d="M4 7h16M4 12h16M4 17h16" />,
    x: <path d="M6 6l12 12M18 6 6 18" />,
    arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
    search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></>,
    plus: <path d="M12 5v14M5 12h14" />,
    pause: <path d="M9 6v12M15 6v12" />,
    play: <path d="M8 5.5v13l10.5-6.5z" />,
    up: <path d="M12 19V5M6 11l6-6 6 6" />,
    down: <path d="m6 9 6 6 6-6" />,
    user: <><circle cx="12" cy="8" r="4" /><path d="M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5" /></>,
    instagram: <><rect x="3.5" y="3.5" width="17" height="17" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.2" cy="6.8" r=".6" fill="currentColor" /></>,
    mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3.5 6.5 8.5 6.5 8.5-6.5" /></>,
  };
  return <svg aria-hidden viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{p[name]}</svg>;
}
