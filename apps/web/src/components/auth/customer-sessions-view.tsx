"use client";

import { ApiClientError } from "@plantivo/api-client";
import type { SessionDeviceSummary } from "@plantivo/contracts";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmActionModal,
  EmptyState,
  LoadingIndicator,
  ReauthModal,
  mapSafeAuthErrorMessage,
} from "@plantivo/ui";
import { Laptop, LogOut, Smartphone, Trash2 } from "lucide-react";
import * as React from "react";

import {
  getTenantApiClient,
  useActiveSessions,
  useLogout,
  useTenantAuth,
} from "../../hooks/use-tenant-auth";

export function CustomerSessionsView() {
  const { data: me } = useTenantAuth();
  const { query, revokeOne, revokeOthers } = useActiveSessions();
  const logoutMutation = useLogout();
  const api = getTenantApiClient();

  const [errorBanner, setErrorBanner] = React.useState<string | null>(null);
  const [confirmState, setConfirmState] = React.useState<
    null | { kind: "single"; session: SessionDeviceSummary } | { kind: "others" } | { kind: "all" }
  >(null);

  const [reauthOpen, setReauthOpen] = React.useState(false);
  const [reauthPending, setReauthPending] = React.useState(false);
  const [reauthError, setReauthError] = React.useState<string | null>(null);
  const [pendingRetry, setPendingRetry] = React.useState<null | (() => Promise<void>)>(null);

  const formatDate = (iso: string) => {
    try {
      return new Intl.DateTimeFormat("en-US", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: me?.tenant.defaultTimezone || "UTC",
      }).format(new Date(iso));
    } catch {
      return new Date(iso).toLocaleString();
    }
  };

  const executeConfirmedAction = async () => {
    if (!confirmState) return;
    setErrorBanner(null);

    const runAction = async () => {
      if (confirmState.kind === "single") {
        await revokeOne.mutateAsync(confirmState.session.sessionId);
      } else if (confirmState.kind === "others") {
        await revokeOthers.mutateAsync();
      } else if (confirmState.kind === "all") {
        await logoutMutation.mutateAsync({ allDevices: true });
      }
      setConfirmState(null);
    };

    try {
      await runAction();
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "REAUTHENTICATION_REQUIRED") {
        setPendingRetry(() => runAction);
        setConfirmState(null);
        setReauthError(null);
        setReauthOpen(true);
        return;
      }
      setErrorBanner(mapSafeAuthErrorMessage(err));
      setConfirmState(null);
    }
  };

  const handleReauthSubmit = async (password: string) => {
    setReauthPending(true);
    setReauthError(null);
    try {
      await api.tenantAuth.reauthenticate({ password });
      setReauthOpen(false);
      const retry = pendingRetry;
      setPendingRetry(null);
      if (retry) {
        await retry();
      }
    } catch (err) {
      setReauthError(mapSafeAuthErrorMessage(err));
    } finally {
      setReauthPending(false);
    }
  };

  const sessions = query.data ?? [];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-[var(--plantivo-text-primary)]">
            Active Devices &amp; Sessions
          </h1>
          <p className="text-xs text-[var(--plantivo-text-secondary)]">
            Review signed-in browsers and terminate unrecognized or idle sessions immediately.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={sessions.length <= 1 || revokeOthers.isPending}
            onClick={() => setConfirmState({ kind: "others" })}
            data-testid="logout-other-devices-btn"
          >
            Sign Out Other Devices
          </Button>
          <Button
            variant="danger"
            size="sm"
            disabled={logoutMutation.isPending}
            onClick={() => setConfirmState({ kind: "all" })}
            data-testid="logout-all-devices-btn"
          >
            <LogOut className="size-3.5" />
            Sign Out All Devices
          </Button>
        </div>
      </div>

      {errorBanner ? <Alert variant="danger">{errorBanner}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>Signed-In Sessions ({sessions.length})</CardTitle>
          <CardDescription>
            PostgreSQL server-side sessions bound strictly to your current organization workspace.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {query.isLoading ? (
            <LoadingIndicator label="Loading active sessions..." />
          ) : sessions.length === 0 ? (
            <EmptyState
              title="No active sessions found"
              description="Only active workspace sessions are listed here."
            />
          ) : (
            <div className="divide-y divide-[var(--plantivo-border)]">
              {sessions.map((session) => {
                const isMobile = /android|ios|iphone|ipad/i.test(session.operatingSystem);
                const DeviceIcon = isMobile ? Smartphone : Laptop;
                return (
                  <div
                    key={session.sessionId}
                    data-testid={`session-row-${session.sessionId}`}
                    className="flex flex-col justify-between gap-4 py-4 sm:flex-row sm:items-center"
                  >
                    <div className="flex items-start gap-3">
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-[var(--plantivo-border)] bg-slate-50 text-[var(--plantivo-primary)]">
                        <DeviceIcon className="size-4" />
                      </div>
                      <div className="flex flex-col gap-1 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[var(--plantivo-text-primary)]">
                            {session.browserFamily} on {session.operatingSystem}
                          </span>
                          {session.isCurrent ? (
                            <Badge variant="success" data-testid="current-session-badge">
                              Current Session
                            </Badge>
                          ) : (
                            <Badge variant="neutral">Active</Badge>
                          )}
                          <Badge variant="accent">{session.authenticationLevel}</Badge>
                        </div>
                        <p className="text-[var(--plantivo-text-secondary)]">
                          Device: {session.deviceLabel} · Network: {session.networkReference}
                          {session.activeCompanyName
                            ? ` · Company: ${session.activeCompanyName}`
                            : ""}
                        </p>
                        <p className="text-[11px] text-[var(--plantivo-text-secondary)]">
                          Signed in {formatDate(session.authenticatedAt)} · Last activity{" "}
                          {formatDate(session.lastActivityAt)}
                        </p>
                      </div>
                    </div>

                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={revokeOne.isPending}
                      onClick={() => setConfirmState({ kind: "single", session })}
                      data-testid={`revoke-session-${session.sessionId}`}
                    >
                      <Trash2 className="size-3.5" />
                      {session.isCurrent ? "Sign Out" : "Revoke"}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <ConfirmActionModal
        open={confirmState !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmState(null);
        }}
        title={
          confirmState?.kind === "all"
            ? "Sign Out From All Devices?"
            : confirmState?.kind === "others"
              ? "Sign Out All Other Devices?"
              : "Revoke Selected Session?"
        }
        description={
          confirmState?.kind === "all"
            ? "Every active session, including this browser, will be revoked immediately."
            : confirmState?.kind === "others"
              ? "All other browser and device sessions will be terminated while keeping this session signed in."
              : "The selected device will be logged out immediately and must re-authenticate."
        }
        confirmLabel="Confirm Sign Out"
        isPending={revokeOne.isPending || revokeOthers.isPending || logoutMutation.isPending}
        onConfirm={() => void executeConfirmedAction()}
      />

      <ReauthModal
        open={reauthOpen}
        onOpenChange={setReauthOpen}
        onSubmitPassword={(pw) => void handleReauthSubmit(pw)}
        isPending={reauthPending}
        errorMessage={reauthError}
      />
    </div>
  );
}
