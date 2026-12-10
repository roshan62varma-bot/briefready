import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import "./globals.css";

const sans = Geist({ variable: "--font-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "BriefReady — turn a vague client request into a brief you can defend",
  description: "Paste a project request. An AI agent separates confirmed requirements from unclear wording and missing decisions, quotes the client, and drafts the questions to send.",
  applicationName: "BriefReady",
};

export const viewport: Viewport = { themeColor: "#4f46e5" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sans.variable} antialiased`}>
      <body className="min-h-screen font-sans">{children}</body>
    </html>
  );
}
