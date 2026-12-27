"use client";

import { Dialog, DialogContent, DialogTitle, Input, StatusBadge } from "@plantivo/ui";
import { ArrowRight, Boxes, Building2, CreditCard, Globe, Search, UserCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";

import { useGlobalSearch } from "../../hooks/use-platform-console";

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [queryText, setQueryText] = React.useState("");
  const [debounced, setDebounced] = React.useState("");

  React.useEffect(() => {
    const t = setTimeout(() => setDebounced(queryText.trim()), 180);
    return () => clearTimeout(t);
  }, [queryText]);

  const handleOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) setQueryText("");
      onOpenChange(nextOpen);
    },
    [onOpenChange],
  );

  React.useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        handleOpenChange(!open);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [handleOpenChange, open]);

  const searchQuery = useGlobalSearch(open ? debounced : "");
  const groups = searchQuery.data?.groups;

  function go(href: string) {
    handleOpenChange(false);
    router.push(href);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-xl p-0" data-testid="command-palette-dialog">
        <DialogTitle className="sr-only">Command Palette & Global Search</DialogTitle>
        <div className="flex items-center gap-2 border-b border-[var(--plantivo-border)] px-3.5 py-2.5">
          <Search className="size-4 text-[var(--plantivo-text-secondary)]" />
          <Input
            autoFocus
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Search organizations, admins, domains, modules, or jump to a section..."
            className="border-0 bg-transparent px-1 shadow-none focus-visible:ring-0"
            data-testid="command-palette-input"
          />
          <kbd className="rounded border border-[var(--plantivo-border)] px-1.5 py-0.5 text-[10px] text-[var(--plantivo-text-secondary)]">
            ESC
          </kbd>
        </div>

        <div className="max-h-96 space-y-4 overflow-y-auto p-3.5">
          {searchQuery.isFetching ? (
            <p className="text-xs text-[var(--plantivo-text-secondary)]">Searching Console...</p>
          ) : null}

          {groups && groups.organizations.length > 0 ? (
            <section className="space-y-1">
              <p className="px-2 text-[11px] font-semibold tracking-wider text-[var(--plantivo-text-secondary)] uppercase">
                Organizations
              </p>
              {groups.organizations.map((o) => (
                <button
                  key={o.tenantId}
                  type="button"
                  onClick={() => go(o.href)}
                  className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs hover:bg-[var(--plantivo-surface-elevated)]"
                >
                  <span className="flex items-center gap-2 font-medium text-[var(--plantivo-text-primary)]">
                    <Building2 className="size-3.5 text-[var(--plantivo-accent)]" />
                    {o.displayName}
                    <span className="font-mono text-[11px] text-[var(--plantivo-text-secondary)]">
                      {o.tenantCode}
                    </span>
                  </span>
                  <StatusBadge status={o.status} />
                </button>
              ))}
            </section>
          ) : null}

          {groups && groups.administrators.length > 0 ? (
            <section className="space-y-1">
              <p className="px-2 text-[11px] font-semibold tracking-wider text-[var(--plantivo-text-secondary)] uppercase">
                Client Administrators
              </p>
              {groups.administrators.map((a) => (
                <button
                  key={`${a.tenantId}-${a.userId}`}
                  type="button"
                  onClick={() => go(a.href)}
                  className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs hover:bg-[var(--plantivo-surface-elevated)]"
                >
                  <span className="flex items-center gap-2">
                    <UserCheck className="size-3.5 text-[var(--plantivo-accent)]" />
                    <span className="font-medium text-[var(--plantivo-text-primary)]">
                      {a.displayName}
                    </span>
                    <span className="text-[var(--plantivo-text-secondary)]">{a.email}</span>
                  </span>
                  <span className="text-[11px] text-[var(--plantivo-text-secondary)]">
                    {a.tenantName}
                  </span>
                </button>
              ))}
            </section>
          ) : null}

          {groups && groups.domains.length > 0 ? (
            <section className="space-y-1">
              <p className="px-2 text-[11px] font-semibold tracking-wider text-[var(--plantivo-text-secondary)] uppercase">
                Domains
              </p>
              {groups.domains.map((d) => (
                <button
                  key={d.domainId}
                  type="button"
                  onClick={() => go(d.href)}
                  className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs hover:bg-[var(--plantivo-surface-elevated)]"
                >
                  <span className="flex items-center gap-2 font-mono text-[var(--plantivo-text-primary)]">
                    <Globe className="size-3.5 text-[var(--plantivo-accent)]" />
                    {d.hostname}
                  </span>
                  <StatusBadge status={d.verificationStatus} />
                </button>
              ))}
            </section>
          ) : null}

          {groups && groups.subscriptions.length > 0 ? (
            <section className="space-y-1">
              <p className="px-2 text-[11px] font-semibold tracking-wider text-[var(--plantivo-text-secondary)] uppercase">
                Subscriptions
              </p>
              {groups.subscriptions.map((s) => (
                <button
                  key={s.subscriptionId}
                  type="button"
                  onClick={() => go(s.href)}
                  className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs hover:bg-[var(--plantivo-surface-elevated)]"
                >
                  <span className="flex items-center gap-2">
                    <CreditCard className="size-3.5 text-[var(--plantivo-accent)]" />
                    <span className="font-medium text-[var(--plantivo-text-primary)]">
                      {s.tenantName}
                    </span>
                    <span className="text-[var(--plantivo-text-secondary)]">{s.planName}</span>
                  </span>
                  <StatusBadge status={s.subscriptionStatus} />
                </button>
              ))}
            </section>
          ) : null}

          {groups && groups.modules.length > 0 ? (
            <section className="space-y-1">
              <p className="px-2 text-[11px] font-semibold tracking-wider text-[var(--plantivo-text-secondary)] uppercase">
                Modules
              </p>
              {groups.modules.map((m) => (
                <button
                  key={m.moduleId}
                  type="button"
                  onClick={() => go(m.href)}
                  className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs hover:bg-[var(--plantivo-surface-elevated)]"
                >
                  <span className="flex items-center gap-2">
                    <Boxes className="size-3.5 text-[var(--plantivo-accent)]" />
                    <span className="font-medium text-[var(--plantivo-text-primary)]">
                      {m.name}
                    </span>
                    <span className="font-mono text-[11px] text-[var(--plantivo-text-secondary)]">
                      {m.moduleCode}
                    </span>
                  </span>
                  <span className="text-[11px] text-[var(--plantivo-text-secondary)]">
                    {m.category}
                  </span>
                </button>
              ))}
            </section>
          ) : null}

          {groups && groups.navigation.length > 0 ? (
            <section className="space-y-1">
              <p className="px-2 text-[11px] font-semibold tracking-wider text-[var(--plantivo-text-secondary)] uppercase">
                Quick Navigation
              </p>
              {groups.navigation.map((n) => (
                <button
                  key={n.href}
                  type="button"
                  onClick={() => go(n.href)}
                  className="flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs hover:bg-[var(--plantivo-surface-elevated)]"
                >
                  <span className="font-medium text-[var(--plantivo-text-primary)]">{n.title}</span>
                  <span className="flex items-center gap-1 text-[11px] text-[var(--plantivo-text-secondary)]">
                    {n.section}
                    <ArrowRight className="size-3" />
                  </span>
                </button>
              ))}
            </section>
          ) : null}

          {groups &&
          groups.organizations.length === 0 &&
          groups.administrators.length === 0 &&
          groups.domains.length === 0 &&
          groups.subscriptions.length === 0 &&
          groups.modules.length === 0 &&
          groups.navigation.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--plantivo-text-secondary)]">
              No matching records found for &ldquo;{debounced}&rdquo;.
            </p>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
