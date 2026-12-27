"use client";

import { Alert, Button, Input, Label, mapSafeAuthErrorMessage } from "@plantivo/ui";
import { recoveryCodeSchema } from "@plantivo/validation";
import { KeyRound } from "lucide-react";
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

export default function CustomerMfaRecoveryPage() {
  const router = useRouter();
  const { data: brandingData } = usePublicTenantBranding();
  const { recoveryVerifyMutation } = useMfa();

  const [recoveryCode, setRecoveryCode] = React.useState("");
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [challengeToken, setChallengeToken] = React.useState<string | null>(null);

  React.useEffect(() => {
    void Promise.resolve().then(() => {
      const stored = loadTenantChallengeState();
      if (!stored?.step.challengeToken) {
        setErrorMessage("Your verification challenge expired or is missing. Sign in again.");
      } else {
        setChallengeToken(stored.step.challengeToken);
      }
    });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!challengeToken) {
      setErrorMessage("Missing MFA challenge. Return to Sign In.");
      return;
    }

    const parsed = recoveryCodeSchema.safeParse(recoveryCode);
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? "Enter a valid single-use recovery code.");
      return;
    }

    try {
      const step = await recoveryVerifyMutation.mutateAsync({
        challengeToken,
        recoveryCode: parsed.data,
      });
      navigateWithTenantAuthStep(step, router);
    } catch (err) {
      setErrorMessage(mapSafeAuthErrorMessage(err));
    }
  };

  return (
    <CustomerAuthFrame
      brandingData={brandingData}
      cardTitle="Verify with recovery code"
      cardDescription="Enter one of your unused single-use recovery codes to verify your identity."
      footer={
        <div className="flex items-center justify-between text-xs">
          <Link
            href="/auth/mfa/verify"
            className="font-medium text-[var(--plantivo-primary)] hover:underline"
          >
            Back to authenticator code
          </Link>
          <button
            type="button"
            onClick={() => {
              clearTenantChallengeState();
              router.replace("/login");
            }}
            className="text-[var(--plantivo-text-secondary)] hover:underline"
          >
            Cancel
          </button>
        </div>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
        {errorMessage ? <Alert variant="danger">{errorMessage}</Alert> : null}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="recovery-code-input">Recovery code</Label>
          <Input
            id="recovery-code-input"
            type="text"
            autoComplete="off"
            placeholder="e.g. A1B2C-D3E4F"
            value={recoveryCode}
            onChange={(e) => setRecoveryCode(e.target.value)}
            disabled={!challengeToken}
            data-testid="recovery-code-input"
            className="font-mono uppercase"
          />
        </div>

        <Button
          type="submit"
          className="w-full"
          disabled={!challengeToken || recoveryVerifyMutation.isPending}
          data-testid="recovery-submit-btn"
        >
          <KeyRound className="size-4" />
          {recoveryVerifyMutation.isPending ? "Verifying..." : "Verify Recovery Code"}
        </Button>
      </form>
    </CustomerAuthFrame>
  );
}
