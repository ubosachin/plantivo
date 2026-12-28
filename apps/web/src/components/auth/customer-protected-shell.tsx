"use client";

import { ApiClientError } from "@plantivo/api-client";
import { Alert, Button, ErrorState, LoadingIndicator, mapSafeAuthErrorMessage } from "@plantivo/ui";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as React from "react";

import {
  isIntentionalTenantSignOut,
  useLogout,
  useTenantAuth,
  useTenantAuthSyncListener,
} from "../../hooks/use-tenant-auth";
import { CustomerWorkspaceShell } from "../layout/customer-workspace-shell";

export function CustomerProtectedShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { data: me, isLoading, isError, error } = useTenantAuth();
  const logoutMutation = useLogout();

  const onSessionLost = React.useCallback(() => {
    router.replace("/session-expired");
  }, [router]);
  useTenantAuthSyncListener(onSessionLost);

  React.useEffect(() => {
    if (isIntentionalTenantSignOut()) return;
    if (isLoading || !isError || !error) return;
    if (error instanceof ApiClientError) {
      if (error.code === "SESSION_EXPIRED" || error.code === "SESSION_REVOKED") {
        router.replace("/session-expired");
      } else if (error.code === "SUBSCRIPTION_EXPIRED" || error.code === "SUBSCRIPTION_REQUIRED") {
        router.replace("/subscription-expired");
      } else if (
        error.code === "ACCOUNT_SUSPENDED" ||
        error.code === "TENANT_SUSPENDED" ||
        error.code === "ACCOUNT_INACTIVE"
      ) {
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
      <div className="flex min-h-screen items-center justify-center bg-[var(--plantivo-background)]">
        <LoadingIndicator label="Verifying authenticated workspace session..." />
      </div>
    );
  }

  if (isError || !me) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--plantivo-background)] p-4">
        <ErrorState
          title="Authentication Required"
          message={mapSafeAuthErrorMessage(error)}
          onRetry={() => router.replace("/login")}
        />
      </div>
    );
  }

  if (me.tenant.accessMode === "EXPIRED_RESTRICTED" && pathname !== "/subscription-expired") {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[var(--plantivo-background)] p-6">
        <Alert variant="warning" title="Subscription Restricted">
          Your organization&apos;s subscription is expired. Business ERP modules are unavailable,
          while account security remains accessible.
        </Alert>
        <div className="flex gap-2">
          <Link
            href="/subscription-expired"
            className="inline-flex h-9 items-center rounded-md bg-[var(--plantivo-primary)] px-4 text-xs font-medium text-white"
          >
            View Subscription Notice
          </Link>
          <Button variant="secondary" size="sm" onClick={() => logoutMutation.mutate({})}>
            Sign Out
          </Button>
        </div>
      </div>
    );
  }

  return <CustomerWorkspaceShell>{children}</CustomerWorkspaceShell>;
}
