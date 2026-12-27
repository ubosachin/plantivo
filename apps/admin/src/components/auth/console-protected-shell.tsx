"use client";

import { ApiClientError } from "@plantivo/api-client";
import {
  Badge,
  Button,
  ErrorState,
  LoadingIndicator,
  PlantivoBrandMark,
  mapSafeAuthErrorMessage,
} from "@plantivo/ui";
import {
  History,
  LayoutDashboard,
  LogOut,
  MonitorSmartphone,
  Shield,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as React from "react";

import {
  useLogout,
  usePlatformAuth,
  usePlatformAuthSyncListener,
} from "../../hooks/use-platform-auth";

export function ConsoleProtectedShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { data: me, isLoading, isError, error } = usePlatformAuth();
  const logoutMutation = useLogout();

  const onSessionLost = React.useCallback(() => {
    router.replace("/session-expired");
  }, [router]);
  usePlatformAuthSyncListener(onSessionLost);

  React.useEffect(() => {
    if (isLoading || !isError || !error) return;
    if (error instanceof ApiClientError) {
      if (error.code === "SESSION_EXPIRED" || error.code === "SESSION_REVOKED") {
        router.replace("/session-expired");
      } else if (error.code === "ACCOUNT_SUSPENDED" || error.code === "ACCOUNT_INACTIVE") {
        router.replace("/account-restricted");
      } else if (error.status === 401) {
        router.replace("/login");
      } else if (error.status === 403) {
        router.replace("/403");
      }
    } else {
      router.replace("/login");
    }
  }, [error, isError, isLoading, router]);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F1F5F9]">
        <LoadingIndicator label="Verifying Control Plane MFA session..." />
      </div>
    );
  }

  if (isError || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F1F5F9] p-4">
        <ErrorState
          title="Control Plane Session Required"
          message={mapSafeAuthErrorMessage(error)}
          onRetry={() => router.replace("/login")}
        />
      </div>
    );
  }

  const navItems = [
    { href: "/dashboard", label: "Control Plane", icon: LayoutDashboard },
    { href: "/settings/security", label: "Security & MFA", icon: Shield },
    { href: "/settings/sessions", label: "Active Devices", icon: MonitorSmartphone },
    { href: "/settings/login-history", label: "Login History", icon: History },
  ];

  return (
    <div className="min-h-screen bg-[#F1F5F9]">
      <header className="border-b border-[#1E334D] bg-[#0B1725] text-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <PlantivoBrandMark
            title="PLANTIVO CONSOLE"
            subtitle="Platform Administration"
            primaryColor="#122437"
            accentColor="#20C69A"
            inverted
          />

          <div className="flex flex-wrap items-center gap-2">
            <Badge
              className="border-[#244462] bg-[#122437] text-[#20C69A]"
              data-testid="console-role-badge"
            >
              {me.platformRole}
            </Badge>
            <Badge variant="success">
              <ShieldCheck className="size-3" />
              Mandatory MFA Verified
            </Badge>
            <Button
              variant="secondary"
              size="sm"
              className="border-[#244462] bg-[#122437] text-white hover:bg-[#19324B]"
              onClick={() => logoutMutation.mutate({})}
              disabled={logoutMutation.isPending}
              data-testid="console-logout-btn"
            >
              <LogOut className="size-3.5" />
              Sign Out
            </Button>
          </div>
        </div>

        <nav className="mx-auto flex max-w-5xl items-center gap-1 overflow-x-auto border-t border-[#1A3049] px-4 py-1.5 sm:px-6">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? "bg-[#20C69A] text-[#08221B]"
                    : "text-slate-300 hover:bg-[#122437] hover:text-white"
                }`}
              >
                <Icon className="size-3.5" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto flex max-w-5xl flex-col gap-5 px-4 py-6 sm:px-6">{children}</main>
    </div>
  );
}
