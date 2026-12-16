/** Pull the 11-character video id out of any common YouTube link:
 *  watch?v=, youtu.be/, /embed/, /shorts/, /live/, youtube-nocookie.com, or a bare id. */
export function youtubeId(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  if (/^[\w-]{11}$/.test(s)) return s;
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^(www|m|music)\./, "");
  let id: string | null = null;
  if (host === "youtu.be") id = u.pathname.split("/")[1] ?? null;
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    id = u.searchParams.get("v");
    if (!id) {
      const m = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([\w-]{11})/);
      id = m ? m[1] : null;
    }
  }
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}

/** Start time in whole seconds from a link's `t=` or `start=` (34, 34s, 1m34s, 1h2m3s); 0 if none. */
export function youtubeStart(input: string): number {
  let u: URL;
  try {
    const s = input.trim();
    u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return 0;
  }
  const raw = (u.searchParams.get("t") ?? u.searchParams.get("start") ?? new URLSearchParams(u.hash.slice(1)).get("t") ?? "").trim();
  if (/^\d+s?$/.test(raw)) return parseInt(raw, 10);
  const m = raw.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!raw || !m) return 0;
  return (Number(m[1] ?? 0) * 3600) + (Number(m[2] ?? 0) * 60) + Number(m[3] ?? 0);
}

/** Muted, chrome-less, looping embed. Browsers only autoplay muted video.
 *  From 0: `playlist` = the same id is what makes a single video loop.
 *  From a start time: YouTube's own loop would rewind to 0, so the embed opens the JS API instead
 *  and the page seeks back to `start` each time the video ends (see HeroVideo). */
export function youtubeBackgroundSrc(id: string, start = 0): string {
  const from = Math.max(0, Math.floor(Number.isFinite(start) ? start : 0));
  const q = new URLSearchParams({
    autoplay: "1",
    mute: "1",
    ...(from > 0 ? { start: String(from), enablejsapi: "1" } : { loop: "1", playlist: id }),
    controls: "0",
    playsinline: "1",
    rel: "0",
    disablekb: "1",
    iv_load_policy: "3",
    fs: "0",
  });
  return `https://www.youtube-nocookie.com/embed/${id}?${q}`;
}
