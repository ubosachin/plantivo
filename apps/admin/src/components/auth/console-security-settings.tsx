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
import { KeyRound, RefreshCw, Shield, ShieldCheck } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import * as React from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";

import {
  getPlatformApiClient,
  useMfa,
  usePlatformAuth,
  useSecurityEvents,
} from "../../hooks/use-platform-auth";

type ChangePasswordValues = z.infer<typeof changePasswordSchema>;

export function ConsoleSecuritySettingsView() {
  const { data: me, refetch } = usePlatformAuth();
  const { confirmMutation, replaceMutation, regenerateRecoveryMutation } = useMfa();
  const eventsQuery = useSecurityEvents(1, 15);
  const api = getPlatformApiClient();

  const [passwordBanner, setPasswordBanner] = React.useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);
  const [mfaDialogMode, setMfaDialogMode] = React.useState<
    null | "replace_password" | "replace_verify" | "recovery_only"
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
  const [pendingAction, setPendingAction] = React.useState<null | (() => Promise<void>)>(null);

  const pwForm = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
  });

  if (!me) return null;

  const formatTs = (iso: string | null) => {
    if (!iso) return "Never recorded";
    return new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  };

  const handlePasswordChange = async (values: ChangePasswordValues) => {
    setPasswordBanner(null);
    try {
      await api.platformAuth.changePassword(values);
      pwForm.reset();
      await refetch();
      setPasswordBanner({
        tone: "success",
        text: "Platform passphrase updated and session rotated.",
      });
    } catch (err) {
      setPasswordBanner({ tone: "danger", text: mapSafeAuthErrorMessage(err) });
    }
  };

  const submitReplacePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setMfaError(null);
    const parsedPw = rawLoginPasswordSchema.safeParse(actionPassword);
    if (!parsedPw.success) {
      setMfaError("Enter your current platform password.");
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
      setMfaError(parsed.error.issues[0]?.message ?? "Enter a valid 6-digit code.");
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
        setPendingAction(() => async () => {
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
      await api.platformAuth.reauthenticate({ password });
      setReauthOpen(false);
      const next = pendingAction;
      setPendingAction(null);
      if (next) await next();
    } catch (err) {
      setReauthError(mapSafeAuthErrorMessage(err));
    } finally {
      setReauthPending(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-slate-900">
          Platform Operator Security
        </h1>
        <p className="text-xs text-slate-600">
          Manage your platform passphrase, mandatory authenticator factor, and recovery codes.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Operator Identity</CardTitle>
          <CardDescription>Strictly isolated control plane credentials</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col gap-1">
              <dt className="text-slate-500">Operator Name</dt>
              <dd className="font-medium text-slate-900">{me.displayName}</dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-slate-500">Official Email</dt>
              <dd className="font-medium text-slate-900">{me.normalizedEmail}</dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-slate-500">Platform Role</dt>
              <dd>
                <Badge className="bg-[#0B1725] text-white">{me.platformRole}</Badge>
              </dd>
            </div>
            <div className="flex flex-col gap-1">
              <dt className="text-slate-500">Status</dt>
              <dd>
                <StatusIndicator label={me.status.toUpperCase()} tone="healthy" />
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Password Security</CardTitle>
            <CardDescription>Last updated: {formatTs(me.passwordChangedAt)}</CardDescription>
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
                id="console-change-current-pw"
                label="Current password"
                autoComplete="current-password"
                error={pwForm.formState.errors.currentPassword?.message}
                {...pwForm.register("currentPassword")}
              />
              <PasswordInput
                id="console-change-new-pw"
                label="New passphrase"
                autoComplete="new-password"
                hint="Minimum 15 characters. Spaces and Unicode allowed."
                error={pwForm.formState.errors.newPassword?.message}
                {...pwForm.register("newPassword")}
              />
              <PasswordInput
                id="console-change-confirm-pw"
                label="Confirm new passphrase"
                autoComplete="new-password"
                error={pwForm.formState.errors.confirmPassword?.message}
                {...pwForm.register("confirmPassword")}
              />
              <div>
                <Button
                  type="submit"
                  size="sm"
                  className="bg-[#0B1725] hover:bg-[#122437]"
                  disabled={pwForm.formState.isSubmitting}
                >
                  <KeyRound className="size-3.5" />
                  {pwForm.formState.isSubmitting ? "Updating..." : "Update Password"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Mandatory Platform MFA — NO Disable MFA Option */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle>Mandatory Platform MFA</CardTitle>
                <CardDescription>
                  Multi-factor authentication is mandatory for all Plantivo Console identities.
                </CardDescription>
              </div>
              <Badge variant="success">
                <ShieldCheck className="size-3" />
                Enforced
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {mfaError && !mfaDialogMode ? <Alert variant="danger">{mfaError}</Alert> : null}

            <div className="rounded-md border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Policy Enforcement</span>
                <span className="font-semibold text-slate-900">Mandatory (Cannot Be Disabled)</span>
              </div>
              <div className="mt-2 flex items-center justify-between">
                <span className="text-slate-600">Remaining Recovery Codes</span>
                <span className="font-mono font-semibold text-slate-900">
                  {me.recoveryCodesRemaining} / 10
                </span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setMfaError(null);
                  setActionPassword("");
                  setOtpCode("");
                  setRecoveryCodes(null);
                  setRecoveryAck(false);
                  setMfaDialogMode("replace_password");
                }}
                data-testid="console-replace-mfa-btn"
              >
                <RefreshCw className="size-3.5" />
                Replace Authenticator
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void runRegenerateRecovery()}
                disabled={regenerateRecoveryMutation.isPending}
                data-testid="console-regenerate-recovery-btn"
              >
                <KeyRound className="size-3.5" />
                Regenerate Recovery Codes
              </Button>
            </div>

            <div className="border-t border-slate-200 pt-3 text-xs">
              <Link
                href="/settings/sessions"
                className="font-medium text-[#0B1725] hover:underline"
              >
                Manage Active Console Devices →
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>Platform Security Events</CardTitle>
              <CardDescription>Audited control plane authentication events</CardDescription>
            </div>
            <Link
              href="/settings/login-history"
              className="text-xs font-medium text-[#0B1725] hover:underline"
            >
              Full Login History →
            </Link>
          </div>
        </CardHeader>
        <CardContent>
          {eventsQuery.isLoading ? (
            <p className="text-xs text-slate-500">Loading security activity...</p>
          ) : (eventsQuery.data?.items.length ?? 0) === 0 ? (
            <p className="text-xs text-slate-500">No recent events recorded.</p>
          ) : (
            <ul className="divide-y divide-slate-200 text-xs">
              {eventsQuery.data?.items.map((evt) => (
                <li
                  key={evt.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                >
                  <div className="flex items-center gap-2">
                    <Shield className="size-3.5 text-[#0B1725]" />
                    <span className="font-medium text-slate-900">{evt.eventType}</span>
                    <Badge
                      variant={
                        evt.severity === "high" || evt.severity === "critical"
                          ? "danger"
                          : "neutral"
                      }
                    >
                      {evt.severity}
                    </Badge>
                  </div>
                  <span className="text-slate-500">{formatTs(evt.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={mfaDialogMode !== null}
        onOpenChange={(open) => {
          if (!open && mfaDialogMode === "recovery_only" && !recoveryAck) return;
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
              ? "Confirm Password to Replace Authenticator"
              : mfaDialogMode === "recovery_only"
                ? "Save New Recovery Codes"
                : "Enroll Replacement Authenticator"}
          </DialogTitle>
          <DialogDescription>
            {mfaDialogMode === "replace_password"
              ? "Verify your current password before generating a new TOTP secret."
              : mfaDialogMode === "recovery_only"
                ? "Store your newly generated single-use recovery codes securely."
                : "Scan the QR code in your authenticator app and enter the 6-digit code."}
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
                <Button
                  type="submit"
                  size="sm"
                  className="bg-[#0B1725]"
                  disabled={replaceMutation.isPending}
                >
                  Continue
                </Button>
              </div>
            </form>
          ) : null}

          {mfaDialogMode === "replace_verify" && setupPayload ? (
            <form className="mt-4 flex flex-col gap-4" onSubmit={submitConfirmOtp}>
              <div className="flex flex-col items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
                <Image
                  src={setupPayload.qrCodeDataUri}
                  alt="Replacement QR code"
                  width={160}
                  height={160}
                  unoptimized
                  className="size-40 rounded bg-white p-1.5 shadow-2xs"
                />
                <code className="rounded bg-white px-2.5 py-1 font-mono text-xs font-semibold select-all">
                  {setupPayload.manualKey}
                </code>
              </div>
              <OtpInput value={otpCode} onChange={setOtpCode} />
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
                  size="sm"
                  className="bg-[#0B1725]"
                  disabled={confirmMutation.isPending}
                >
                  Verify &amp; Activate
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
                brandLabel="Plantivo Console"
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
