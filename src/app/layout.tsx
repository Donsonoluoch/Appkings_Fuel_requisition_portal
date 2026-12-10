import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const metadataBase = new URL(
  process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000"
);

export const metadata: Metadata = {
  metadataBase,
  title: "AppKINGS Fuel Requisition Portal",
  description: "Fuel requisition and weekly tally portal for AppKINGS Solutions staff and finance team",
  keywords: ["fuel", "requisition", "fleet", "management", "AppKINGS"],
  authors: [{ name: "AppKINGS Solutions" }],
  creator: "AppKINGS Solutions",
  publisher: "AppKINGS Solutions",
  robots: "noindex, nofollow",
  openGraph: {
    title: "AppKINGS Fuel Requisition Portal",
    description: "Fuel requisition and weekly tally portal",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#1E2023",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <head>
        <meta name="color-scheme" content="light dark" />
      </head>
      <body className="min-h-full flex flex-col bg-[#F9F8F6] dark:bg-[#1E2023] text-[#1E2023] dark:text-[#F9F8F6]">
        {children}
      </body>
    </html>
  );
}