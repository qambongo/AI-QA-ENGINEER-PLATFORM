import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI QA Engineer Platform",
  description: "AI-powered QA automation, testing & quality-engineering platform",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
