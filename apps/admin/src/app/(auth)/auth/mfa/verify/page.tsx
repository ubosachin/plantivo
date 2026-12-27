"use client";

import { Alert, Button, OtpInput, mapSafeAuthErrorMessage } from "@plantivo/ui";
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

export default function ConsoleMfaVerifyPage() {
  const router = useRouter();
  const { verifyMutation } = useMfa();

  const [code, setCode] = React.useState("");
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [challengeToken, setChallengeToken] = React.useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = React.useState<number>(30);

  React.useEffect(() => {
    void Promise.resolve().then(() => {
      const stored = loadPlatformChallengeState();
      if (!stored?.step.challengeToken) {
        setErrorMessage("Your verification challenge expired. Sign in again.");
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
      setErrorMessage(parsed.error.issues[0]?.message ?? "Enter a valid 6-digit code.");
      return;
    }

    try {
      const step = await verifyMutation.mutateAsync({ challengeToken, code: parsed.data });
      router.replace(step.redirectTo || "/dashboard");
    } catch (err) {
      setErrorMessage(mapSafeAuthErrorMessage(err));
    }
  };

  return (
    <ConsoleAuthFrame
      title="Platform MFA verification"
      description="Enter the 6-digit TOTP code from your enrolled authenticator app."
      footer={
        <div className="flex items-center justify-between text-xs">
          <Link
            href="/auth/mfa/recovery"
            className="font-medium text-[#0B1725] hover:underline"
            data-testid="console-use-recovery-link"
          >
            Use a recovery code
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
        {errorMessage ? (
          <Alert variant="danger" data-testid="console-mfa-verify-error">
            {errorMessage}
          </Alert>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-900">6-digit code</span>
            <span className="font-mono text-[11px] text-slate-500">
              Code window: {secondsLeft}s
            </span>
          </div>
          <OtpInput value={code} onChange={setCode} disabled={!challengeToken} />
        </div>

        <Button
          type="submit"
          className="w-full bg-[#0B1725] hover:bg-[#122437]"
          disabled={!challengeToken || verifyMutation.isPending}
          data-testid="console-mfa-verify-submit-btn"
        >
          <ShieldCheck className="size-4" />
          {verifyMutation.isPending ? "Verifying..." : "Verify & Enter Console"}
        </Button>
      </form>
    </ConsoleAuthFrame>
  );
}
