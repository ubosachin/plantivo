"use client";

import {
  Avatar,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  ErrorState,
  LoadingIndicator,
  PlantivoLogoIcon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@plantivo/ui";
import {
  ChevronRight,
  Command,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  Sun,
  UserCog,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as React from "react";

import { useLogout, usePlatformAuth } from "../../hooks/use-platform-auth";
import { hasPermission } from "../../hooks/use-platform-console";

import { CommandPalette } from "./command-palette";
import { CONSOLE_NAV_SECTIONS, resolveBreadcrumbs, type ConsoleNavItem } from "./navigation-config";
import { NotificationDropdown } from "./notification-dropdown";
import { ReauthProvider } from "./reauth-context";

const SIDEBAR_PREF_KEY = "plantivo_console_sidebar_collapsed";
const THEME_PREF_KEY = "plantivo_console_theme";
const PREF_CHANGE_EVENT = "plantivo-console-pref-change";

function subscribeConsolePrefs(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(PREF_CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(PREF_CHANGE_EVENT, callback);
  };
}

function readSidebarPrefSnapshot(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_PREF_KEY) === "true";
  } catch {
    return false;
  }
}

function readThemePrefSnapshot(): boolean {
  try {
    return window.localStorage.getItem(THEME_PREF_KEY) === "dark";
  } catch {
    return false;
  }
}

export function ConsoleShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { data: me, isLoading, error, refetch } = usePlatformAuth();
  const logoutMutation = useLogout();

  const collapsed = React.useSyncExternalStore(
    subscribeConsolePrefs,
    readSidebarPrefSnapshot,
    () => false,
  );
  const darkMode = React.useSyncExternalStore(
    subscribeConsolePrefs,
    readThemePrefSnapshot,
    () => false,
  );
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [paletteOpen, setPaletteOpen] = React.useState(false);

  React.useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

  React.useEffect(() => {
    if (!isLoading && error) {
      router.replace("/login");
    }
  }, [error, isLoading, router]);

  function toggleCollapsed() {
    const next = !collapsed;
    try {
      window.localStorage.setItem(SIDEBAR_PREF_KEY, next ? "true" : "false");
      window.dispatchEvent(new Event(PREF_CHANGE_EVENT));
    } catch {
      // Ignore storage errors
    }
  }

  function toggleTheme() {
    const next = !darkMode;
    try {
      window.localStorage.setItem(THEME_PREF_KEY, next ? "dark" : "light");
      window.dispatchEvent(new Event(PREF_CHANGE_EVENT));
    } catch {
      // Ignore storage errors
    }
  }

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--plantivo-background)]">
        <LoadingIndicator label="Verifying Plantivo Console session..." />
      </div>
    );
  }

  if (!me) {
    return (
      <div className="mx-auto flex min-h-screen max-w-md items-center justify-center px-4">
        <ErrorState
          title="Console Authentication Required"
          message="Your Plantivo Console session is absent or has expired."
          onRetry={() => {
            void refetch();
          }}
        />
      </div>
    );
  }

  const visibleSections = CONSOLE_NAV_SECTIONS.map((sec) => ({
    ...sec,
    items: sec.items.filter(
      (item) => !item.requiredPermission || hasPermission(me, item.requiredPermission),
    ),
  })).filter((sec) => sec.items.length > 0);

  const breadcrumbs = resolveBreadcrumbs(pathname);

  function isItemActive(item: ConsoleNavItem): boolean {
    if (pathname === item.href) return true;
    if (item.matchPrefixes) {
      return item.matchPrefixes.some((p) => pathname.startsWith(p));
    }
    return false;
  }

  function renderSidebarContent(isMobileDrawer: boolean) {
    if (!me) return null;
    const isNarrow = collapsed && !isMobileDrawer;
    return (
      <div className="flex h-full flex-col bg-[var(--plantivo-sidebar-bg)] text-slate-100">
        <div className="flex h-14 items-center justify-between border-b border-white/10 px-3.5">
          <Link
            href="/dashboard"
            className="flex items-center gap-2.5 overflow-hidden text-white focus:outline-none"
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-[var(--plantivo-sidebar-active)] text-[var(--plantivo-accent)]">
              <PlantivoLogoIcon className="size-5" accentColor="#14B88A" />
            </span>
            {!isNarrow ? (
              <div className="leading-tight">
                <p className="text-xs font-bold tracking-wider uppercase">PLANTIVO</p>
                <p className="text-[10px] tracking-wide text-slate-300">Platform Console</p>
              </div>
            ) : null}
          </Link>
          {isMobileDrawer ? (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white"
              aria-label="Close navigation menu"
            >
              <X className="size-4" />
            </button>
          ) : null}
        </div>

        <nav
          aria-label="Plantivo Console Sidebar"
          className="flex-1 space-y-4 overflow-y-auto px-2.5 py-3.5"
        >
          {visibleSections.map((section) => (
            <div key={section.sectionLabel} className="space-y-1">
              {!isNarrow ? (
                <p className="px-2.5 pb-0.5 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                  {section.sectionLabel}
                </p>
              ) : null}
              {section.items.map((item) => {
                const Icon = item.icon;
                const active = isItemActive(item);
                const linkEl = (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={false}
                    onClick={() => {
                      if (isMobileDrawer) setMobileOpen(false);
                    }}
                    data-testid={`nav-${item.href.replace(/\//g, "-").replace(/^-/, "")}`}
                    className={`group flex items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium transition-colors ${
                      active
                        ? "bg-[var(--plantivo-sidebar-active)] text-white shadow-2xs"
                        : "text-slate-300 hover:bg-white/10 hover:text-white"
                    } ${isNarrow ? "justify-center px-2" : ""}`}
                  >
                    <Icon
                      className={`size-4 shrink-0 ${
                        active
                          ? "text-[var(--plantivo-accent)]"
                          : "text-slate-300 group-hover:text-white"
                      }`}
                    />
                    {!isNarrow ? <span className="truncate">{item.label}</span> : null}
                  </Link>
                );

                if (isNarrow) {
                  return (
                    <Tooltip key={item.href}>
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
              className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-white/10 hover:text-white ${
                isNarrow ? "justify-center px-2" : ""
              }`}
            >
              <LogOut className="size-4 shrink-0" />
              {!isNarrow ? <span>Sign Out</span> : null}
            </button>
          </div>
        </nav>

        <div className="border-t border-white/10 p-3">
          {!isNarrow ? (
            <div className="flex items-center gap-2.5">
              <Avatar name={me.displayName} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium text-white">{me.displayName}</p>
                <p className="truncate text-[10px] text-slate-400">{me.platformRole}</p>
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
    <ReauthProvider>
      <div className="flex min-h-screen w-full overflow-x-hidden bg-[var(--plantivo-background)] text-[var(--plantivo-text-primary)]">
        {/* Desktop Collapsible Sidebar */}
        <aside
          data-testid="console-desktop-sidebar"
          className={`hidden shrink-0 border-r border-[var(--plantivo-border)] transition-all duration-150 lg:block ${
            collapsed ? "w-[72px]" : "w-[248px]"
          }`}
        >
          <div className="sticky top-0 h-screen">{renderSidebarContent(false)}</div>
        </aside>

        {/* Mobile Drawer Sidebar */}
        {mobileOpen ? (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div
              className="fixed inset-0 bg-slate-950/50"
              onClick={() => setMobileOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative z-10 h-full w-64 shadow-xl">
              {renderSidebarContent(true)}
            </aside>
          </div>
        ) : null}

        {/* Main Workspace */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 border-b border-[var(--plantivo-border)] bg-[var(--plantivo-surface)]/95 backdrop-blur-xs">
            <div className="flex h-14 items-center justify-between gap-2 px-4 sm:px-6">
              <div className="flex min-w-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setMobileOpen(true)}
                  className="inline-flex size-8 items-center justify-center rounded-md border border-[var(--plantivo-border)] text-[var(--plantivo-text-secondary)] hover:text-[var(--plantivo-text-primary)] lg:hidden"
                  aria-label="Open navigation menu"
                  data-testid="mobile-nav-open-btn"
                >
                  <Menu className="size-4" />
                </button>
                <button
                  type="button"
                  onClick={toggleCollapsed}
                  className="hidden size-8 items-center justify-center rounded-md border border-[var(--plantivo-border)] text-[var(--plantivo-text-secondary)] hover:text-[var(--plantivo-text-primary)] lg:inline-flex"
                  aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                  data-testid="sidebar-collapse-btn"
                >
                  {collapsed ? (
                    <PanelLeftOpen className="size-4" />
                  ) : (
                    <PanelLeftClose className="size-4" />
                  )}
                </button>

                <nav
                  aria-label="Breadcrumb"
                  className="hidden min-w-0 items-center gap-1 overflow-hidden text-xs sm:flex"
                >
                  {breadcrumbs.map((crumb, idx) => (
                    <React.Fragment key={`${crumb.label}-${idx}`}>
                      {idx > 0 ? (
                        <ChevronRight className="size-3.5 shrink-0 text-[var(--plantivo-text-secondary)]" />
                      ) : null}
                      {crumb.href ? (
                        <Link
                          href={crumb.href}
                          className="shrink-0 whitespace-nowrap text-[var(--plantivo-text-secondary)] hover:text-[var(--plantivo-text-primary)]"
                        >
                          {crumb.label}
                        </Link>
                      ) : (
                        <span className="truncate whitespace-nowrap font-medium text-[var(--plantivo-text-primary)]">
                          {crumb.label}
                        </span>
                      )}
                    </React.Fragment>
                  ))}
                </nav>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setPaletteOpen(true)}
                  className="gap-2 px-2.5"
                  data-testid="command-palette-trigger"
                >
                  <Command className="size-3.5 text-[var(--plantivo-text-secondary)]" />
                  <span className="hidden text-xs text-[var(--plantivo-text-secondary)] md:inline">
                    Quick Search
                  </span>
                  <kbd className="hidden rounded border border-[var(--plantivo-border)] px-1 text-[10px] text-[var(--plantivo-text-secondary)] md:inline">
                    ⌘K
                  </kbd>
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={toggleTheme}
                  aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
                  className="px-2"
                  data-testid="theme-toggle-btn"
                >
                  {darkMode ? <Sun className="size-4" /> : <Moon className="size-4" />}
                </Button>

                <NotificationDropdown />

                <Badge
                  variant="accent"
                  className="hidden sm:inline-flex"
                  data-testid="console-role-badge"
                >
                  {me.platformRole}
                </Badge>

                <Badge variant="success" className="hidden shrink-0 2xl:inline-flex">
                  <ShieldCheck className="size-3" />
                  MFA Verified
                </Badge>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="inline-flex items-center gap-2 rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-2 py-1 text-xs font-medium hover:bg-[var(--plantivo-surface-elevated)]"
                      data-testid="console-profile-menu-btn"
                    >
                      <Avatar name={me.displayName} size="sm" />
                      <span className="hidden max-w-[120px] truncate md:inline">
                        {me.displayName}
                      </span>
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    <div className="border-b border-[var(--plantivo-border)] px-2.5 py-2 text-xs">
                      <p className="font-semibold text-[var(--plantivo-text-primary)]">
                        {me.displayName}
                      </p>
                      <p className="truncate text-[11px] text-[var(--plantivo-text-secondary)]">
                        {me.normalizedEmail}
                      </p>
                    </div>
                    <DropdownMenuItem onSelect={() => router.push("/profile")}>
                      <UserCog className="mr-2 size-3.5" />
                      My Profile
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => router.push("/settings/security")}>
                      <ShieldCheck className="mr-2 size-3.5" />
                      Account Security & MFA
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => router.push("/settings/sessions")}>
                      <ShieldCheck className="mr-2 size-3.5" />
                      My Device Sessions
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => router.push("/settings/login-history")}>
                      <ShieldCheck className="mr-2 size-3.5" />
                      Login History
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
                  data-testid="console-logout-btn"
                >
                  <LogOut className="size-3.5" />
                  <span className="hidden sm:inline">Sign Out</span>
                </Button>
              </div>
            </div>
          </header>

          <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-6 sm:px-6">
            {children}
          </main>
        </div>

        <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      </div>
    </ReauthProvider>
  );
}
