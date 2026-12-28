import type { Metadata } from "next";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Analytics } from "@vercel/analytics/react";
import "./globals.css";
import "./vendor/wayline-motion.css";
import "./workshop.css";

const siteTitle = "PoE Upgrade Optimizer";
const siteDescription =
  "Compare real Path of Exile items against your build with exact Path of Building calculations.";

export const metadata: Metadata = {
  metadataBase: new URL("https://upgrade.rileygr.dev"),
  title: siteTitle,
  description: siteDescription,
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    url: "/",
    siteName: siteTitle,
    title: siteTitle,
    description: siteDescription,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-product="optimizer"
      data-mode="dark"
      className="dark h-full antialiased"
    >
      <body className="min-h-full">
        <TooltipProvider>{children}</TooltipProvider>
        <Analytics />
      </body>
    </html>
  );
}
