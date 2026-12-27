"use client";

import { Alert, Button, Input, Label, mapSafeAuthErrorMessage } from "@plantivo/ui";
import { recoveryCodeSchema } from "@plantivo/validation";
import { KeyRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";

import { ConsoleAuthFrame } from "../../../../../components/auth/console-auth-frame";
import {
  clearPlatformChallengeState,
  loadPlatformChallengeState,
  useMfa,
} from "../../../../../hooks/use-platform-auth";

export default function ConsoleMfaRecoveryPage() {
  const router = useRouter();
  const { recoveryVerifyMutation } = useMfa();

  const [recoveryCode, setRecoveryCode] = React.useState("");
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [challengeToken, setChallengeToken] = React.useState<string | null>(null);

  React.useEffect(() => {
    void Promise.resolve().then(() => {
      const stored = loadPlatformChallengeState();
      if (!stored?.step.challengeToken) {
        setErrorMessage("Your verification challenge expired. Sign in again.");
      } else {
        setChallengeToken(stored.step.challengeToken);
      }
    });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    if (!challengeToken) {
      setErrorMessage("Missing MFA challenge.");
      return;
    }

    const parsed = recoveryCodeSchema.safeParse(recoveryCode);
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues[0]?.message ?? "Enter a valid recovery code.");
      return;
    }

    try {
      const step = await recoveryVerifyMutation.mutateAsync({
        challengeToken,
        recoveryCode: parsed.data,
      });
      router.replace(step.redirectTo || "/dashboard");
    } catch (err) {
      setErrorMessage(mapSafeAuthErrorMessage(err));
    }
  };

  return (
    <ConsoleAuthFrame
      title="Platform MFA Recovery"
      description="Enter an unused single-use recovery code to complete control plane verification."
      footer={
        <div className="flex items-center justify-between text-xs">
          <Link href="/auth/mfa/verify" className="font-medium text-[#0B1725] hover:underline">
            Back to authenticator code
          </Link>
          <button
            type="button"
            onClick={() => {
              clearPlatformChallengeState();
              router.replace("/login");
            }}
            className="text-slate-600 hover:underline"
          >
            Cancel
          </button>
        </div>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={handleSubmit} noValidate>
        {errorMessage ? <Alert variant="danger">{errorMessage}</Alert> : null}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="console-recovery-code">Recovery code</Label>
          <Input
            id="console-recovery-code"
            type="text"
            autoComplete="off"
            placeholder="e.g. A1B2C-D3E4F"
            value={recoveryCode}
            onChange={(e) => setRecoveryCode(e.target.value)}
            disabled={!challengeToken}
            className="font-mono uppercase"
          />
        </div>

        <Button
          type="submit"
          className="w-full bg-[#0B1725] hover:bg-[#122437]"
          disabled={!challengeToken || recoveryVerifyMutation.isPending}
        >
          <KeyRound className="size-4" />
          {recoveryVerifyMutation.isPending ? "Verifying..." : "Verify Recovery Code"}
        </Button>
      </form>
    </ConsoleAuthFrame>
  );
}
