import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "@/styles/globals.css";
import { AppShell } from "@/components/layout/AppShell";
import { ToastProvider } from "@/components/toast";

export const metadata: Metadata = {
  title: "Sanjeevani: self-healing AI agent for ML systems",
  description: "An autonomous agent that detects, diagnoses and repairs failures in ML and LLM services.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>
        <ToastProvider>
          <AppShell>{children}</AppShell>
        </ToastProvider>
      </body>
    </html>
  );
}
