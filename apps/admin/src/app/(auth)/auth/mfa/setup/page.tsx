"use client";

import type { MfaSetupChallengePayload } from "@plantivo/contracts";
import {
  Alert,
  Button,
  LoadingIndicator,
  MfaQrSetupBox,
  OtpInput,
  RecoveryCodesPanel,
  mapSafeAuthErrorMessage,
} from "@plantivo/ui";
import { totpCodeSchema } from "@plantivo/validation";
import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";

import { ConsoleAuthFrame } from "../../../../../components/auth/console-auth-frame";
import {
  clearPlatformChallengeState,
  loadPlatformChallengeState,
  useMfa,
} from "../../../../../hooks/use-platform-auth";

export default function ConsoleMfaSetupPage() {
  const router = useRouter();
  const { setupMutation, confirmMutation } = useMfa();

  const [challengeToken, setChallengeToken] = React.useState<string | null>(null);
  const [setupPayload, setSetupPayload] = React.useState<MfaSetupChallengePayload | null>(null);
  const [otpCode, setOtpCode] = React.useState("");
  const [recoveryCodes, setRecoveryCodes] = React.useState<string[] | null>(null);
  const [acknowledged, setAcknowledged] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [loadingSetup, setLoadingSetup] = React.useState(true);
  const startedRef = React.useRef(false);

  React.useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    async function initSetup() {
      await Promise.resolve();
      const stored = loadPlatformChallengeState();
      const token = stored?.step.challengeToken;
      if (!token) {
        setLoadingSetup(false);
        setErrorMessage("Your MFA enrollment challenge expired. Sign in again.");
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
      const res = await confirmMutation.mutateAsync({ challengeToken, code: parsed.data });
      setRecoveryCodes(res.recoveryCodes);
      clearPlatformChallengeState();
    } catch (err) {
      setErrorMessage(mapSafeAuthErrorMessage(err));
    }
  };

  return (
    <ConsoleAuthFrame
      title={recoveryCodes ? "Platform MFA Active" : "Mandatory MFA Enrollment"}
      description={
        recoveryCodes
          ? "Store your 10 single-use recovery codes before opening the control plane."
          : "All Plantivo Console accounts require TOTP authenticator verification."
      }
      footer={
        <div className="text-xs">
          <Link href="/login" className="font-medium text-[#0B1725] hover:underline">
            Cancel and return to Sign In
          </Link>
        </div>
      }
    >
      {loadingSetup ? (
        <LoadingIndicator label="Generating encrypted TOTP secret..." />
      ) : recoveryCodes ? (
        <div className="flex flex-col gap-4">
          <RecoveryCodesPanel
            codes={recoveryCodes}
            acknowledged={acknowledged}
            onAcknowledgeChange={setAcknowledged}
            brandLabel="Plantivo Console"
          />
          <Button
            type="button"
            className="w-full bg-[#0B1725] hover:bg-[#122437]"
            disabled={!acknowledged}
            onClick={() => router.replace("/dashboard")}
            data-testid="console-mfa-enrollment-continue-btn"
          >
            Enter Plantivo Console
          </Button>
        </div>
      ) : !setupPayload ? (
        <Alert variant="danger">{errorMessage ?? "Unable to initialize MFA setup."}</Alert>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={handleConfirm} noValidate>
          {errorMessage ? <Alert variant="danger">{errorMessage}</Alert> : null}

          <MfaQrSetupBox
            qrCodeDataUri={setupPayload.qrCodeDataUri}
            manualKey={setupPayload.manualKey}
            issuer={setupPayload.issuer}
            accountLabel={setupPayload.accountLabel}
            alt="Console authenticator QR code"
            qrTestId="console-mfa-qr-image"
            manualKeyTestId="console-mfa-manual-key"
            revealButtonTestId="console-mfa-reveal-secret-btn"
          />

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-slate-900">
              Enter 6-digit verification code
            </label>
            <OtpInput value={otpCode} onChange={setOtpCode} />
          </div>

          <Button
            type="submit"
            className="w-full bg-[#0B1725] hover:bg-[#122437]"
            disabled={confirmMutation.isPending}
            data-testid="console-mfa-confirm-btn"
          >
            <ShieldCheck className="size-4" />
            {confirmMutation.isPending ? "Verifying..." : "Confirm & Enroll MFA"}
          </Button>
        </form>
      )}
    </ConsoleAuthFrame>
  );
}
