import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { getContent } from "@/lib/cms";

// Share card. The dates and city come from admin → Settings, so the card never goes stale.
// Saving in /admin expires the content cache, and the card is drawn again from the new values.
export const alt = "Kalcer Jam 2027";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  const { settings: s } = await getContent();
  const [base, anton] = await Promise.all([
    readFile(join(process.cwd(), "assets/og-base.png")),
    readFile(join(process.cwd(), "assets/Anton-Regular.ttf")),
  ]);
  const city = s.city.split(",")[0].trim();
  const line = [s.dates, city].filter(Boolean).join(" · ").toUpperCase();
  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", position: "relative", background: "#0b0b0a" }}>
        <img src={`data:image/png;base64,${base.toString("base64")}`} width={1200} height={630} alt="" style={{ position: "absolute", top: 0, left: 0 }} />
        <div style={{ position: "absolute", left: 40, bottom: 32, display: "flex", background: "#0a0a0a", color: "#b6f004", fontFamily: "Anton", fontSize: 50, lineHeight: 1, padding: "14px 24px 12px" }}>
          {line}
        </div>
      </div>
    ),
    { ...size, fonts: [{ name: "Anton", data: anton, style: "normal", weight: 400 }] },
  );
}
