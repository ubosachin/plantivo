import type { Metadata } from "next";
import * as React from "react";

import { AdminProviders } from "../components/providers";

import "./globals.css";
import "../styles/console-theme.css";

export const metadata: Metadata = {
  title: "Plantivo Console — Platform Administration",
  description: "Plantivo SaaS Control Plane Administration Foundation.",
};

export default function AdminRootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <AdminProviders>{children}</AdminProviders>
      </body>
    </html>
  );
}
