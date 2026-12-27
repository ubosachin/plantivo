"use client";

import type { PlatformPermissionCode } from "@plantivo/contracts";
import { Card, CardContent, StatusBadge } from "@plantivo/ui";
import { Lock } from "lucide-react";
import * as React from "react";

import { usePlatformAuth } from "../../hooks/use-platform-auth";
import { hasPermission } from "../../hooks/use-platform-console";

export function PermissionGuard({
  permission,
  children,
  fallback,
}: {
  permission: PlatformPermissionCode;
  children: React.ReactNode;
  fallback?: React.ReactNode | undefined;
}) {
  const { data: me } = usePlatformAuth();

  if (hasPermission(me, permission)) {
    return <>{children}</>;
  }

  if (fallback !== undefined) {
    return <>{fallback}</>;
  }

  return (
    <Card className="border-amber-200/70">
      <CardContent className="flex flex-col items-start gap-2 py-6">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--plantivo-text-primary)]">
          <Lock className="size-4 text-[var(--plantivo-warning)]" />
          <span>Access Restricted</span>
          {me ? <StatusBadge status={me.platformRole} /> : null}
        </div>
        <p className="text-xs text-[var(--plantivo-text-secondary)]">
          Your current platform role does not include permission <code>{permission}</code>.
        </p>
      </CardContent>
    </Card>
  );
}
