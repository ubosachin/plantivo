"use client";

import { Alert, Button, OtpInput, mapSafeAuthErrorMessage } from "@plantivo/ui";
import { totpCodeSchema } from "@plantivo/validation";
import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";

import { CustomerAuthFrame } from "../../../../../components/auth/customer-auth-frame";
import {
  clearTenantChallengeState,
  loadTenantChallengeState,
  navigateWithTenantAuthStep,
  useMfa,
  usePublicTenantBranding,
} from "../../../../../hooks/use-tenant-auth";

export default function CustomerMfaVerifyPage() {
  const router = useRouter();
  const { data: brandingData } = usePublicTenantBranding();
  const { verifyMutation } = useMfa();

  const [code, setCode] = React.useState("");
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [challengeToken, setChallengeToken] = React.useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = React.useState<number>(30);

  React.useEffect(() => {
    void Promise.resolve().then(() => {
      const stored = loadTenantChallengeState();
      if (!stored?.step.challengeToken) {
        setErrorMessage("Your verification challenge expired or is missing. Sign in again.");
      } else {
        setChallengeToken(stored.step.challengeToken);
      }
      setSecondsLeft(30 - (Math.floor(Date.now() / 1000) % 30));
    });

    const timer = setInterval(() => {
      setSecondsLeft(30 - (Math.floor(Date.now() / 1000) % 30));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!challengeToken) {
      setErrorMessage("Missing MFA challenge. Return to Sign In.");
      return;
    }
    const parsed = totpCodeSchema.safeParse(code);
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? "Enter your 6-digit authenticator code.");
      return;
    }

    try {
      const step = await verifyMutation.mutateAsync({
        challengeToken,
        code: parsed.data,
      });
      navigateWithTenantAuthStep(step, router);
    } catch (err) {
      setErrorMessage(mapSafeAuthErrorMessage(err));
    }
  };

  return (
    <CustomerAuthFrame
      brandingData={brandingData}
      cardTitle="Two-factor verification"
      cardDescription="Enter the 6-digit verification code from your authenticator application."
      footer={
        <div className="flex items-center justify-between text-xs">
          <Link
            href="/auth/mfa/recovery"
            className="font-medium text-[var(--plantivo-primary)] hover:underline"
            data-testid="use-recovery-code-link"
          >
            Use a recovery code
          </Link>
          <button
            type="button"
            onClick={() => {
              clearTenantChallengeState();
              router.replace("/login");
            }}
            className="text-[var(--plantivo-text-secondary)] hover:text-[var(--plantivo-text-primary)] hover:underline"
          >
            Cancel &amp; Sign In
          </button>
        </div>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
        {errorMessage ? (
          <Alert variant="danger" data-testid="mfa-verify-error">
            {errorMessage}
          </Alert>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[var(--plantivo-text-primary)]">6-digit code</span>
            <span className="font-mono text-[11px] text-[var(--plantivo-text-secondary)]">
              Code window: {secondsLeft}s
            </span>
          </div>
          <OtpInput value={code} onChange={setCode} disabled={!challengeToken} />
        </div>

        <Button
          type="submit"
          className="w-full"
          disabled={!challengeToken || verifyMutation.isPending}
          data-testid="mfa-verify-submit-btn"
        >
          <ShieldCheck className="size-4" />
          {verifyMutation.isPending ? "Verifying..." : "Verify Code"}
        </Button>
      </form>
    </CustomerAuthFrame>
  );
}
