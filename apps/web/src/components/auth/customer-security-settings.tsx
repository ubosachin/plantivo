"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ApiClientError } from "@plantivo/api-client";
import type { MfaSetupChallengePayload } from "@plantivo/contracts";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  OtpInput,
  PasswordInput,
  ReauthModal,
  RecoveryCodesPanel,
  StatusIndicator,
  mapSafeAuthErrorMessage,
} from "@plantivo/ui";
import { changePasswordSchema, rawLoginPasswordSchema, totpCodeSchema } from "@plantivo/validation";
import { KeyRound, RefreshCw, Shield, ShieldCheck, ShieldOff } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import * as React from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";

import {
  getTenantApiClient,
  useMfa,
  useSecurityEvents,
  useTenantAuth,
} from "../../hooks/use-tenant-auth";

type ChangePasswordValues = z.infer<typeof changePasswordSchema>;

export function CustomerSecuritySettingsView() {
  const { data: me, refetch } = useTenantAuth();
  const {
    setupMutation,
    confirmMutation,
    replaceMutation,
    disableMutation,
    regenerateRecoveryMutation,
  } = useMfa();
  const eventsQuery = useSecurityEvents(1, 15);
  const api = getTenantApiClient();

  const [passwordBanner, setPasswordBanner] = React.useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);
  const [mfaDialogMode, setMfaDialogMode] = React.useState<
    null | "setup" | "replace_password" | "replace_verify" | "disable" | "recovery_only"
  >(null);
  const [setupPayload, setSetupPayload] = React.useState<MfaSetupChallengePayload | null>(null);
  const [otpCode, setOtpCode] = React.useState("");
  const [mfaError, setMfaError] = React.useState<string | null>(null);
  const [actionPassword, setActionPassword] = React.useState("");
  const [recoveryCodes, setRecoveryCodes] = React.useState<string[] | null>(null);
  const [recoveryAck, setRecoveryAck] = React.useState(false);

  const [reauthOpen, setReauthOpen] = React.useState(false);
  const [reauthPending, setReauthPending] = React.useState(false);
  const [reauthError, setReauthError] = React.useState<string | null>(null);
  const [pendingReauthAction, setPendingReauthAction] = React.useState<
    null | (() => Promise<void>)
  >(null);

  const pwForm = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: {
      currentPassword: "",
      newPassword: "",
      confirmPassword: "",
    },
  });

  if (!me) return null;

  const formatTimestamp = (iso: string | null) => {
    if (!iso) return "Never recorded";
    try {
      return new Intl.DateTimeFormat("en-US", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: me.tenant.defaultTimezone || "UTC",
      }).format(new Date(iso));
    } catch {
      return new Date(iso).toLocaleString();
    }
  };

  const handlePasswordChange = async (values: ChangePasswordValues) => {
    setPasswordBanner(null);
    try {
      await api.tenantAuth.changePassword(values);
      pwForm.reset();
      await refetch();
      setPasswordBanner({
        tone: "success",
        text: "Password updated and current session rotated securely.",
      });
    } catch (err) {
      setPasswordBanner({ tone: "danger", text: mapSafeAuthErrorMessage(err) });
    }
  };

  const beginSetupMfa = async () => {
    setMfaError(null);
    setOtpCode("");
    setRecoveryCodes(null);
    setRecoveryAck(false);
    try {
      const payload = await setupMutation.mutateAsync({});
      setSetupPayload(payload);
      setMfaDialogMode("setup");
    } catch (err) {
      setMfaError(mapSafeAuthErrorMessage(err));
    }
  };

  const beginReplacePasswordStep = () => {
    setMfaError(null);
    setActionPassword("");
    setOtpCode("");
    setRecoveryCodes(null);
    setRecoveryAck(false);
    setMfaDialogMode("replace_password");
  };

  const submitReplacePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setMfaError(null);
    const parsedPw = rawLoginPasswordSchema.safeParse(actionPassword);
    if (!parsedPw.success) {
      setMfaError("Enter your current password.");
      return;
    }
    try {
      const payload = await replaceMutation.mutateAsync({ currentPassword: parsedPw.data });
      setSetupPayload(payload);
      setActionPassword("");
      setMfaDialogMode("replace_verify");
    } catch (err) {
      setMfaError(mapSafeAuthErrorMessage(err));
    }
  };

  const submitConfirmOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setMfaError(null);
    const parsed = totpCodeSchema.safeParse(otpCode);
    if (!parsed.success) {
      setMfaError(parsed.error.issues[0]?.message ?? "Enter a valid 6-digit verification code.");
      return;
    }
    try {
      const result = await confirmMutation.mutateAsync({ code: parsed.data });
      setRecoveryCodes(result.recoveryCodes);
      setSetupPayload(null);
      setOtpCode("");
      await refetch();
      setMfaDialogMode("recovery_only");
    } catch (err) {
      setMfaError(mapSafeAuthErrorMessage(err));
    }
  };

  const submitDisableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setMfaError(null);
    try {
      await disableMutation.mutateAsync({ currentPassword: actionPassword });
      setActionPassword("");
      setMfaDialogMode(null);
      await refetch();
    } catch (err) {
      setMfaError(mapSafeAuthErrorMessage(err));
    }
  };

  const runRegenerateRecovery = async () => {
    setMfaError(null);
    try {
      const res = await regenerateRecoveryMutation.mutateAsync();
      setRecoveryCodes(res.recoveryCodes);
      setRecoveryAck(false);
      setMfaDialogMode("recovery_only");
      await refetch();
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "REAUTHENTICATION_REQUIRED") {
        setPendingReauthAction(() => async () => {
          const res = await regenerateRecoveryMutation.mutateAsync();
          setRecoveryCodes(res.recoveryCodes);
          setRecoveryAck(false);
          setMfaDialogMode("recovery_only");
          await refetch();
        });
        setReauthError(null);
        setReauthOpen(true);
        return;
      }
      setMfaError(mapSafeAuthErrorMessage(err));
    }
  };

  const handleReauthSubmit = async (password: string) => {
    setReauthPending(true);
    setReauthError(null);
    try {
      await api.tenantAuth.reauthenticate({ password });
      setReauthOpen(false);
      const next = pendingReauthAction;
      setPendingReauthAction(null);
      if (next) {
        await next();
      }
    } catch (err) {
      setReauthError(mapSafeAuthErrorMessage(err));
    } finally {
      setReauthPending(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-[var(--plantivo-text-primary)]">
          Account Security
        </h1>
        <p className="text-xs text-[var(--plantivo-text-secondary)]">
          Manage your password, two-factor authentication, recovery codes, and workspace activity.
        </p>
      </div>

      {/* Section 1: Account Information */}
      <Card>
        <CardHeader>
          <CardTitle>Account Information</CardTitle>
          <CardDescription>Verified identity and active organizational scope</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2 lg:grid-cols-3">
            <div className="flex flex-col gap-1">
              <dt className="text-[var(--plantivo-text-secondary)]">Full Name</dt>
              <dd className="font-medium text-[var(--plantivo-text-primary)]">{me.displayName}</dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-[var(--plantivo-text-secondary)]">Verified Email</dt>
              <dd className="font-medium text-[var(--plantivo-text-primary)]">
                {me.normalizedEmail}
              </dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-[var(--plantivo-text-secondary)]">Employee Identifier</dt>
              <dd className="font-mono font-medium text-[var(--plantivo-text-primary)]">
                {me.employeeCode ?? "Not assigned"}
              </dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-[var(--plantivo-text-secondary)]">Organization</dt>
              <dd className="font-medium text-[var(--plantivo-text-primary)]">
                {me.tenant.displayName} ({me.tenant.tenantCode})
              </dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-[var(--plantivo-text-secondary)]">Active Company</dt>
              <dd className="font-medium text-[var(--plantivo-text-primary)]">
                {me.activeCompany
                  ? `${me.activeCompany.displayName} (${me.activeCompany.companyCode})`
                  : "Tenant scope"}
              </dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-[var(--plantivo-text-secondary)]">Roles &amp; Status</dt>
              <dd className="flex flex-wrap items-center gap-1.5">
                <StatusIndicator label={me.status.toUpperCase()} tone="healthy" />
                {me.roleCodes.map((rc) => (
                  <Badge key={rc} variant="neutral">
                    {rc}
                  </Badge>
                ))}
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Section 2: Password Security */}
        <Card>
          <CardHeader>
            <CardTitle>Password Security</CardTitle>
            <CardDescription>
              Last changed: {formatTimestamp(me.passwordChangedAt)} · Minimum 15-character
              passphrase required.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {passwordBanner ? (
              <Alert
                variant={passwordBanner.tone === "success" ? "success" : "danger"}
                className="mb-4"
              >
                {passwordBanner.text}
              </Alert>
            ) : null}

            <form
              className="flex flex-col gap-3.5"
              onSubmit={pwForm.handleSubmit(handlePasswordChange)}
              noValidate
            >
              <PasswordInput
                id="change-current-pw"
                label="Current password"
                autoComplete="current-password"
                error={pwForm.formState.errors.currentPassword?.message}
                {...pwForm.register("currentPassword")}
              />
              <PasswordInput
                id="change-new-pw"
                label="New passphrase"
                autoComplete="new-password"
                hint="Use 15+ characters. Spaces and Unicode are supported."
                error={pwForm.formState.errors.newPassword?.message}
                {...pwForm.register("newPassword")}
              />
              <PasswordInput
                id="change-confirm-pw"
                label="Confirm new passphrase"
                autoComplete="new-password"
                error={pwForm.formState.errors.confirmPassword?.message}
                {...pwForm.register("confirmPassword")}
              />
              <div>
                <Button
                  type="submit"
                  size="sm"
                  disabled={pwForm.formState.isSubmitting}
                  data-testid="change-password-btn"
                >
                  <KeyRound className="size-3.5" />
                  {pwForm.formState.isSubmitting ? "Updating..." : "Update Password"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Section 3: Two-Factor Authentication */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle>Two-Factor Authentication (TOTP)</CardTitle>
                <CardDescription>
                  {me.mfaRequiredByPolicy
                    ? "Required by organization security policy."
                    : "Optional extra layer protecting sign-in and sensitive changes."}
                </CardDescription>
              </div>
              <Badge variant={me.mfaEnabled ? "success" : "warning"} data-testid="mfa-status-badge">
                {me.mfaEnabled ? "Enabled" : "Disabled"}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {mfaError && !mfaDialogMode ? <Alert variant="danger">{mfaError}</Alert> : null}

            <div className="rounded-md border border-[var(--plantivo-border)] bg-slate-50 px-3.5 py-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[var(--plantivo-text-secondary)]">Authenticator Status</span>
                <span className="font-medium text-[var(--plantivo-text-primary)]">
                  {me.mfaEnabled ? "Authenticator App Active" : "Not Enrolled"}
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between">
                <span className="text-[var(--plantivo-text-secondary)]">
                  Remaining Recovery Codes
                </span>
                <span className="font-mono font-semibold text-[var(--plantivo-text-primary)]">
                  {me.mfaEnabled ? `${me.recoveryCodesRemaining} / 10` : "—"}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {!me.mfaEnabled ? (
                <Button
                  size="sm"
                  onClick={() => void beginSetupMfa()}
                  disabled={setupMutation.isPending}
                  data-testid="setup-mfa-btn"
                >
                  <ShieldCheck className="size-3.5" />
                  Setup Authenticator
                </Button>
              ) : (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={beginReplacePasswordStep}
                    data-testid="replace-mfa-btn"
                  >
                    <RefreshCw className="size-3.5" />
                    Replace Authenticator
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void runRegenerateRecovery()}
                    disabled={regenerateRecoveryMutation.isPending}
                    data-testid="regenerate-recovery-btn"
                  >
                    <KeyRound className="size-3.5" />
                    Regenerate Recovery Codes
                  </Button>
                  {me.mfaCanDisable ? (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => {
                        setMfaError(null);
                        setActionPassword("");
                        setMfaDialogMode("disable");
                      }}
                      data-testid="disable-mfa-btn"
                    >
                      <ShieldOff className="size-3.5" />
                      Disable MFA
                    </Button>
                  ) : null}
                </>
              )}
            </div>

            <div className="border-t border-[var(--plantivo-border)] pt-3">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--plantivo-text-secondary)]">
                  Current Session Level: <strong>{me.session.authenticationLevel}</strong>
                </span>
                <Link
                  href="/settings/sessions"
                  className="font-medium text-[var(--plantivo-primary)] hover:underline"
                >
                  Manage Devices →
                </Link>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Section 4: Recent Security Activity */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>Recent Security Activity</CardTitle>
              <CardDescription>
                Audited sign-ins, password updates, MFA updates, and company switches.
              </CardDescription>
            </div>
            <Link
              href="/settings/login-history"
              className="text-xs font-medium text-[var(--plantivo-primary)] hover:underline"
            >
              Full Login History →
            </Link>
          </div>
        </CardHeader>
        <CardContent>
          {eventsQuery.isLoading ? (
            <p className="text-xs text-[var(--plantivo-text-secondary)]">Loading activity...</p>
          ) : (eventsQuery.data?.items.length ?? 0) === 0 ? (
            <p className="text-xs text-[var(--plantivo-text-secondary)]">
              No recent security events recorded.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--plantivo-border)] text-xs">
              {eventsQuery.data?.items.map((evt) => (
                <li
                  key={evt.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                >
                  <div className="flex items-center gap-2">
                    <Shield className="size-3.5 text-[var(--plantivo-primary)]" />
                    <span className="font-medium text-[var(--plantivo-text-primary)]">
                      {evt.eventType}
                    </span>
                    <Badge
                      variant={
                        evt.severity === "critical" || evt.severity === "high"
                          ? "danger"
                          : evt.severity === "warning"
                            ? "warning"
                            : "neutral"
                      }
                    >
                      {evt.severity}
                    </Badge>
                  </div>
                  <span className="text-[var(--plantivo-text-secondary)]">
                    {formatTimestamp(evt.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* MFA Dialog */}
      <Dialog
        open={mfaDialogMode !== null}
        onOpenChange={(open) => {
          if (!open && mfaDialogMode === "recovery_only" && !recoveryAck) {
            return;
          }
          if (!open) {
            setMfaDialogMode(null);
            setSetupPayload(null);
            setRecoveryCodes(null);
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogTitle>
            {mfaDialogMode === "replace_password"
              ? "Confirm Password Before Replacing Authenticator"
              : mfaDialogMode === "disable"
                ? "Disable Two-Factor Authentication"
                : mfaDialogMode === "recovery_only"
                  ? "Save New Recovery Codes"
                  : "Configure Authenticator App"}
          </DialogTitle>
          <DialogDescription>
            {mfaDialogMode === "replace_password"
              ? "Replacing an active authenticator requires password verification."
              : mfaDialogMode === "disable"
                ? "Confirm your password to disable two-factor authentication."
                : mfaDialogMode === "recovery_only"
                  ? "Copy or download your replacement single-use recovery codes."
                  : "Scan the QR code in Google Authenticator, Microsoft Authenticator, or another TOTP app, then enter the 6-digit code."}
          </DialogDescription>

          {mfaError ? (
            <Alert variant="danger" className="mt-3">
              {mfaError}
            </Alert>
          ) : null}

          {mfaDialogMode === "replace_password" ? (
            <form className="mt-4 flex flex-col gap-4" onSubmit={submitReplacePassword}>
              <PasswordInput
                label="Current password"
                value={actionPassword}
                onChange={(e) => setActionPassword(e.target.value)}
                required
              />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setMfaDialogMode(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={replaceMutation.isPending}>
                  {replaceMutation.isPending ? "Generating..." : "Continue"}
                </Button>
              </div>
            </form>
          ) : null}

          {(mfaDialogMode === "setup" || mfaDialogMode === "replace_verify") && setupPayload ? (
            <form className="mt-4 flex flex-col gap-4" onSubmit={submitConfirmOtp}>
              <div className="flex flex-col items-center gap-3 rounded-lg border border-[var(--plantivo-border)] bg-slate-50 p-4">
                <Image
                  src={setupPayload.qrCodeDataUri}
                  alt="Authenticator QR code"
                  width={160}
                  height={160}
                  unoptimized
                  className="size-40 rounded bg-white p-1.5 shadow-2xs"
                />
                <div className="w-full text-center">
                  <p className="text-[11px] font-medium text-[var(--plantivo-text-secondary)]">
                    Manual entry key ({setupPayload.issuer})
                  </p>
                  <code className="mt-1 inline-block rounded bg-white px-2.5 py-1 font-mono text-xs font-semibold text-[var(--plantivo-text-primary)] select-all">
                    {setupPayload.manualKey}
                  </code>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-[var(--plantivo-text-primary)]">
                  Enter 6-digit verification code
                </label>
                <OtpInput value={otpCode} onChange={setOtpCode} />
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setMfaDialogMode(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={confirmMutation.isPending}>
                  {confirmMutation.isPending ? "Verifying..." : "Verify & Activate"}
                </Button>
              </div>
            </form>
          ) : null}

          {mfaDialogMode === "recovery_only" && recoveryCodes ? (
            <div className="mt-4 flex flex-col gap-4">
              <RecoveryCodesPanel
                codes={recoveryCodes}
                acknowledged={recoveryAck}
                onAcknowledgeChange={setRecoveryAck}
                brandLabel={me.branding.displayName}
              />
              <div className="flex justify-end">
                <Button
                  size="sm"
                  disabled={!recoveryAck}
                  onClick={() => {
                    setMfaDialogMode(null);
                    setRecoveryCodes(null);
                  }}
                >
                  Done
                </Button>
              </div>
            </div>
          ) : null}

          {mfaDialogMode === "disable" ? (
            <form className="mt-4 flex flex-col gap-4" onSubmit={submitDisableMfa}>
              <PasswordInput
                label="Current password"
                value={actionPassword}
                onChange={(e) => setActionPassword(e.target.value)}
                required
              />
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setMfaDialogMode(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="danger"
                  size="sm"
                  disabled={disableMutation.isPending}
                >
                  {disableMutation.isPending ? "Disabling..." : "Disable MFA"}
                </Button>
              </div>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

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
