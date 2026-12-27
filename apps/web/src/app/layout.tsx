import type { Metadata } from "next";
import * as React from "react";

import { WebProviders } from "../components/providers";

import "./globals.css";

export const metadata: Metadata = {
  title: "Plantivo — One Platform. Every Operation.",
  description:
    "Commercial multi-tenant Industrial ERP and Business Management SaaS platform foundation.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <WebProviders>{children}</WebProviders>
      </body>
    </html>
  );
}
