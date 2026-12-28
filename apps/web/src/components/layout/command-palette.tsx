"use client";

import type { QuickActionRegistryEntry } from "@plantivo/contracts";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  Input,
  PriorityBadge,
  StatusBadge,
} from "@plantivo/ui";
import {
  ArrowRight,
  Calendar,
  CheckSquare,
  Compass,
  Grid2x2,
  HelpCircle,
  Search,
  Star,
  StickyNote,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";

import { useTenantAuth } from "../../hooks/use-tenant-auth";
import { useWorkspaceSearch } from "../../hooks/use-workspace";

function getRecentSearchStorageKey(tenantId: string, companyId: string | null, userId: string) {
  return `plantivo_search_hist:${tenantId}:${companyId ?? "none"}:${userId}`;
}

export function clearTenantSearchHistoryStorage(
  tenantId?: string,
  companyId?: string | null,
  userId?: string,
) {
  if (typeof window === "undefined") return;
  try {
    if (tenantId && userId) {
      window.sessionStorage.removeItem(
        getRecentSearchStorageKey(tenantId, companyId ?? null, userId),
      );
    } else {
      for (let i = window.sessionStorage.length - 1; i >= 0; i -= 1) {
        const k = window.sessionStorage.key(i);
        if (k?.startsWith("plantivo_search_hist:")) {
          window.sessionStorage.removeItem(k);
        }
      }
    }
  } catch {
    // Ignore storage issues
  }
}

function HighlightMatch({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="rounded bg-[var(--plantivo-accent)]/25 px-0.5 text-[var(--plantivo-text-primary)]">
        {text.slice(idx, idx + q.length)}
      </mark>
      {text.slice(idx + q.length)}
    </>
  );
}

export function WorkspaceCommandPalette({
  open,
  onOpenChange,
  quickActions,
  onQuickAction,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  quickActions: QuickActionRegistryEntry[];
  onQuickAction: (action: QuickActionRegistryEntry) => void;
}) {
  const router = useRouter();
  const { data: me } = useTenantAuth();
  const [queryText, setQueryText] = React.useState("");
  const [debounced, setDebounced] = React.useState("");
  const histKey = me
    ? getRecentSearchStorageKey(me.tenant.tenantId, me.activeCompany?.companyId ?? null, me.userId)
    : null;

  const [historyRevision, setHistoryRevision] = React.useState(0);
  const recentQueries = React.useMemo(() => {
    void historyRevision;
    if (typeof window === "undefined" || !open || !histKey) return [] as string[];
    try {
      const raw = window.sessionStorage.getItem(histKey);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  }, [histKey, historyRevision, open]);

  const [activeIndex, setActiveIndex] = React.useState(0);

  React.useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(queryText.trim());
      setActiveIndex(0);
    }, 180);
    return () => clearTimeout(t);
  }, [queryText]);

  const handleOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen) {
        setQueryText("");
        setDebounced("");
      }
      setActiveIndex(0);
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

  const searchQuery = useWorkspaceSearch(open ? debounced : "");
  const groups = searchQuery.data?.groups;

  const flatDestinations = React.useMemo(() => {
    const list: Array<{ key: string; route: string }> = [];
    if (!groups) return list;
    if (debounced) {
      for (const item of groups.tasks) list.push({ key: `task:${item.id}`, route: item.route });
      for (const item of groups.events) list.push({ key: `evt:${item.id}`, route: item.route });
      for (const item of groups.notes) list.push({ key: `note:${item.id}`, route: item.route });
    }
    for (const item of groups.navigation) list.push({ key: `nav:${item.key}`, route: item.route });
    for (const item of groups.modules)
      list.push({ key: `mod:${item.moduleCode}`, route: item.route });
    if (!debounced) {
      for (const item of groups.tasks) list.push({ key: `task:${item.id}`, route: item.route });
      for (const item of groups.events) list.push({ key: `evt:${item.id}`, route: item.route });
      for (const item of groups.notes) list.push({ key: `note:${item.id}`, route: item.route });
    }
    for (const item of groups.favorites) list.push({ key: `fav:${item.id}`, route: item.route });
    for (const item of groups.help) list.push({ key: `help:${item.slug}`, route: item.route });
    return list;
  }, [debounced, groups]);

  function saveSearchHistory(term: string) {
    if (!histKey || !term.trim()) return;
    try {
      const next = [term.trim(), ...recentQueries.filter((r) => r !== term.trim())].slice(0, 5);
      window.sessionStorage.setItem(histKey, JSON.stringify(next));
      setHistoryRevision((r) => r + 1);
    } catch {
      // Ignore storage error
    }
  }

  function clearSearchHistory() {
    if (!histKey) return;
    try {
      window.sessionStorage.removeItem(histKey);
      setHistoryRevision((r) => r + 1);
    } catch {
      // Ignore
    }
  }

  function navigateTo(route: string) {
    if (debounced) saveSearchHistory(debounced);
    handleOpenChange(false);
    router.push(route);
  }

  function onInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (flatDestinations.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % flatDestinations.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + flatDestinations.length) % flatDestinations.length);
    } else if (e.key === "Enter") {
      const target = flatDestinations[activeIndex];
      if (target) {
        e.preventDefault();
        navigateTo(target.route);
      }
    }
  }

  const hasAnyResults = flatDestinations.length > 0;
  const entitySections = groups ? (
    <>
      {groups.tasks.length > 0 ? (
        <section className="space-y-1">
          <p className="px-2 text-[11px] font-semibold tracking-wider text-[var(--plantivo-text-secondary)] uppercase">
            My Tasks
          </p>
          {groups.tasks.map((task) => (
            <button
              key={task.id}
              type="button"
              onClick={() => navigateTo(task.route)}
              className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-[var(--plantivo-surface-elevated)]"
            >
              <span className="flex min-w-0 items-center gap-2 font-medium text-[var(--plantivo-text-primary)]">
                <CheckSquare className="size-3.5 shrink-0 text-[var(--plantivo-accent)]" />
                <span className="truncate">
                  <HighlightMatch text={task.title} query={debounced} />
                </span>
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                <PriorityBadge priority={task.priority} />
                <StatusBadge status={task.status} />
              </div>
            </button>
          ))}
        </section>
      ) : null}

      {groups.events.length > 0 ? (
        <section className="space-y-1">
          <p className="px-2 text-[11px] font-semibold tracking-wider text-[var(--plantivo-text-secondary)] uppercase">
            Calendar Events
          </p>
          {groups.events.map((evt) => (
            <button
              key={evt.id}
              type="button"
              onClick={() => navigateTo(evt.route)}
              className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-[var(--plantivo-surface-elevated)]"
            >
              <span className="flex min-w-0 items-center gap-2 font-medium text-[var(--plantivo-text-primary)]">
                <Calendar className="size-3.5 shrink-0 text-[var(--plantivo-accent)]" />
                <span className="truncate">
                  <HighlightMatch text={evt.title} query={debounced} />
                </span>
              </span>
              <span className="shrink-0 text-[11px] text-[var(--plantivo-text-secondary)]">
                {evt.whenLabel}
              </span>
            </button>
          ))}
        </section>
      ) : null}

      {groups.notes.length > 0 ? (
        <section className="space-y-1">
          <p className="px-2 text-[11px] font-semibold tracking-wider text-[var(--plantivo-text-secondary)] uppercase">
            Personal Notes
          </p>
          {groups.notes.map((note) => (
            <button
              key={note.id}
              type="button"
              onClick={() => navigateTo(note.route)}
              className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-[var(--plantivo-surface-elevated)]"
            >
              <span className="flex items-center gap-2 font-medium text-[var(--plantivo-text-primary)]">
                <StickyNote className="size-3.5 text-[var(--plantivo-accent)]" />
                <HighlightMatch text={note.title} query={debounced} />
              </span>
              {note.pinned ? <StatusBadge status="ACTIVE" label="Pinned" /> : null}
            </button>
          ))}
        </section>
      ) : null}
    </>
  ) : null;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl p-0" data-testid="workspace-command-palette-dialog">
        <DialogTitle className="sr-only">Global Search and Command Palette</DialogTitle>
        <div className="flex items-center gap-2 border-b border-[var(--plantivo-border)] px-3.5 py-2.5">
          <Search className="size-4 text-[var(--plantivo-text-secondary)]" />
          <Input
            autoFocus
            value={queryText}
            onChange={(e) => {
              setQueryText(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={onInputKeyDown}
            placeholder="Search pages, tasks, events, notes, modules, or help articles..."
            className="border-0 bg-transparent px-1 shadow-none focus-visible:ring-0"
            data-testid="workspace-command-palette-input"
          />
          {queryText ? (
            <button
              type="button"
              onClick={() => setQueryText("")}
              aria-label="Clear search query"
              className="rounded p-1 text-[var(--plantivo-text-secondary)] hover:text-[var(--plantivo-text-primary)]"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
          <kbd className="rounded border border-[var(--plantivo-border)] px-1.5 py-0.5 text-[10px] text-[var(--plantivo-text-secondary)]">
            ESC
          </kbd>
        </div>

        <div className="max-h-[420px] space-y-4 overflow-y-auto p-3.5">
          {searchQuery.isFetching ? (
            <p className="text-xs text-[var(--plantivo-text-secondary)]">
              Searching authorized workspace...
            </p>
          ) : null}

          {!debounced && recentQueries.length > 0 ? (
            <section className="space-y-1.5">
              <div className="flex items-center justify-between px-2">
                <p className="text-[11px] font-semibold tracking-wider text-[var(--plantivo-text-secondary)] uppercase">
                  Recent Searches
                </p>
                <button
                  type="button"
                  onClick={clearSearchHistory}
                  className="text-[11px] text-[var(--plantivo-text-secondary)] hover:text-[var(--plantivo-text-primary)]"
                >
                  Clear History
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 px-2">
                {recentQueries.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => setQueryText(term)}
                    className="rounded-full border border-[var(--plantivo-border)] bg-[var(--plantivo-surface-elevated)] px-2.5 py-1 text-xs text-[var(--plantivo-text-primary)] hover:border-[var(--plantivo-accent)]"
                  >
                    {term}
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          {!debounced && quickActions.length > 0 ? (
            <section className="space-y-1">
              <p className="px-2 text-[11px] font-semibold tracking-wider text-[var(--plantivo-text-secondary)] uppercase">
                Quick Actions
              </p>
              <div className="grid gap-1 sm:grid-cols-2">
                {quickActions.slice(0, 6).map((qa) => (
                  <button
                    key={qa.key}
                    type="button"
                    onClick={() => {
                      handleOpenChange(false);
                      onQuickAction(qa);
                    }}
                    className="flex items-center justify-between rounded-md border border-[var(--plantivo-border)] px-2.5 py-1.5 text-left text-xs hover:border-[var(--plantivo-accent)] hover:bg-[var(--plantivo-surface-elevated)]"
                  >
                    <span className="font-medium text-[var(--plantivo-text-primary)]">
                      {qa.label}
                    </span>
                    <ArrowRight className="size-3.5 text-[var(--plantivo-text-secondary)]" />
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          {debounced ? entitySections : null}

          {groups && groups.navigation.length > 0 ? (
            <section className="space-y-1">
              <p className="px-2 text-[11px] font-semibold tracking-wider text-[var(--plantivo-text-secondary)] uppercase">
                Navigation Pages
              </p>
              {groups.navigation.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => navigateTo(item.route)}
                  className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-[var(--plantivo-surface-elevated)]"
                >
                  <span className="flex items-center gap-2 font-medium text-[var(--plantivo-text-primary)]">
                    <Compass className="size-3.5 text-[var(--plantivo-accent)]" />
                    <HighlightMatch text={item.label} query={debounced} />
                  </span>
                  <span className="text-[11px] text-[var(--plantivo-text-secondary)]">
                    {item.sectionLabel}
                  </span>
                </button>
              ))}
            </section>
          ) : null}

          {!debounced ? entitySections : null}

          {groups && groups.modules.length > 0 ? (
            <section className="space-y-1">
              <p className="px-2 text-[11px] font-semibold tracking-wider text-[var(--plantivo-text-secondary)] uppercase">
                Available Modules
              </p>
              {groups.modules.map((mod) => (
                <button
                  key={mod.moduleCode}
                  type="button"
                  onClick={() => navigateTo(mod.route)}
                  className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-[var(--plantivo-surface-elevated)]"
                >
                  <span className="flex items-center gap-2 font-medium text-[var(--plantivo-text-primary)]">
                    <Grid2x2 className="size-3.5 text-[var(--plantivo-accent)]" />
                    <HighlightMatch text={mod.name} query={debounced} />
                  </span>
                  <span className="text-[11px] text-[var(--plantivo-text-secondary)]">
                    {mod.category}
                  </span>
                </button>
              ))}
            </section>
          ) : null}

          {groups && groups.favorites.length > 0 ? (
            <section className="space-y-1">
              <p className="px-2 text-[11px] font-semibold tracking-wider text-[var(--plantivo-text-secondary)] uppercase">
                Favorites
              </p>
              {groups.favorites.map((fav) => (
                <button
                  key={fav.id}
                  type="button"
                  onClick={() => navigateTo(fav.route)}
                  className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-[var(--plantivo-surface-elevated)]"
                >
                  <span className="flex items-center gap-2 font-medium text-[var(--plantivo-text-primary)]">
                    <Star className="size-3.5 text-amber-500" />
                    <HighlightMatch text={fav.label} query={debounced} />
                  </span>
                  <span className="text-[11px] text-[var(--plantivo-text-secondary)]">
                    {fav.sectionLabel}
                  </span>
                </button>
              ))}
            </section>
          ) : null}

          {groups && groups.help.length > 0 ? (
            <section className="space-y-1">
              <p className="px-2 text-[11px] font-semibold tracking-wider text-[var(--plantivo-text-secondary)] uppercase">
                Help Articles
              </p>
              {groups.help.map((h) => (
                <button
                  key={h.slug}
                  type="button"
                  onClick={() => navigateTo(h.route)}
                  className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-[var(--plantivo-surface-elevated)]"
                >
                  <span className="flex items-center gap-2 font-medium text-[var(--plantivo-text-primary)]">
                    <HelpCircle className="size-3.5 text-[var(--plantivo-accent)]" />
                    <HighlightMatch text={h.title} query={debounced} />
                  </span>
                  <span className="text-[11px] text-[var(--plantivo-text-secondary)]">
                    {h.categoryLabel}
                  </span>
                </button>
              ))}
            </section>
          ) : null}

          {debounced && !searchQuery.isFetching && !hasAnyResults ? (
            <p className="py-8 text-center text-xs text-[var(--plantivo-text-secondary)]">
              No authorized workspace matches found for &ldquo;{debounced}&rdquo;.
            </p>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
