import type { Metadata, Viewport } from "next";
import { Poppins, Press_Start_2P, Sora, JetBrains_Mono } from "next/font/google";
import { connection } from "next/server";
import { getSiteUrl } from "@/lib/utils";
import "./globals.css";

/* Sora carries the headings — geometric and confident without tipping into
   novelty "gamer" lettering. Poppins stays for body copy so the rebuild still
   reads as EXPoints. JetBrains Mono handles every number in the HUD. */
const sora = Sora({
  subsets: ["latin"],
  variable: "--font-sora",
  display: "swap",
  weight: ["400", "600", "700", "800"],
});

const poppins = Poppins({
  subsets: ["latin"],
  variable: "--font-poppins",
  display: "swap",
  weight: ["400", "500", "600", "700", "800"],
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono-stat",
  display: "swap",
  weight: ["500", "700"],
});

/* Pixel lettering for the landing mascot's HUD only. Not preloaded: the file is
   fetched the first time something actually uses it, so other pages pay nothing. */
const pixel = Press_Start_2P({
  subsets: ["latin"],
  variable: "--font-pixel",
  display: "swap",
  weight: "400",
  preload: false,
});

export const metadata: Metadata = {
  // Resolves relative OG/Twitter image and canonical URLs to absolute ones.
  metadataBase: new URL(getSiteUrl()),
  title: {
    default: "EXPoints — Game Reviews Worth Levelling Up For",
    template: "%s · EXPoints",
  },
  description:
    "The gamified game review forum. Post reviews, earn EXP, climb the ranks and get your takes on the front page. Built for gamers who are tired of bland forums.",
  keywords: [
    "game reviews",
    "gaming forum",
    "video game community",
    "game ratings",
    "EXPoints",
  ],
  openGraph: {
    title: "EXPoints — Game Reviews Worth Levelling Up For",
    description:
      "Post reviews, earn EXP, climb the ranks. The gaming forum with an actual progression system.",
    siteName: "EXPoints",
    type: "website",
  },
  twitter: { card: "summary_large_image" },
  icons: { icon: "/favicon.svg" },
};

export const viewport: Viewport = {
  themeColor: "#03060f",
  width: "device-width",
  initialScale: 1,
  // Zoom stays enabled — pinch-to-zoom is an accessibility requirement.
  maximumScale: 5,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  /*
   * Every page renders per request. The Content-Security-Policy carries a
   * fresh nonce each time (see middleware.ts), and Next can only stamp it on
   * scripts it renders now: a page pre-rendered at build time would ship
   * scripts without it, and the browser would refuse to run them.
   */
  await connection();

  return (
    <html lang="en" className={`${sora.variable} ${poppins.variable} ${mono.variable} ${pixel.variable}`}>
      <body>{children}</body>
    </html>
  );
}
