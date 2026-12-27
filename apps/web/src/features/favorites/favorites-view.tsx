"use client";

import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  PageHeader,
  SelectField,
  mapSafeAuthErrorMessage,
} from "@plantivo/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Clock, Plus, Star, Trash2 } from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { resolveNavIcon } from "../../components/layout/nav-icons";
import { getTenantApiClient } from "../../hooks/use-tenant-auth";
import {
  useFavoriteMutations,
  useFavorites,
  useRecentPages,
  useWorkspaceNavigation,
} from "../../hooks/use-workspace";
import { formatWorkspaceDateTime } from "../../lib/workspace-theme";
import { useWorkspaceUi } from "../../providers/workspace-context";

export function FavoritesView() {
  const queryClient = useQueryClient();
  const navQuery = useWorkspaceNavigation();
  const favoritesQuery = useFavorites();
  const recentQuery = useRecentPages();
  const { addFavorite, removeFavorite, reorderFavorites } = useFavoriteMutations();
  const { timezone, dateFormat, timeFormat } = useWorkspaceUi();

  const clearRecent = useMutation({
    mutationFn: async () => (await getTenantApiClient().workspace.clearRecentPages()).data,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["workspace", "recent-pages"] });
      void queryClient.invalidateQueries({ queryKey: ["workspace", "navigation"] });
    },
  });

  const [selectedKey, setSelectedKey] = React.useState("");
  const [banner, setBanner] = React.useState<string | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const favorites = React.useMemo(() => favoritesQuery.data ?? [], [favoritesQuery.data]);
  const recentPages = recentQuery.data ?? [];

  const addableDestinations = React.useMemo(() => {
    const favoritedKeys = new Set(favorites.map((f) => f.navigationKey));
    const items = (navQuery.data?.sections ?? []).flatMap((sec) => sec.items);
    return items.filter((item) => item.favoriteEligible && !favoritedKeys.has(item.key));
  }, [favorites, navQuery.data?.sections]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedKey) return;
    setErrorMsg(null);
    setBanner(null);
    try {
      await addFavorite.mutateAsync({ navigationKey: selectedKey, pinned: true });
      setSelectedKey("");
      setBanner("Added shortcut to Favorites.");
    } catch (err) {
      setErrorMsg(mapSafeAuthErrorMessage(err));
    }
  }

  async function handleMove(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= favorites.length) return;
    const copy = favorites.map((f) => f.id);
    const currentId = copy[index];
    const swapId = copy[target];
    if (!currentId || !swapId) return;
    copy[index] = swapId;
    copy[target] = currentId;
    setErrorMsg(null);
    try {
      await reorderFavorites.mutateAsync(copy);
    } catch (err) {
      setErrorMsg(mapSafeAuthErrorMessage(err));
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Personal Navigation"
        title="Favorites & Recent Pages"
        description="Pin authorized ERP destinations to your sidebar and manage recently visited screens."
        testId="favorites-page-heading"
      />

      {banner ? <Alert variant="success">{banner}</Alert> : null}
      {errorMsg ? <Alert variant="danger">{errorMsg}</Alert> : null}

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Add Favorite Destination</CardTitle>
              <CardDescription>
                Only screens enabled by your tenant subscription and permissions can be pinned.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {addableDestinations.length === 0 ? (
                <p className="text-xs text-[var(--plantivo-text-secondary)]">
                  All currently eligible workspace screens are already bookmarked.
                </p>
              ) : (
                <form
                  onSubmit={(e) => void handleAdd(e)}
                  className="flex flex-wrap items-center gap-2"
                >
                  <div className="min-w-[220px] flex-1">
                    <SelectField
                      aria-label="Choose workspace page to favorite"
                      value={selectedKey}
                      onChange={(e) => setSelectedKey(e.target.value)}
                      placeholder="Select workspace destination..."
                      options={addableDestinations.map((item) => ({
                        value: item.key,
                        label: `${item.sectionLabel}: ${item.label}`,
                      }))}
                      data-testid="add-favorite-select"
                    />
                  </div>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={!selectedKey || addFavorite.isPending}
                    data-testid="add-favorite-submit"
                  >
                    <Plus className="size-3.5" />
                    Pin Shortcut
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle className="text-sm">Pinned Shortcuts</CardTitle>
                <CardDescription>
                  Order applies directly to your sidebar Favorites section.
                </CardDescription>
              </div>
              <Badge variant="neutral">{favorites.length}</Badge>
            </CardHeader>
            <CardContent>
              {favoritesQuery.isLoading ? <LoadingSkeleton rows={3} variant="table" /> : null}
              {favoritesQuery.isError ? (
                <ErrorState
                  title="Unable to load favorites"
                  message={mapSafeAuthErrorMessage(favoritesQuery.error)}
                  onRetry={() => void favoritesQuery.refetch()}
                />
              ) : null}
              {!favoritesQuery.isLoading && favorites.length === 0 ? (
                <EmptyState
                  title="No favorites pinned"
                  description="Select any destination above or click the star icon on sidebar pages."
                />
              ) : null}
              {favorites.length > 0 ? (
                <div className="space-y-2" data-testid="favorites-list">
                  {favorites.map((fav, idx) => {
                    const Icon = resolveNavIcon(fav.iconName);
                    return (
                      <div
                        key={fav.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--plantivo-border)] px-3 py-2"
                        data-testid={`favorite-row-${fav.navigationKey}`}
                      >
                        <Link
                          href={fav.route}
                          prefetch={false}
                          className="flex min-w-0 items-center gap-2.5 hover:text-[var(--plantivo-accent)]"
                        >
                          <Star className="size-3.5 shrink-0 text-[var(--plantivo-accent)]" />
                          <Icon className="size-4 shrink-0 text-[var(--plantivo-text-secondary)]" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-[var(--plantivo-text-primary)]">
                              {fav.label}
                            </p>
                            <p className="text-[11px] text-[var(--plantivo-text-secondary)]">
                              {fav.sectionLabel} • {fav.route}
                            </p>
                          </div>
                        </Link>
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-label={`Move ${fav.label} up`}
                            disabled={idx === 0 || reorderFavorites.isPending}
                            onClick={() => void handleMove(idx, -1)}
                          >
                            <ArrowUp className="size-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-label={`Move ${fav.label} down`}
                            disabled={idx === favorites.length - 1 || reorderFavorites.isPending}
                            onClick={() => void handleMove(idx, 1)}
                          >
                            <ArrowDown className="size-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-label={`Remove ${fav.label}`}
                            disabled={removeFavorite.isPending}
                            onClick={() => void removeFavorite.mutateAsync(fav.id)}
                          >
                            <Trash2 className="size-3.5 text-[var(--plantivo-danger)]" />
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-5">
          <Card>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle className="text-sm">Recently Visited Pages</CardTitle>
                <CardDescription>
                  Server-tracked recent navigation inside this tenant
                </CardDescription>
              </div>
              {recentPages.length > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={clearRecent.isPending}
                  onClick={() => void clearRecent.mutateAsync()}
                >
                  Clear
                </Button>
              ) : null}
            </CardHeader>
            <CardContent>
              {recentQuery.isLoading ? <LoadingSkeleton rows={4} variant="table" /> : null}
              {!recentQuery.isLoading && recentPages.length === 0 ? (
                <p className="text-xs text-[var(--plantivo-text-secondary)]">
                  Recent destinations will appear here as you move across authorized pages.
                </p>
              ) : null}
              <div className="space-y-2" data-testid="recent-pages-list">
                {recentPages.map((rec) => {
                  const Icon = resolveNavIcon(rec.iconName);
                  return (
                    <Link
                      key={rec.id}
                      href={rec.route}
                      prefetch={false}
                      className="flex items-center justify-between gap-2 rounded-md border border-[var(--plantivo-border)] px-3 py-2 text-xs hover:bg-[var(--plantivo-surface-elevated)]"
                    >
                      <span className="flex min-w-0 items-center gap-2 font-medium text-[var(--plantivo-text-primary)]">
                        <Icon className="size-3.5 shrink-0 text-[var(--plantivo-accent)]" />
                        <span className="truncate">{rec.label}</span>
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1 text-[11px] tabular-nums text-[var(--plantivo-text-secondary)]">
                        <Clock className="size-3" />
                        {formatWorkspaceDateTime(rec.lastVisitedAt, {
                          dateFormat,
                          timeFormat,
                          timezone,
                        })}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
