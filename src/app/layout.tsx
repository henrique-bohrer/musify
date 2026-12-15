import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { AppShell } from "@/components/layout/AppShell";
import "./globals.css";

export const metadata: Metadata = {
  title: "Musify — Obsidian Acoustic Streaming",
  description:
    "Plataforma de streaming multimídia de alta fidelidade para músicas, podcasts e audiolivros com iluminação ambiente adaptativa, visualizador em tempo real e letras sincronizadas.",
};

export const viewport: Viewport = {
  themeColor: "#0B0D12",
  colorScheme: "dark",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Opt pages into dynamic rendering so Next.js injects the per-request CSP nonce into inline scripts
  await connection();

  return (
    <html lang="pt-BR" className="dark">
      <body className="font-sans antialiased selection:bg-white/20 selection:text-white">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
