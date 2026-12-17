import type { Metadata } from "next";
import { Geist_Mono, Inter, Playfair_Display } from "next/font/google";
import "./globals.css";
import { GoogleAuthProvider } from "@/components/providers/GoogleOAuthProvider";
import { QueryProvider } from "@/components/providers/QueryProvider";
import { ThemeInit } from "@/components/providers/ThemeInit";
import { Toaster } from "sonner";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  display: "swap",
});

const playfair = Playfair_Display({
  variable: "--font-playfair",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Lead Management",
  description: "AI Powered Recruitment",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`h-full antialiased ${inter.variable} ${playfair.variable} ${geistMono.variable}`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col font-sans bg-[var(--page)] text-[var(--text)]">
        <ThemeInit />
        <QueryProvider>
          <GoogleAuthProvider>
            {children}
            <Toaster richColors position="top-right" />
          </GoogleAuthProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
