"use client";

import type { AuthStepResponse, MfaSetupChallengePayload } from "@plantivo/contracts";
import {
  Alert,
  Button,
  LoadingIndicator,
  OtpInput,
  RecoveryCodesPanel,
  mapSafeAuthErrorMessage,
} from "@plantivo/ui";
import { totpCodeSchema } from "@plantivo/validation";
import { ShieldCheck } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";

import { CustomerAuthFrame } from "../../../../../components/auth/customer-auth-frame";
import {
  loadTenantChallengeState,
  navigateWithTenantAuthStep,
  saveTenantChallengeState,
  useMfa,
  usePublicTenantBranding,
} from "../../../../../hooks/use-tenant-auth";

export default function CustomerMfaSetupPage() {
  const router = useRouter();
  const { data: brandingData } = usePublicTenantBranding();
  const { setupMutation, confirmMutation } = useMfa();

  const [challengeToken, setChallengeToken] = React.useState<string | null>(null);
  const [setupPayload, setSetupPayload] = React.useState<MfaSetupChallengePayload | null>(null);
  const [otpCode, setOtpCode] = React.useState("");
  const [recoveryCodes, setRecoveryCodes] = React.useState<string[] | null>(null);
  const [acknowledged, setAcknowledged] = React.useState(false);
  const [nextStep, setNextStep] = React.useState<AuthStepResponse | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [loadingSetup, setLoadingSetup] = React.useState(true);

  const startedRef = React.useRef(false);

  React.useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    async function initSetup() {
      await Promise.resolve();
      const stored = loadTenantChallengeState();
      const token = stored?.step.challengeToken;
      if (!token) {
        setLoadingSetup(false);
        setErrorMessage("Your MFA enrollment session expired. Sign in again to restart setup.");
        return;
      }

      setChallengeToken(token);
      if (stored.step.mfaSetup) {
        setSetupPayload(stored.step.mfaSetup);
        setLoadingSetup(false);
        return;
      }

      try {
        const payload = await setupMutation.mutateAsync({ challengeToken: token });
        setSetupPayload(payload);
      } catch (err) {
        setErrorMessage(mapSafeAuthErrorMessage(err));
      } finally {
        setLoadingSetup(false);
      }
    }

    void initSetup();
  }, [setupMutation]);

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!challengeToken) {
      setErrorMessage("Missing MFA setup challenge. Return to Sign In.");
      return;
    }
    const parsed = totpCodeSchema.safeParse(otpCode);
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? "Enter a valid 6-digit code.");
      return;
    }

    try {
      const res = await confirmMutation.mutateAsync({
        challengeToken,
        code: parsed.data,
      });
      setRecoveryCodes(res.recoveryCodes);
      if (res.stepResult) {
        setNextStep(res.stepResult);
        if (res.stepResult.challengeToken) {
          saveTenantChallengeState(res.stepResult);
        }
      }
    } catch (err) {
      setErrorMessage(mapSafeAuthErrorMessage(err));
    }
  };

  const handleContinueAfterSave = () => {
    if (nextStep) {
      navigateWithTenantAuthStep(nextStep, router);
    } else {
      router.replace("/dashboard");
    }
  };

  return (
    <CustomerAuthFrame
      brandingData={brandingData}
      cardTitle={recoveryCodes ? "MFA Enrollment Complete" : "Set up two-factor authentication"}
      cardDescription={
        recoveryCodes
          ? "Store your single-use recovery codes before continuing to your workspace."
          : "Scan the QR code using Google Authenticator, Microsoft Authenticator, or any compatible TOTP app."
      }
      footer={
        <div className="text-xs">
          <Link
            href="/login"
            className="font-medium text-[var(--plantivo-primary)] hover:underline"
          >
            Cancel and return to Sign In
          </Link>
        </div>
      }
    >
      {loadingSetup ? (
        <LoadingIndicator label="Preparing secure TOTP authenticator setup..." />
      ) : recoveryCodes ? (
        <div className="flex flex-col gap-4">
          <RecoveryCodesPanel
            codes={recoveryCodes}
            acknowledged={acknowledged}
            onAcknowledgeChange={setAcknowledged}
            brandLabel={brandingData?.branding.displayName ?? "Plantivo"}
          />
          <Button
            type="button"
            className="w-full"
            disabled={!acknowledged}
            onClick={handleContinueAfterSave}
            data-testid="mfa-enrollment-continue-btn"
          >
            Continue to Workspace
          </Button>
        </div>
      ) : !setupPayload ? (
        <Alert variant="danger">{errorMessage ?? "Unable to initialize MFA setup."}</Alert>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={handleConfirm} noValidate>
          {errorMessage ? <Alert variant="danger">{errorMessage}</Alert> : null}

          <div className="flex flex-col items-center gap-3 rounded-lg border border-[var(--plantivo-border)] bg-slate-50 p-4">
            <Image
              src={setupPayload.qrCodeDataUri}
              alt="Authenticator QR code"
              width={176}
              height={176}
              unoptimized
              className="size-44 rounded bg-white p-1.5 shadow-2xs"
              data-testid="mfa-qr-image"
            />
            <div className="w-full text-center">
              <p className="text-[11px] font-medium text-[var(--plantivo-text-secondary)]">
                Manual setup key ({setupPayload.accountLabel})
              </p>
              <code
                className="mt-1 inline-block break-all rounded bg-white px-2.5 py-1 font-mono text-xs font-semibold text-[var(--plantivo-text-primary)] select-all"
                data-testid="mfa-manual-key"
              >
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

          <Button
            type="submit"
            className="w-full"
            disabled={confirmMutation.isPending}
            data-testid="mfa-confirm-submit-btn"
          >
            <ShieldCheck className="size-4" />
            {confirmMutation.isPending ? "Verifying..." : "Verify & Enable Authenticator"}
          </Button>
        </form>
      )}
    </CustomerAuthFrame>
  );
}
