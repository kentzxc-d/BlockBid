import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import Providers from "./providers";

const ichiji = localFont({
  src: "../public/fonts/Ichiji-Two.otf",
  variable: "--font-ichiji",
  display: "block",
  preload: true,
});

const hexco = localFont({
  src: "../public/fonts/HEXCO.ttf",
  variable: "--font-hexco",
  display: "swap",
  preload: true,
});

export const metadata: Metadata = {
  title: "BlockBid",
  description: "Secure, bias-free, and transparent government bidding platform powered by Base Sepolia and AI.",
  icons: {
    icon: "/logo-gold-transparent.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${ichiji.variable} ${hexco.variable}`}>
      <body>
        <Providers>
          {children}
        </Providers>
      </body>
    </html>
  );
}
