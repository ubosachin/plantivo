"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import type { InvitationVerificationResponse } from "@plantivo/contracts";
import {
  Alert,
  Badge,
  Button,
  LoadingIndicator,
  PasswordInput,
  mapSafeAuthErrorMessage,
} from "@plantivo/ui";
import { policyPasswordSchema, rawLoginPasswordSchema } from "@plantivo/validation";
import { UserCheck } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import * as React from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { ConsoleAuthFrame } from "../../../components/auth/console-auth-frame";
import { getPlatformApiClient, savePlatformChallengeState } from "../../../hooks/use-platform-auth";

const newOperatorSchema = z
  .object({
    newPassword: policyPasswordSchema,
    confirmPassword: z.string().min(1, "Confirm your passphrase."),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

const existingOperatorSchema = z.object({
  password: rawLoginPasswordSchema,
});

function ConsoleActivateAccountInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";

  const [verifying, setVerifying] = React.useState(true);
  const [verification, setVerification] = React.useState<InvitationVerificationResponse | null>(
    null,
  );
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [activatedMessage, setActivatedMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    async function verify() {
      await Promise.resolve();
      if (!token) {
        if (!cancelled) {
          setErrorMessage("Activation link is missing its invitation token.");
          setVerifying(false);
        }
        return;
      }
      try {
        const res = await getPlatformApiClient().platformAuth.verifyInvitation({ token });
        if (!cancelled) setVerification(res.data);
      } catch (err) {
        if (!cancelled) setErrorMessage(mapSafeAuthErrorMessage(err));
      } finally {
        if (!cancelled) setVerifying(false);
      }
    }
    void verify();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const newForm = useForm<z.infer<typeof newOperatorSchema>>({
    resolver: zodResolver(newOperatorSchema),
    defaultValues: { newPassword: "", confirmPassword: "" },
  });

  const existingForm = useForm<z.infer<typeof existingOperatorSchema>>({
    resolver: zodResolver(existingOperatorSchema),
    defaultValues: { password: "" },
  });

  const acceptNew = async (values: z.infer<typeof newOperatorSchema>) => {
    setErrorMessage(null);
    try {
      const res = await getPlatformApiClient().platformAuth.acceptInvitation({
        token,
        newPassword: values.newPassword,
        confirmPassword: values.confirmPassword,
      });
      if (res.data.challengeToken) {
        savePlatformChallengeState(res.data);
        router.replace(res.data.redirectTo || "/auth/mfa/setup");
        return;
      }
      setActivatedMessage("Platform account activated. Redirecting to Sign In...");
      setTimeout(() => router.replace("/login"), 1200);
    } catch (err) {
      setErrorMessage(mapSafeAuthErrorMessage(err));
    }
  };

  const acceptExisting = async (values: z.infer<typeof existingOperatorSchema>) => {
    setErrorMessage(null);
    try {
      const res = await getPlatformApiClient().platformAuth.acceptInvitation({
        token,
        password: values.password,
      });
      if (res.data.challengeToken) {
        savePlatformChallengeState(res.data);
        router.replace(res.data.redirectTo || "/auth/mfa/setup");
        return;
      }
      setActivatedMessage("Platform membership activated. Redirecting to Sign In...");
      setTimeout(() => router.replace("/login"), 1200);
    } catch (err) {
      setErrorMessage(mapSafeAuthErrorMessage(err));
    }
  };

  return (
    <ConsoleAuthFrame
      title="Activate Console Operator"
      description="Establish your platform control plane credentials and enroll mandatory MFA."
      footer={
        <div className="text-xs">
          <Link href="/login" className="font-medium text-[#0B1725] hover:underline">
            Return to Sign In
          </Link>
        </div>
      }
    >
      {verifying ? (
        <LoadingIndicator label="Verifying platform invitation..." />
      ) : activatedMessage ? (
        <Alert variant="success" title="Console Operator Active">
          {activatedMessage}
        </Alert>
      ) : !verification ? (
        <Alert variant="danger" title="Invitation Unavailable">
          {errorMessage ?? "This invitation link is invalid or expired."}
        </Alert>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-900">{verification.displayName}</span>
              <Badge className="bg-[#0B1725] text-white">{verification.roleSummary}</Badge>
            </div>
            <p className="mt-1 font-mono text-slate-600">{verification.maskedEmail}</p>
          </div>

          {errorMessage ? <Alert variant="danger">{errorMessage}</Alert> : null}

          {verification.requiresPasswordCreation ? (
            <form
              className="flex flex-col gap-4"
              onSubmit={newForm.handleSubmit(acceptNew)}
              noValidate
            >
              <PasswordInput
                id="console-activate-new-pw"
                label="Create platform passphrase"
                autoComplete="new-password"
                hint="Minimum 15 characters. Mandatory MFA enrollment follows."
                data-testid="console-activate-new-password"
                error={newForm.formState.errors.newPassword?.message}
                {...newForm.register("newPassword")}
              />
              <PasswordInput
                id="console-activate-confirm-pw"
                label="Confirm passphrase"
                autoComplete="new-password"
                data-testid="console-activate-confirm-password"
                error={newForm.formState.errors.confirmPassword?.message}
                {...newForm.register("confirmPassword")}
              />
              <Button
                type="submit"
                className="w-full bg-[#0B1725] hover:bg-[#122437]"
                disabled={newForm.formState.isSubmitting}
                data-testid="console-activate-submit-btn"
              >
                <UserCheck className="size-4" />
                {newForm.formState.isSubmitting ? "Activating..." : "Activate & Configure MFA"}
              </Button>
            </form>
          ) : (
            <form
              className="flex flex-col gap-4"
              onSubmit={existingForm.handleSubmit(acceptExisting)}
              noValidate
            >
              <PasswordInput
                id="console-activate-existing-pw"
                label="Current platform password"
                autoComplete="current-password"
                error={existingForm.formState.errors.password?.message}
                {...existingForm.register("password")}
              />
              <Button
                type="submit"
                className="w-full bg-[#0B1725] hover:bg-[#122437]"
                disabled={existingForm.formState.isSubmitting}
                data-testid="console-activate-submit-btn"
              >
                <UserCheck className="size-4" />
                Activate &amp; Configure MFA
              </Button>
            </form>
          )}
        </div>
      )}
    </ConsoleAuthFrame>
  );
}

export default function ConsoleActivateAccountPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center">
          <LoadingIndicator label="Verifying platform invitation..." />
        </div>
      }
    >
      <ConsoleActivateAccountInner />
    </React.Suspense>
  );
}
