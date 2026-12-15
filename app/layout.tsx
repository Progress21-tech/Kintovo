import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

// One family for headings and body. Weights stop at Medium (500): titles use Regular.
const onest = localFont({ src: "./fonts/onest.woff2", weight: "100 900", display: "swap", variable: "--font-onest" });

export const viewport: Viewport = { themeColor: "#f4f7f9" };

export const metadata: Metadata = {
  title: { default: "Kintovo | Hire specialists and build teams in Nigeria", template: "%s | Kintovo" },
  icons: { icon: "/brand/kintovo-mark.svg" },
  description: "A Nigeria-first execution network that helps businesses find African specialists and assemble teams around real goals.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={onest.variable}><body>{children}</body></html>;
}
