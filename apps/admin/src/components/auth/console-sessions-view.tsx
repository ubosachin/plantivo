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

import { getPlatformApiClient, useActiveSessions, useLogout } from "../../hooks/use-platform-auth";

export function ConsoleSessionsView() {
  const { query, revokeOne, revokeOthers } = useActiveSessions();
  const logoutMutation = useLogout();
  const api = getPlatformApiClient();

  const [errorBanner, setErrorBanner] = React.useState<string | null>(null);
  const [confirmState, setConfirmState] = React.useState<
    null | { kind: "single"; session: SessionDeviceSummary } | { kind: "others" } | { kind: "all" }
  >(null);

  const [reauthOpen, setReauthOpen] = React.useState(false);
  const [reauthPending, setReauthPending] = React.useState(false);
  const [reauthError, setReauthError] = React.useState<string | null>(null);
  const [pendingRetry, setPendingRetry] = React.useState<null | (() => Promise<void>)>(null);

  const formatDate = (iso: string) =>
    new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(
      new Date(iso),
    );

  const executeAction = async () => {
    if (!confirmState) return;
    setErrorBanner(null);

    const runAction = async () => {
      if (confirmState.kind === "single") {
        await revokeOne.mutateAsync(confirmState.session.sessionId);
      } else if (confirmState.kind === "others") {
        await revokeOthers.mutateAsync();
      } else {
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
      await api.platformAuth.reauthenticate({ password });
      setReauthOpen(false);
      const retry = pendingRetry;
      setPendingRetry(null);
      if (retry) await retry();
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
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">
            Active Control Plane Devices
          </h1>
          <p className="text-xs text-slate-600">
            Monitor and revoke active Plantivo Console sessions across devices.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={sessions.length <= 1 || revokeOthers.isPending}
            onClick={() => setConfirmState({ kind: "others" })}
          >
            Sign Out Other Devices
          </Button>
          <Button
            variant="danger"
            size="sm"
            disabled={logoutMutation.isPending}
            onClick={() => setConfirmState({ kind: "all" })}
          >
            <LogOut className="size-3.5" />
            Sign Out All Devices
          </Button>
        </div>
      </div>

      {errorBanner ? <Alert variant="danger">{errorBanner}</Alert> : null}

      <Card>
        <CardHeader>
          <CardTitle>Platform Console Sessions ({sessions.length})</CardTitle>
          <CardDescription>Strict 15-minute idle / 8-hour absolute policy</CardDescription>
        </CardHeader>
        <CardContent>
          {query.isLoading ? (
            <LoadingIndicator label="Loading control plane sessions..." />
          ) : sessions.length === 0 ? (
            <EmptyState
              title="No active sessions"
              description="No active console sessions were found."
            />
          ) : (
            <div className="divide-y divide-slate-200">
              {sessions.map((session) => {
                const isMobile = /android|ios|iphone|ipad/i.test(session.operatingSystem);
                const DeviceIcon = isMobile ? Smartphone : Laptop;
                return (
                  <div
                    key={session.sessionId}
                    className="flex flex-col justify-between gap-4 py-4 sm:flex-row sm:items-center"
                  >
                    <div className="flex items-start gap-3">
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[#0B1725]">
                        <DeviceIcon className="size-4" />
                      </div>
                      <div className="flex flex-col gap-1 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900">
                            {session.browserFamily} on {session.operatingSystem}
                          </span>
                          {session.isCurrent ? (
                            <Badge variant="success">Current Session</Badge>
                          ) : (
                            <Badge variant="neutral">Active</Badge>
                          )}
                          <Badge variant="accent">{session.authenticationLevel}</Badge>
                        </div>
                        <p className="text-slate-600">
                          Device: {session.deviceLabel} · Network: {session.networkReference}
                        </p>
                        <p className="text-[11px] text-slate-500">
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
            ? "Sign Out All Console Devices?"
            : confirmState?.kind === "others"
              ? "Sign Out All Other Console Devices?"
              : "Revoke Selected Console Session?"
        }
        description="Revoked administrative sessions cannot be resumed without fresh password + MFA verification."
        confirmLabel="Confirm Revocation"
        isPending={revokeOne.isPending || revokeOthers.isPending || logoutMutation.isPending}
        onConfirm={() => void executeAction()}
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
