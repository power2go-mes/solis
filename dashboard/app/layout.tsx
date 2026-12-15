import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { PushNotificationManager } from "@/components/PushNotificationManager";
import { NocAlertManager } from "@/components/NocAlertManager";
import PwaUpdatePrompt from "@/components/PwaUpdatePrompt";
import PwaInstallPrompt from "@/components/PwaInstallPrompt";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  themeColor: "#ffffff",
};

export const metadata: Metadata = {
  title: "P2G-NOC — Solar, Battery & BMS Monitoring Platform",
  description: "Real-time monitoring, telemetry, BMS diagnostics, and fault forensics for P2G-CLOUD Hybrid PV systems.",
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/favicon.ico?v=20261211", sizes: "any" },
      { url: "/favicon-32x32.png?v=20261211", type: "image/png", sizes: "32x32" },
      { url: "/favicon-16x16.png?v=20261211", type: "image/png", sizes: "16x16" },
      { url: "/icon-192.png?v=20261211", type: "image/png", sizes: "192x192" },
    ],
    apple: [
      { url: "/apple-touch-icon.png?v=20261211", sizes: "180x180", type: "image/png" },
    ],
    shortcut: "/favicon.ico?v=20261211",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "P2G-NOC",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body suppressHydrationWarning className="min-h-full flex flex-col bg-slate-50 text-slate-900">
        {children}
        <PushNotificationManager />
        <PwaUpdatePrompt />
        <PwaInstallPrompt />
      </body>
    </html>
  );
}

