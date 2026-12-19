import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const fontSans = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

export const metadata: Metadata = {
  title: {
    default: "FSMeet Todo",
    template: "%s · FSMeet Todo",
  },
  description: "Task boards for FSMeet.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={fontSans.variable}>
      <body className={`${fontSans.className} font-sans antialiased`}>{children}</body>
    </html>
  );
}
