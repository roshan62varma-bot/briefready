import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Newsreader } from "next/font/google";
import "./globals.css";

const sans = Bricolage_Grotesque({ variable: "--font-bricolage", subsets: ["latin"], display: "swap" });
const serif = Newsreader({ variable: "--font-newsreader", subsets: ["latin"], style: ["normal", "italic"], display: "swap" });

export const metadata: Metadata = {
  title: "BriefReady: turn a vague client request into a brief you can defend",
  description: "Paste a project request. An AI agent separates confirmed requirements from unclear wording and missing decisions, quotes the client's exact words, and drafts the questions to send back.",
  applicationName: "BriefReady",
};

export const viewport: Viewport = { themeColor: "#2f4bd8" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable} antialiased`}>
      <body className="min-h-screen font-sans">{children}</body>
    </html>
  );
}
