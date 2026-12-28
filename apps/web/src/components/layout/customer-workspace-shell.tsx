"use client";

import type { QuickActionRegistryEntry } from "@plantivo/contracts";
import {
  Alert,
  Avatar,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  OrganizationLogo,
  PlantivoLogoIcon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  UnsavedChangesDialog,
  mapSafeAuthErrorMessage,
} from "@plantivo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  Command,
  Factory,
  HelpCircle,
  LayoutGrid,
  LogOut,
  Menu,
  Moon,
  MonitorSmartphone,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Shield,
  SlidersHorizontal,
  Star,
  Sun,
  User,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as React from "react";

import {
  broadcastTenantAuthSync,
  getTenantApiClient,
  navigateWithTenantAuthStep,
  useLogout,
  useTenantAuth,
} from "../../hooks/use-tenant-auth";
import {
  useFavoriteMutations,
  useSelectWorkspacePlant,
  useWorkspaceNavigation,
  useWorkspacePlants,
  useWorkspacePreferences,
} from "../../hooks/use-workspace";
import { resolveSafeTenantCssVariables } from "../../lib/workspace-theme";
import { useWorkspaceUi } from "../../providers/workspace-context";

import { clearTenantSearchHistoryStorage, WorkspaceCommandPalette } from "./command-palette";
import { resolveNavIcon } from "./nav-icons";
import { WorkspaceNotificationDropdown } from "./notification-dropdown";

const ROUTE_BREADCRUMB_MAP: Record<string, Array<{ label: string; href?: string | undefined }>> = {
  "/dashboard": [{ label: "Dashboard" }],
  "/workspace": [{ label: "My Workspace" }],
  "/workspace/modules": [
    { label: "My Workspace", href: "/workspace" },
    { label: "Module Launcher" },
  ],
  "/workspace/notes": [{ label: "My Workspace", href: "/workspace" }, { label: "Personal Notes" }],
  "/tasks": [{ label: "My Tasks" }],
  "/tasks/new": [{ label: "My Tasks", href: "/tasks" }, { label: "Create Task" }],
  "/calendar": [{ label: "Calendar" }],
  "/favorites": [{ label: "Favorites" }],
  "/notifications": [{ label: "Notifications" }],
  "/activity": [{ label: "Recent Activity" }],
  "/profile": [{ label: "My Profile" }],
  "/help": [{ label: "Help Centre" }],
  "/settings/preferences": [{ label: "Settings" }, { label: "Preferences & Appearance" }],
  "/settings/security": [{ label: "Settings" }, { label: "Account Security" }],
  "/settings/sessions": [{ label: "Settings" }, { label: "Active Sessions" }],
  "/settings/login-history": [{ label: "Settings" }, { label: "Login History" }],
};

function resolveWorkspaceBreadcrumbs(pathname: string) {
  if (ROUTE_BREADCRUMB_MAP[pathname]) {
    return ROUTE_BREADCRUMB_MAP[pathname]!;
  }
  if (pathname.startsWith("/tasks/")) {
    return [{ label: "My Tasks", href: "/tasks" }, { label: "Task Details" }];
  }
  return [{ label: "Workspace" }];
}

export function CustomerWorkspaceShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { data: me } = useTenantAuth();
  const logoutMutation = useLogout();
  const {
    theme,
    isDark,
    density,
    sidebarCollapsed,
    hasUnsavedChanges,
    setHasUnsavedChanges,
    setLocalTheme,
    setLocalDensity,
    setLocalSidebarCollapsed,
    syncFromServerPreferences,
  } = useWorkspaceUi();

  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [companyFilter, setCompanyFilter] = React.useState("");
  const [switchError, setSwitchError] = React.useState<string | null>(null);
  const [pendingContextAction, setPendingContextAction] = React.useState<
    null | { kind: "company"; id: string } | { kind: "plant"; id: string | null }
  >(null);

  const navQuery = useWorkspaceNavigation();
  const prefsQuery = useWorkspacePreferences();
  const plantsQuery = useWorkspacePlants();
  const selectPlantMutation = useSelectWorkspacePlant();
  const { addFavorite, removeFavorite } = useFavoriteMutations();

  React.useEffect(() => {
    if (prefsQuery.data) {
      syncFromServerPreferences(prefsQuery.data);
    }
  }, [prefsQuery.data, syncFromServerPreferences]);

  // Track authorized navigation visit cleanly
  const lastTrackedRef = React.useRef<string>("");
  React.useEffect(() => {
    if (!me || !navQuery.data) return;
    const allItems = navQuery.data.sections.flatMap((s) => s.items);
    const matched = allItems.find((item) => item.route === pathname);
    if (!matched) return;
    const trackKey = `${me.tenant.tenantId}:${me.activeCompany?.companyId ?? ""}:${matched.key}`;
    if (lastTrackedRef.current === trackKey) return;
    lastTrackedRef.current = trackKey;
    void getTenantApiClient()
      .workspace.trackRecentPage(matched.key)
      .then(() => {
        void queryClient.invalidateQueries({ queryKey: ["workspace", "recent-pages"] });
        void queryClient.invalidateQueries({ queryKey: ["workspace", "navigation"] });
      })
      .catch(() => undefined);
  }, [me, navQuery.data, pathname, queryClient]);

  const orgsQuery = useQuery({
    queryKey: ["tenant-auth", "organizations", me?.userId],
    enabled: Boolean(me),
    queryFn: async () => (await getTenantApiClient().tenantAuth.organizations()).data.organizations,
    staleTime: 60_000,
  });

  const switchCompanyMutation = useMutation({
    mutationFn: async (companyId: string) => {
      await queryClient.cancelQueries();
      return (await getTenantApiClient().tenantAuth.switchCompany({ companyId })).data;
    },
    onSuccess: async () => {
      setSwitchError(null);
      setCompanyFilter("");
      if (me) {
        clearTenantSearchHistoryStorage(
          me.tenant.tenantId,
          me.activeCompany?.companyId ?? null,
          me.userId,
        );
      }
      queryClient.clear();
      broadcastTenantAuthSync("COMPANY_SWITCH");
      await queryClient.invalidateQueries({ queryKey: ["tenant-auth"] });
      router.refresh();
    },
    onError: (err) => {
      setSwitchError(mapSafeAuthErrorMessage(err));
    },
  });

  const switchOrgMutation = useMutation({
    mutationFn: async (tenantId: string) => {
      await queryClient.cancelQueries();
      return (await getTenantApiClient().tenantAuth.switchOrganization({ tenantId })).data;
    },
    onSuccess: (step) => {
      setSwitchError(null);
      clearTenantSearchHistoryStorage();
      queryClient.clear();
      navigateWithTenantAuthStep(step, router);
    },
    onError: (err) => {
      setSwitchError(mapSafeAuthErrorMessage(err));
    },
  });

  const updatePrefMutation = useMutation({
    mutationFn: async (
      patch: Partial<{
        theme: "light" | "dark" | "system";
        density: "comfortable" | "compact";
        sidebarCollapsed: boolean;
      }>,
    ) => (await getTenantApiClient().workspace.updatePreferences(patch)).data,
    onSuccess: (updated) => {
      syncFromServerPreferences(updated);
      void queryClient.invalidateQueries({ queryKey: ["workspace", "preferences"] });
    },
  });

  if (!me) return null;

  const cssVars = resolveSafeTenantCssVariables({
    branding: me.branding,
    isDark,
  }) as React.CSSProperties;

  const sections = navQuery.data?.sections ?? [];
  const favorites = navQuery.data?.favorites ?? [];
  const quickActions = navQuery.data?.quickActions ?? [];
  const plantContext = plantsQuery.data;
  const breadcrumbs = resolveWorkspaceBreadcrumbs(pathname);
  const multipleOrgs = (orgsQuery.data ?? []).length > 1;
  const filteredCompanies = me.availableCompanies.filter(
    (c) =>
      !companyFilter.trim() ||
      c.displayName.toLowerCase().includes(companyFilter.toLowerCase()) ||
      c.companyCode.toLowerCase().includes(companyFilter.toLowerCase()),
  );

  function executeCompanySwitch(companyId: string) {
    if (companyId === me?.activeCompany?.companyId) return;
    if (hasUnsavedChanges) {
      setPendingContextAction({ kind: "company", id: companyId });
      return;
    }
    switchCompanyMutation.mutate(companyId);
  }

  async function executePlantSwitch(plantId: string | null) {
    if (!me) return;
    if ((plantContext?.activePlant?.plantId ?? null) === plantId) return;
    if (hasUnsavedChanges) {
      setPendingContextAction({ kind: "plant", id: plantId });
      return;
    }
    await queryClient.cancelQueries({ queryKey: ["workspace"] });
    selectPlantMutation.mutate({
      plantId,
      ...(me.activeCompany?.companyId ? { expectedCompanyId: me.activeCompany.companyId } : {}),
    });
  }

  function handleQuickAction(action: QuickActionRegistryEntry) {
    if (action.key === "quick.switch_company" && me && me.availableCompanies.length > 1) {
      const trigger = document.querySelector<HTMLButtonElement>(
        '[data-testid="company-switcher-trigger"]',
      );
      trigger?.click();
      return;
    }
    router.push(action.destinationRoute);
  }

  function toggleThemeMode() {
    const next = isDark ? "light" : "dark";
    setLocalTheme(next);
    updatePrefMutation.mutate({ theme: next });
  }

  function toggleSidebar() {
    const next = !sidebarCollapsed;
    setLocalSidebarCollapsed(next);
    updatePrefMutation.mutate({ sidebarCollapsed: next });
  }

  function toggleDensityMode() {
    const next = density === "compact" ? "comfortable" : "compact";
    setLocalDensity(next);
    updatePrefMutation.mutate({ density: next });
  }

  function renderSidebarContent(isMobileDrawer: boolean) {
    if (!me) return null;
    const isNarrow = sidebarCollapsed && !isMobileDrawer;

    return (
      <div className="flex h-full flex-col bg-[var(--plantivo-sidebar-bg)] text-slate-100">
        {/* Top brand lockup */}
        <div className="flex h-16 items-center justify-between border-b border-white/10 px-3.5">
          <Link
            href="/dashboard"
            prefetch={false}
            className="flex min-w-0 items-center gap-2.5 text-white focus:outline-none"
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-[var(--plantivo-sidebar-active)] text-[var(--plantivo-accent)]">
              <PlantivoLogoIcon className="size-5" accentColor="#14B88A" />
            </span>
            {!isNarrow ? (
              <div className="min-w-0 leading-tight">
                <p className="truncate text-xs font-bold tracking-wider uppercase">
                  {me.branding.displayName}
                </p>
                <p className="truncate text-[10px] text-slate-300">{me.tenant.displayName}</p>
              </div>
            ) : null}
          </Link>
          {isMobileDrawer ? (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white"
              aria-label="Close navigation drawer"
            >
              <X className="size-4" />
            </button>
          ) : null}
        </div>

        {/* Scrollable Navigation */}
        <nav
          aria-label="Customer ERP Workspace Navigation"
          className="flex-1 space-y-4 overflow-y-auto px-2.5 py-3.5"
        >
          {!isNarrow && favorites.length > 0 ? (
            <div className="space-y-1">
              <p className="px-2.5 pb-0.5 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                Favorites
              </p>
              {favorites.slice(0, 5).map((fav) => {
                const FavIcon = resolveNavIcon(fav.iconName);
                const active = pathname === fav.route;
                return (
                  <Link
                    key={fav.id}
                    href={fav.route}
                    prefetch={false}
                    onClick={() => isMobileDrawer && setMobileOpen(false)}
                    className={`flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? "bg-[var(--plantivo-sidebar-active)] text-white"
                        : "text-slate-300 hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <FavIcon className="size-3.5 shrink-0 text-[var(--plantivo-accent)]" />
                      <span className="truncate">{fav.label}</span>
                    </span>
                    <Star className="size-3 shrink-0 fill-amber-400 text-amber-400" />
                  </Link>
                );
              })}
            </div>
          ) : null}

          {sections.map((section) => (
            <div key={section.section} className="space-y-1">
              {!isNarrow ? (
                <p className="px-2.5 pb-0.5 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                  {section.sectionLabel}
                </p>
              ) : null}
              {section.items.map((item) => {
                const Icon = resolveNavIcon(item.iconName);
                const active =
                  pathname === item.route ||
                  Boolean(item.matchPrefixes?.some((p) => pathname.startsWith(p)));
                const linkEl = (
                  <div key={item.key} className="group flex items-center gap-1">
                    <Link
                      href={item.route}
                      prefetch={false}
                      onClick={() => {
                        if (isMobileDrawer) setMobileOpen(false);
                      }}
                      data-testid={`nav-${item.key.replace(/\./g, "-")}`}
                      className={`flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-2.5 py-2 text-xs font-medium transition-colors ${
                        active
                          ? "bg-[var(--plantivo-sidebar-active)] text-white shadow-2xs"
                          : "text-slate-300 hover:bg-white/10 hover:text-white"
                      } ${isNarrow ? "justify-center px-2" : ""}`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className={`size-4 shrink-0 ${
                            active
                              ? "text-[var(--plantivo-accent)]"
                              : "text-slate-300 group-hover:text-white"
                          }`}
                        />
                        {!isNarrow ? <span className="truncate">{item.label}</span> : null}
                      </span>
                      {!isNarrow && item.badgeCount !== null && item.badgeCount > 0 ? (
                        <span className="rounded-full bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
                          {item.badgeCount}
                        </span>
                      ) : null}
                    </Link>
                    {!isNarrow && item.favoriteEligible ? (
                      <button
                        type="button"
                        aria-label={
                          item.isFavorite ? `Unfavorite ${item.label}` : `Favorite ${item.label}`
                        }
                        onClick={() => {
                          const existing = favorites.find((f) => f.navigationKey === item.key);
                          if (existing) {
                            removeFavorite.mutate(existing.id);
                          } else {
                            addFavorite.mutate({ navigationKey: item.key, pinned: false });
                          }
                        }}
                        className={`rounded p-1 transition-opacity ${
                          item.isFavorite
                            ? "text-amber-400 opacity-100"
                            : "text-slate-400 opacity-0 group-hover:opacity-100 hover:text-white"
                        }`}
                      >
                        <Star className={`size-3 ${item.isFavorite ? "fill-amber-400" : ""}`} />
                      </button>
                    ) : null}
                  </div>
                );

                if (isNarrow) {
                  return (
                    <Tooltip key={item.key}>
                      <TooltipTrigger asChild>{linkEl}</TooltipTrigger>
                      <TooltipContent side="right">{item.label}</TooltipContent>
                    </Tooltip>
                  );
                }
                return linkEl;
              })}
            </div>
          ))}

          <div className="border-t border-white/10 pt-2">
            <button
              type="button"
              onClick={() => logoutMutation.mutate({})}
              disabled={logoutMutation.isPending}
              data-testid="sidebar-logout-btn"
              className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-white/10 hover:text-white ${
                isNarrow ? "justify-center px-2" : ""
              }`}
            >
              <LogOut className="size-4 shrink-0" />
              {!isNarrow ? <span>Sign Out</span> : null}
            </button>
          </div>
        </nav>

        {/* Bottom Employee Footer */}
        <div className="border-t border-white/10 p-3">
          {!isNarrow ? (
            <div className="flex items-center gap-2.5">
              {me.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={me.avatarUrl}
                  alt={me.displayName}
                  className="size-8 shrink-0 rounded-full object-cover"
                />
              ) : (
                <Avatar name={me.displayName} size="sm" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-white">{me.displayName}</p>
                <p className="truncate text-[10px] text-slate-400">
                  {me.activeCompany?.displayName ?? me.tenant.tenantCode}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex justify-center">
              <Avatar name={me.displayName} size="sm" />
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      style={cssVars}
      className="flex min-h-screen w-full overflow-x-hidden bg-[var(--plantivo-background)] text-[var(--plantivo-text-primary)]"
    >
      {/* Desktop Collapsible Sidebar (250px expanded / 68px collapsed) */}
      <aside
        data-testid="workspace-desktop-sidebar"
        className={`hidden shrink-0 border-r border-[var(--plantivo-border)] transition-all duration-150 lg:block ${
          sidebarCollapsed ? "w-[68px]" : "w-[250px]"
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebarContent(false)}</div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside
            className="relative z-10 h-full w-64 shadow-xl"
            data-testid="workspace-mobile-drawer"
          >
            {renderSidebarContent(true)}
          </aside>
        </div>
      ) : null}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky 64px Header */}
        <header className="sticky top-0 z-30 border-b border-[var(--plantivo-border)] bg-[var(--plantivo-surface)]/95 backdrop-blur-xs">
          <div className="flex h-16 items-center justify-between gap-2 px-3 sm:px-5">
            {/* Left: Sidebar Toggle & Breadcrumbs */}
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-[var(--plantivo-border)] text-[var(--plantivo-text-secondary)] hover:text-[var(--plantivo-text-primary)] lg:hidden"
                aria-label="Open navigation menu"
                data-testid="mobile-nav-open-btn"
              >
                <Menu className="size-4" />
              </button>
              <button
                type="button"
                onClick={toggleSidebar}
                className="hidden size-8 shrink-0 items-center justify-center rounded-md border border-[var(--plantivo-border)] text-[var(--plantivo-text-secondary)] hover:text-[var(--plantivo-text-primary)] lg:inline-flex"
                aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                data-testid="sidebar-collapse-btn"
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen className="size-4" />
                ) : (
                  <PanelLeftClose className="size-4" />
                )}
              </button>

              <nav
                aria-label="Breadcrumb"
                className="hidden min-w-0 items-center gap-1 text-xs sm:flex"
                data-testid="workspace-breadcrumbs"
              >
                {breadcrumbs.map((crumb, idx) => (
                  <React.Fragment key={`${crumb.label}-${idx}`}>
                    {idx > 0 ? (
                      <ChevronRight className="size-3.5 shrink-0 text-[var(--plantivo-text-secondary)]" />
                    ) : null}
                    {crumb.href ? (
                      <Link
                        href={crumb.href}
                        prefetch={false}
                        className="shrink-0 whitespace-nowrap text-[var(--plantivo-text-secondary)] hover:text-[var(--plantivo-text-primary)]"
                      >
                        {crumb.label}
                      </Link>
                    ) : (
                      <span className="truncate whitespace-nowrap font-semibold text-[var(--plantivo-text-primary)]">
                        {crumb.label}
                      </span>
                    )}
                  </React.Fragment>
                ))}
              </nav>
            </div>

            {/* Center: Global Search Field Trigger */}
            <div className="hidden shrink-0 justify-center px-1 xl:flex 2xl:min-w-0 2xl:flex-1 2xl:px-2">
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                data-testid="workspace-global-search-trigger"
                className="flex h-9 shrink-0 items-center justify-between gap-2 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface-elevated)] px-2.5 text-xs text-[var(--plantivo-text-secondary)] transition-colors hover:border-[var(--plantivo-accent)] 2xl:w-full 2xl:max-w-sm 2xl:px-3"
              >
                <span className="flex items-center gap-1.5 whitespace-nowrap 2xl:min-w-0">
                  <Search className="size-3.5 shrink-0" />
                  <span className="2xl:hidden">Search</span>
                  <span className="hidden truncate 2xl:inline">Search pages, tasks, notes...</span>
                </span>
                <kbd className="inline-flex shrink-0 items-center gap-0.5 rounded border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-1.5 py-0.5 text-[10px]">
                  <Command className="size-2.5" />K
                </kbd>
              </button>
            </div>

            {/* Right: Context Switchers, Quick Actions, Bell, Theme, Profile */}
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setPaletteOpen(true)}
                className="px-2 xl:hidden"
                aria-label="Open global search"
                data-testid="workspace-mobile-search-btn"
              >
                <Search className="size-3.5" />
              </Button>

              {/* Active Company Switcher */}
              {me.availableCompanies.length > 0 ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="secondary"
                      size="sm"
                      data-testid="company-switcher-trigger"
                      disabled={switchCompanyMutation.isPending}
                      className="max-w-[155px] sm:max-w-[175px] 2xl:max-w-[215px]"
                    >
                      <OrganizationLogo
                        name={me.activeCompany?.displayName ?? me.tenant.displayName}
                        primaryColor={me.branding.primaryColor}
                        accentColor={me.branding.accentColor}
                        size="sm"
                        className="hidden size-5 text-[9px] sm:inline-flex"
                      />
                      <span className="truncate text-xs" data-testid="active-company-label">
                        {me.activeCompany
                          ? `${me.activeCompany.displayName} (${me.activeCompany.companyCode})`
                          : "Select Company"}
                      </span>
                      <ChevronDown className="size-3.5 shrink-0 opacity-60" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-72 p-1.5">
                    {me.availableCompanies.length > 2 ? (
                      <div className="mb-1.5 px-1">
                        <Input
                          value={companyFilter}
                          onChange={(e) => setCompanyFilter(e.target.value)}
                          placeholder="Filter authorized companies..."
                          className="h-7.5 text-xs"
                        />
                      </div>
                    ) : null}
                    <DropdownMenuGroup>
                      {filteredCompanies.map((comp) => (
                        <DropdownMenuItem
                          key={comp.companyId}
                          data-testid={`switch-company-${comp.companyCode}`}
                          onClick={() => executeCompanySwitch(comp.companyId)}
                        >
                          <div className="flex w-full items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-medium">{comp.displayName}</p>
                              <p className="truncate text-[10px] text-[var(--plantivo-text-secondary)]">
                                {comp.companyCode} · {comp.roleSummary}
                              </p>
                            </div>
                            {comp.companyId === me.activeCompany?.companyId ? (
                              <Badge variant="success">Active</Badge>
                            ) : null}
                          </div>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}

              {/* Authorized Plant Selector (hidden when irrelevant) */}
              {plantContext?.switcherVisible ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="secondary"
                      size="sm"
                      data-testid="plant-switcher-trigger"
                      disabled={selectPlantMutation.isPending}
                      className="hidden max-w-[175px] sm:inline-flex"
                    >
                      <Factory className="size-3.5 shrink-0 text-[var(--plantivo-accent)]" />
                      <span
                        className="truncate text-xs"
                        data-testid="active-plant-label"
                        title={
                          plantContext.activePlant
                            ? `${plantContext.activePlant.name} (${plantContext.activePlant.plantCode})`
                            : "All Plants"
                        }
                      >
                        {plantContext.activePlant
                          ? `${plantContext.activePlant.name} (${plantContext.activePlant.plantCode})`
                          : "All Plants"}
                      </span>
                      <ChevronDown className="size-3.5 shrink-0 opacity-60" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-64 p-1">
                    {plantContext.consolidatedAllowed ? (
                      <DropdownMenuItem
                        data-testid="select-plant-all"
                        onClick={() => void executePlantSwitch(null)}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="font-medium">All Authorized Plants</span>
                          {!plantContext.activePlant ? (
                            <Check className="size-3.5 text-[var(--plantivo-accent)]" />
                          ) : null}
                        </div>
                      </DropdownMenuItem>
                    ) : null}
                    {plantContext.availablePlants.map((pl) => (
                      <DropdownMenuItem
                        key={pl.plantId}
                        data-testid={`select-plant-${pl.plantCode}`}
                        onClick={() => void executePlantSwitch(pl.plantId)}
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium">{pl.name}</p>
                            <p className="truncate text-[10px] text-[var(--plantivo-text-secondary)]">
                              {pl.plantCode}
                              {pl.branchName ? ` · ${pl.branchName}` : ""}
                            </p>
                          </div>
                          {plantContext.activePlant?.plantId === pl.plantId ? (
                            <Check className="size-3.5 shrink-0 text-[var(--plantivo-accent)]" />
                          ) : null}
                        </div>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}

              {/* Quick Create Actions */}
              {quickActions.length > 0 ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="primary"
                      size="sm"
                      aria-label="Quick Actions"
                      data-testid="quick-actions-trigger"
                      className="px-2.5"
                    >
                      <Plus className="size-3.5" />
                      <span className="hidden xl:inline">Quick Create</span>
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-60 p-1">
                    {quickActions.map((qa) => {
                      const QIcon = resolveNavIcon(qa.iconName);
                      return (
                        <DropdownMenuItem
                          key={qa.key}
                          data-testid={`quick-action-${qa.key.replace(/\./g, "-")}`}
                          onClick={() => handleQuickAction(qa)}
                        >
                          <QIcon className="mr-2 size-3.5 text-[var(--plantivo-accent)]" />
                          <span>{qa.label}</span>
                        </DropdownMenuItem>
                      );
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}

              {/* Notifications Dropdown */}
              <WorkspaceNotificationDropdown />

              {/* Theme Toggle */}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={toggleThemeMode}
                aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
                data-testid="workspace-theme-toggle-btn"
                className="px-2"
              >
                {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
              </Button>

              {/* Profile Menu Dropdown */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    data-testid="workspace-profile-menu-btn"
                    className="inline-flex items-center gap-2 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2 py-1 text-xs font-medium hover:bg-[var(--plantivo-surface-elevated)]"
                  >
                    {me.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={me.avatarUrl}
                        alt={me.displayName}
                        className="size-6 rounded-full object-cover"
                      />
                    ) : (
                      <Avatar name={me.displayName} size="sm" className="size-6 text-[10px]" />
                    )}
                    <span className="hidden max-w-[110px] truncate lg:inline">
                      {me.displayName}
                    </span>
                    <ChevronDown className="size-3 opacity-60" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64 p-1">
                  <div className="border-b border-[var(--plantivo-border)] px-2.5 py-2 text-xs">
                    <p className="font-semibold text-[var(--plantivo-text-primary)]">
                      {me.displayName}
                    </p>
                    <p className="truncate text-[11px] text-[var(--plantivo-text-secondary)]">
                      {me.normalizedEmail}
                    </p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {me.employeeCode ? <Badge variant="neutral">{me.employeeCode}</Badge> : null}
                      {me.roleCodes[0] ? <Badge variant="accent">{me.roleCodes[0]}</Badge> : null}
                    </div>
                  </div>
                  <DropdownMenuItem onSelect={() => router.push("/profile")}>
                    <User className="mr-2 size-3.5" />
                    My Profile
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => router.push("/settings/preferences")}>
                    <SlidersHorizontal className="mr-2 size-3.5" />
                    Preferences ({theme} · {density})
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={toggleDensityMode}>
                    <LayoutGrid className="mr-2 size-3.5" />
                    Toggle {density === "compact" ? "Comfortable" : "Compact"} View
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => router.push("/settings/security")}>
                    <Shield className="mr-2 size-3.5" />
                    Account Security & MFA
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => router.push("/settings/sessions")}>
                    <MonitorSmartphone className="mr-2 size-3.5" />
                    Active Sessions
                  </DropdownMenuItem>
                  {multipleOrgs ? (
                    <DropdownMenuItem onSelect={() => router.push("/select-organization")}>
                      <Building2 className="mr-2 size-3.5" />
                      Switch Organization ({orgsQuery.data?.length})
                    </DropdownMenuItem>
                  ) : null}
                  {multipleOrgs
                    ? (orgsQuery.data ?? [])
                        .filter((o) => o.tenantId !== me.tenant.tenantId)
                        .slice(0, 3)
                        .map((o) => (
                          <DropdownMenuItem
                            key={o.tenantId}
                            onSelect={() => switchOrgMutation.mutate(o.tenantId)}
                          >
                            <Building2 className="mr-2 size-3.5 text-[var(--plantivo-accent)]" />
                            Switch to {o.displayName}
                          </DropdownMenuItem>
                        ))
                    : null}
                  <DropdownMenuItem onSelect={() => router.push("/help")}>
                    <HelpCircle className="mr-2 size-3.5" />
                    Help Centre
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => logoutMutation.mutate({ allDevices: true })}>
                    <LogOut className="mr-2 size-3.5 text-[var(--plantivo-danger)]" />
                    Sign Out All Devices
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => logoutMutation.mutate({})}
                disabled={logoutMutation.isPending}
                data-testid="logout-btn"
                aria-label="Sign Out"
                title="Sign Out"
                className="px-2.5"
              >
                <LogOut className="size-3.5" />
                <span className="hidden 2xl:inline">Sign Out</span>
              </Button>
            </div>
          </div>
        </header>

        {/* Subscription & Switch Context Banners */}
        <main className="mx-auto flex w-full max-w-[1480px] flex-1 flex-col gap-5 p-[var(--plantivo-space-page,1.25rem)]">
          {me.tenant.accessMode === "GRACE_READ_ONLY" ? (
            <Alert variant="warning" title="Grace Period Access Notice">
              Your organization subscription is in a temporary grace window. Workspace records
              remain readable while billing renewal is finalized.
            </Alert>
          ) : null}
          {switchError ? <Alert variant="danger">{switchError}</Alert> : null}
          {children}
        </main>
      </div>

      <WorkspaceCommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        quickActions={quickActions}
        onQuickAction={handleQuickAction}
      />

      <UnsavedChangesDialog
        open={Boolean(pendingContextAction)}
        onOpenChange={(open) => {
          if (!open) setPendingContextAction(null);
        }}
        onDiscard={() => {
          const action = pendingContextAction;
          setHasUnsavedChanges(false);
          setPendingContextAction(null);
          if (!action) return;
          if (action.kind === "company") {
            switchCompanyMutation.mutate(action.id);
          } else {
            void selectPlantMutation.mutate({
              plantId: action.id,
              ...(me.activeCompany?.companyId
                ? { expectedCompanyId: me.activeCompany.companyId }
                : {}),
            });
          }
        }}
      />
    </div>
  );
}
