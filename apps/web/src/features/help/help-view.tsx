"use client";

import { WORKSPACE_HELP_ARTICLES, type HelpArticleDto } from "@plantivo/contracts";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  PageHeader,
  SearchInput,
} from "@plantivo/ui";
import { ArrowRight, BookOpen, LifeBuoy, Mail, Phone, ShieldCheck } from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { useTenantAuth } from "../../hooks/use-tenant-auth";

const CATEGORIES = [
  { id: "ALL", label: "All Topics" },
  { id: "GETTING_STARTED", label: "Getting Started" },
  { id: "DASHBOARD", label: "Dashboard" },
  { id: "CONTEXT_SWITCHING", label: "Company & Plant Context" },
  { id: "PRODUCTIVITY", label: "Tasks & Calendar" },
  { id: "SECURITY", label: "Security & MFA" },
  { id: "SUPPORT", label: "Support" },
] as const;

export function HelpCentreView() {
  const { data: me } = useTenantAuth();
  const [search, setSearch] = React.useState("");
  const [category, setCategory] = React.useState<string>("ALL");
  const [activeSlug, setActiveSlug] = React.useState<string>(
    WORKSPACE_HELP_ARTICLES[0]?.slug ?? "getting-started",
  );

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return WORKSPACE_HELP_ARTICLES.filter((a) => {
      if (category !== "ALL" && a.category !== category) return false;
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.summary.toLowerCase().includes(q) ||
        a.sections.some(
          (s) => s.heading.toLowerCase().includes(q) || s.body.toLowerCase().includes(q),
        )
      );
    });
  }, [category, search]);

  const activeArticle: HelpArticleDto | null =
    filtered.find((a) => a.slug === activeSlug) ?? filtered[0] ?? null;

  const supportEmail = me?.branding.supportEmail ?? null;
  const supportPhone = me?.branding.supportPhone ?? null;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Customer Support & Guidance"
        title="Plantivo Help Centre"
        description="Search workspace guides, multi-company context rules, and security reference documentation."
        testId="help-page-heading"
      />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] p-3">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search help articles (e.g. plant, MFA, tasks, preferences)..."
          className="w-full sm:w-80"
          testId="help-search-input"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                category === c.id
                  ? "border-[var(--plantivo-accent)] bg-[var(--plantivo-accent)]/12 text-[var(--plantivo-text-primary)]"
                  : "border-[var(--plantivo-border)] text-[var(--plantivo-text-secondary)] hover:text-[var(--plantivo-text-primary)]"
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="space-y-2">
          <EmptyState
            title="No matching help articles"
            description="Try broadening your search keywords or reset the topic filter."
          />
          <div className="flex justify-center">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => {
                setSearch("");
                setCategory("ALL");
              }}
            >
              Show All Articles
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-4" data-testid="help-article-list">
            {filtered.map((article) => (
              <button
                key={article.slug}
                type="button"
                onClick={() => setActiveSlug(article.slug)}
                data-testid={`help-article-btn-${article.slug}`}
                className={`block w-full rounded-lg border p-3 text-left transition-colors ${
                  activeArticle?.slug === article.slug
                    ? "border-[var(--plantivo-accent)] bg-[var(--plantivo-accent)]/10"
                    : "border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] hover:bg-[var(--plantivo-surface-elevated)]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="neutral" className="text-[10px]">
                    {article.categoryLabel}
                  </Badge>
                  <BookOpen className="size-3.5 text-[var(--plantivo-text-secondary)]" />
                </div>
                <p className="mt-1.5 text-sm font-medium text-[var(--plantivo-text-primary)]">
                  {article.title}
                </p>
                <p className="mt-1 line-clamp-2 text-xs text-[var(--plantivo-text-secondary)]">
                  {article.summary}
                </p>
              </button>
            ))}
          </div>

          <div className="space-y-4 lg:col-span-8">
            {activeArticle ? (
              <Card data-testid="help-article-detail">
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <Badge variant="accent">{activeArticle.categoryLabel}</Badge>
                  </div>
                  <CardTitle className="text-lg">{activeArticle.title}</CardTitle>
                  <CardDescription>{activeArticle.summary}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {activeArticle.sections.map((sec) => (
                    <div
                      key={sec.heading}
                      className="space-y-1.5 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface-elevated)] p-3.5"
                    >
                      <h3 className="text-sm font-semibold text-[var(--plantivo-text-primary)]">
                        {sec.heading}
                      </h3>
                      <p className="text-xs leading-relaxed text-[var(--plantivo-text-secondary)]">
                        {sec.body}
                      </p>
                    </div>
                  ))}

                  {activeArticle.relatedRoutes.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2 border-t border-[var(--plantivo-border)] pt-3">
                      <span className="text-xs font-medium text-[var(--plantivo-text-secondary)]">
                        Quick Links:
                      </span>
                      {activeArticle.relatedRoutes.map((route) => (
                        <Link key={route.href} href={route.href} prefetch={false}>
                          <Button type="button" size="sm" variant="secondary">
                            {route.label}
                            <ArrowRight className="size-3.5" />
                          </Button>
                        </Link>
                      ))}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            ) : null}

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-sm">
                  <LifeBuoy className="size-4 text-[var(--plantivo-accent)]" />
                  Organization Support Contacts
                </CardTitle>
                <CardDescription>
                  Support contact details configured for{" "}
                  {me?.tenant.displayName ?? "your organization"}
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 text-xs sm:grid-cols-2">
                <div className="flex items-center gap-2 rounded-md border border-[var(--plantivo-border)] p-3">
                  <Mail className="size-4 shrink-0 text-[var(--plantivo-accent)]" />
                  <div>
                    <p className="text-[11px] text-[var(--plantivo-text-secondary)]">
                      Support Email
                    </p>
                    <p className="font-medium text-[var(--plantivo-text-primary)]">
                      {supportEmail ?? "Configured by organization administrator"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 rounded-md border border-[var(--plantivo-border)] p-3">
                  <Phone className="size-4 shrink-0 text-[var(--plantivo-accent)]" />
                  <div>
                    <p className="text-[11px] text-[var(--plantivo-text-secondary)]">
                      Support Phone
                    </p>
                    <p className="font-medium text-[var(--plantivo-text-primary)]">
                      {supportPhone ?? "Not published by organization"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 rounded-md border border-[var(--plantivo-border)] p-3 sm:col-span-2">
                  <ShieldCheck className="size-4 shrink-0 text-[var(--plantivo-accent)]" />
                  <p className="text-[var(--plantivo-text-secondary)]">
                    Need password reset, MFA recovery, or active session termination? Visit{" "}
                    <Link
                      href="/settings/security"
                      prefetch={false}
                      className="font-medium text-[var(--plantivo-accent)] hover:underline"
                    >
                      Account Security
                    </Link>{" "}
                    or{" "}
                    <Link
                      href="/settings/sessions"
                      prefetch={false}
                      className="font-medium text-[var(--plantivo-accent)] hover:underline"
                    >
                      Active Sessions
                    </Link>
                    .
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
