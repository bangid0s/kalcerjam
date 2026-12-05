import type { Metadata, Viewport } from "next";
import { Anton, Archivo } from "next/font/google";
import "../globals.css";

const anton = Anton({ weight: "400", subsets: ["latin"], variable: "--nf-anton" });
const archivo = Archivo({ subsets: ["latin"], variable: "--nf-archivo" });

export const metadata: Metadata = {
  title: "Kalcer Jam · Big screen",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#ffffff" };

export default function ScreenLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${anton.variable} ${archivo.variable}`}>
      <body className="min-h-screen overflow-hidden bg-white text-ink antialiased">{children}</body>
    </html>
  );
}
