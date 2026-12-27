import type { Metadata } from "next";
import type { ReactNode } from "react";
import { isDemo } from "@/server/demo";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Tamberwick Heating and Cooling", template: "%s | Tamberwick" },
  robots: { index: false },
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        {isDemo && <aside aria-label="About this demo" className="demo">Demo with a made-up company and made-up data. All visitors share the data, and it is made new often. Please do not enter real names or numbers.</aside>}
        {children}
      </body>
    </html>
  );
}
