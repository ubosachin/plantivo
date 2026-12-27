"use client";

import { Badge, PlantivoBrandMark } from "@plantivo/ui";
import Link from "next/link";
import * as React from "react";

export function ConsoleAuthFrame({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col justify-between bg-[#F1F5F9]">
      {/* Distinct Dark Slate Control Plane Top Strip */}
      <header className="border-b border-[#1E334D] bg-[#0B1725] text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <PlantivoBrandMark
            title="PLANTIVO CONSOLE"
            subtitle="Platform Administration"
            primaryColor="#122437"
            accentColor="#20C69A"
            inverted
          />
          <div className="flex items-center gap-2">
            <Badge className="border-[#244462] bg-[#122437] text-[#20C69A]">Control Plane</Badge>
            <Link
              href="/"
              className="text-xs text-slate-300 transition-colors hover:text-white hover:underline"
            >
              System Health
            </Link>
          </div>
        </div>
      </header>

      {/* Centered Administrative Auth Card */}
      <main className="mx-auto flex w-full max-w-[440px] flex-col justify-center px-4 py-10">
        <div className="rounded-xl border border-[#CBD5E1] bg-white p-6 shadow-[0_6px_24px_rgba(11,23,37,0.08)] sm:p-7">
          <div className="mb-5 flex flex-col gap-1.5 border-b border-slate-100 pb-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold tracking-wider text-[#0B1725] uppercase">
                Platform Administration Realm
              </span>
              <Badge variant="primary" className="bg-[#0B1725]">
                Mandatory MFA
              </Badge>
            </div>
            <h1
              className="mt-1 text-xl font-semibold tracking-tight text-slate-900"
              data-testid="console-auth-title"
            >
              {title}
            </h1>
            <p className="text-xs leading-relaxed text-slate-600">{description}</p>
          </div>

          {children}

          {footer ? <div className="mt-5 border-t border-slate-100 pt-4">{footer}</div> : null}
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white py-3 text-center text-[11px] text-slate-500">
        Authorized platform personnel only. Customer tenant accounts cannot access Plantivo Console.
      </footer>
    </div>
  );
}
