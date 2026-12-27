"use client";

import type { PublicBrandingResponse } from "@plantivo/contracts";
import { IndustrialBlueprintPanel, PlantivoBrandMark } from "@plantivo/ui";
import * as React from "react";

export function CustomerAuthFrame({
  brandingData,
  cardTitle,
  cardDescription,
  children,
  footer,
}: {
  brandingData?: PublicBrandingResponse | undefined;
  cardTitle: string;
  cardDescription?: string | undefined;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const branding = brandingData?.branding;
  const isTenantDomain = Boolean(brandingData?.hostKind === "TENANT" && brandingData.resolved);
  const displayName = branding?.displayName || "Plantivo";
  const primaryColor = branding?.primaryColor || "#123B36";
  const secondaryColor = branding?.secondaryColor || "#0C302C";
  const accentColor = branding?.accentColor || "#14B88A";

  const isProduction = process.env["NEXT_PUBLIC_APP_ENV"] === "production";
  const rawSupportEmail = branding?.supportEmail ?? null;
  const safeSupportEmail =
    rawSupportEmail &&
    !(
      isProduction &&
      /(@|\.)?(plantivo-dev\.test|example\.com|\.test|\.local|\.invalid)$/i.test(rawSupportEmail)
    )
      ? rawSupportEmail
      : null;

  const cssVariables = {
    "--plantivo-primary": primaryColor,
    "--plantivo-primary-hover": secondaryColor,
    "--plantivo-accent": accentColor,
  } as React.CSSProperties;

  return (
    <div
      style={cssVariables}
      className="grid min-h-screen bg-[var(--plantivo-background)] lg:grid-cols-12"
    >
      {/* Desktop Split Brand & Engineering Blueprint Panel (hidden below lg) */}
      <aside className="hidden lg:col-span-6 lg:block xl:col-span-7">
        <IndustrialBlueprintPanel
          primaryColor={primaryColor}
          secondaryColor={secondaryColor}
          accentColor={accentColor}
          brandName={displayName.toUpperCase()}
          headline={"One Platform.\nEvery Operation."}
          supportingText="Manage your people, projects, production and business operations from one connected workspace."
          supportEmail={safeSupportEmail}
          supportPhone={branding?.supportPhone ?? null}
          isWhiteLabeled={Boolean(isTenantDomain)}
        />
      </aside>

      {/* Right Authentication Workspace */}
      <main className="flex flex-col justify-start gap-4 px-4 py-4 sm:px-8 lg:col-span-6 lg:justify-between lg:px-10 lg:py-6 xl:col-span-5">
        {/* Compact Mobile / Tablet Brand Header */}
        <header className="flex items-center justify-between gap-3 lg:justify-end">
          <div className="lg:hidden">
            <PlantivoBrandMark
              title={displayName.toUpperCase()}
              subtitle={
                isTenantDomain ? "Workspace Authentication" : "One Platform. Every Operation."
              }
              primaryColor={primaryColor}
              accentColor={accentColor}
            />
          </div>
          <span className="shrink-0 whitespace-nowrap rounded-full border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2.5 py-1 text-xs font-medium text-[var(--plantivo-text-secondary)]">
            {isTenantDomain ? "Tenant Workspace" : "Customer ERP"}
          </span>
        </header>

        {/* Focused White Auth Card */}
        <div className="mx-auto my-2 w-full max-w-[420px] lg:my-auto">
          <div className="rounded-xl border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] p-5 shadow-[0_2px_8px_rgba(15,23,42,0.05)] sm:p-7">
            <div className="mb-4 flex flex-col gap-1.5 sm:mb-5">
              {branding?.logoObjectKey && isTenantDomain ? (
                <div className="mb-1 flex items-center gap-2 text-xs font-medium text-[var(--plantivo-text-secondary)]">
                  <span
                    className="inline-flex size-2 rounded-full"
                    style={{ backgroundColor: accentColor }}
                    aria-hidden="true"
                  />
                  <span>{displayName}</span>
                </div>
              ) : null}
              <h2
                className="text-xl font-semibold tracking-tight text-[var(--plantivo-text-primary)]"
                data-testid="auth-card-title"
              >
                {cardTitle}
              </h2>
              {cardDescription ? (
                <p className="text-xs leading-relaxed text-[var(--plantivo-text-secondary)]">
                  {cardDescription}
                </p>
              ) : null}
            </div>

            {children}

            {footer ? (
              <div className="mt-5 border-t border-[var(--plantivo-border)] pt-4">{footer}</div>
            ) : null}
          </div>
        </div>

        <footer className="mx-auto mt-auto flex w-full max-w-[420px] flex-wrap items-center justify-between gap-2 pt-2 text-xs text-[var(--plantivo-text-secondary)]">
          <span>Protected by Plantivo Session Security</span>
          {safeSupportEmail ? <span>{safeSupportEmail}</span> : <span>Workspace Access</span>}
        </footer>
      </main>
    </div>
  );
}
