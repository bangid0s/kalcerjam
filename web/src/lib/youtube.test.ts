import { test } from "node:test";
import assert from "node:assert/strict";
import { youtubeId, youtubeBackgroundSrc } from "./youtube.ts";

const ID = "dQw4w9WgXcQ";

test("reads the id from every common link shape", () => {
  for (const link of [
    ID,
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?feature=share&v=${ID}&t=42`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}?si=abc`,
    `youtu.be/${ID}`,
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube-nocookie.com/embed/${ID}?autoplay=1`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}?feature=shared`,
    `  https://youtu.be/${ID}  `,
  ]) {
    assert.equal(youtubeId(link), ID, link);
  }
});

test("rejects anything that is not a YouTube video", () => {
  for (const bad of ["", "   ", "https://vimeo.com/123", "https://www.youtube.com/@kalcerjam", "https://example.com/watch?v=dQw4w9WgXcQ", "not a link", "https://youtu.be/short"]) {
    assert.equal(youtubeId(bad), null, bad);
  }
});

test("background embed is muted, autoplaying and loops itself", () => {
  const u = new URL(youtubeBackgroundSrc(ID));
  assert.equal(u.searchParams.get("autoplay"), "1");
  assert.equal(u.searchParams.get("mute"), "1");
  assert.equal(u.searchParams.get("loop"), "1");
  assert.equal(u.searchParams.get("playlist"), ID);
});
