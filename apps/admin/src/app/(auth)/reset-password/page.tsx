"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Button,
  LoadingIndicator,
  PasswordInput,
  mapSafeAuthErrorMessage,
} from "@plantivo/ui";
import { policyPasswordSchema } from "@plantivo/validation";
import { KeyRound } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import * as React from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { ConsoleAuthFrame } from "../../../components/auth/console-auth-frame";
import {
  clearPlatformChallengeState,
  getPlatformApiClient,
  loadPlatformChallengeState,
} from "../../../hooks/use-platform-auth";

const resetFormSchema = z
  .object({
    newPassword: policyPasswordSchema,
    confirmPassword: z.string().min(1, "Confirm your new passphrase."),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

type ResetValues = z.infer<typeof resetFormSchema>;

function ConsoleResetPasswordInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryToken = searchParams.get("token");
  const [requiredChallengeToken, setRequiredChallengeToken] = React.useState<string | undefined>(
    undefined,
  );
  const [completed, setCompleted] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    void Promise.resolve().then(() => {
      const challenge = loadPlatformChallengeState();
      if (challenge?.step.step === "PASSWORD_CHANGE_REQUIRED" && challenge.step.challengeToken) {
        setRequiredChallengeToken(challenge.step.challengeToken);
      }
    });
  }, []);

  const form = useForm<ResetValues>({
    resolver: zodResolver(resetFormSchema),
    defaultValues: { newPassword: "", confirmPassword: "" },
  });

  const onSubmit = async (values: ResetValues) => {
    setErrorMessage(null);
    try {
      if (queryToken) {
        await getPlatformApiClient().platformAuth.resetPassword({
          token: queryToken,
          newPassword: values.newPassword,
          confirmPassword: values.confirmPassword,
        });
      } else if (requiredChallengeToken) {
        await getPlatformApiClient().platformAuth.resetPassword({
          mode: "required",
          challengeToken: requiredChallengeToken,
          newPassword: values.newPassword,
          confirmPassword: values.confirmPassword,
        });
        clearPlatformChallengeState();
      } else {
        setErrorMessage("A valid platform reset token or challenge is required.");
        return;
      }

      setCompleted(true);
      setTimeout(() => router.replace("/login"), 1200);
    } catch (err) {
      setErrorMessage(mapSafeAuthErrorMessage(err));
    }
  };

  const hasValidContext = Boolean(queryToken || requiredChallengeToken);

  return (
    <ConsoleAuthFrame
      title="Set platform passphrase"
      description="Platform recovery tokens preserve mandatory MFA enrollment and revoke all prior sessions."
      footer={
        <div className="text-xs">
          <Link href="/login" className="font-medium text-[#0B1725] hover:underline">
            Return to Sign In
          </Link>
        </div>
      }
    >
      {completed ? (
        <Alert variant="success" title="Platform Password Updated">
          Your platform passphrase was updated and all prior sessions revoked. Redirecting...
        </Alert>
      ) : !hasValidContext ? (
        <Alert variant="danger" title="Missing Reset Token">
          Open a valid platform password reset link from your mailbox to set a new passphrase.
        </Alert>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={form.handleSubmit(onSubmit)} noValidate>
          {errorMessage ? <Alert variant="danger">{errorMessage}</Alert> : null}

          <PasswordInput
            id="console-reset-pw"
            label="New platform passphrase"
            autoComplete="new-password"
            hint="Minimum 15 characters. Spaces and Unicode allowed."
            error={form.formState.errors.newPassword?.message}
            {...form.register("newPassword")}
          />

          <PasswordInput
            id="console-reset-confirm"
            label="Confirm new passphrase"
            autoComplete="new-password"
            error={form.formState.errors.confirmPassword?.message}
            {...form.register("confirmPassword")}
          />

          <Button
            type="submit"
            className="w-full bg-[#0B1725] hover:bg-[#122437]"
            disabled={form.formState.isSubmitting}
          >
            <KeyRound className="size-4" />
            {form.formState.isSubmitting ? "Updating..." : "Update Passphrase"}
          </Button>
        </form>
      )}
    </ConsoleAuthFrame>
  );
}

export default function ConsoleResetPasswordPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center">
          <LoadingIndicator label="Preparing platform reset..." />
        </div>
      }
    >
      <ConsoleResetPasswordInner />
    </React.Suspense>
  );
}
