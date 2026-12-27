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

import { CustomerAuthFrame } from "../../../components/auth/customer-auth-frame";
import {
  clearTenantChallengeState,
  getTenantApiClient,
  loadTenantChallengeState,
  usePublicTenantBranding,
} from "../../../hooks/use-tenant-auth";

const resetFormSchema = z
  .object({
    newPassword: policyPasswordSchema,
    confirmPassword: z.string().min(1, "Confirm your new passphrase."),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

type ResetFormValues = z.infer<typeof resetFormSchema>;

function CustomerResetPasswordInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: brandingData } = usePublicTenantBranding();
  const queryToken = searchParams.get("token");
  const challenge = React.useMemo(() => loadTenantChallengeState(), []);
  const requiredChallengeToken =
    challenge?.step.step === "PASSWORD_CHANGE_REQUIRED" ? challenge.step.challengeToken : undefined;

  const [completed, setCompleted] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const form = useForm<ResetFormValues>({
    resolver: zodResolver(resetFormSchema),
    defaultValues: { newPassword: "", confirmPassword: "" },
  });

  const onSubmit = async (values: ResetFormValues) => {
    setErrorMessage(null);
    try {
      if (queryToken) {
        await getTenantApiClient().tenantAuth.resetPassword({
          token: queryToken,
          newPassword: values.newPassword,
          confirmPassword: values.confirmPassword,
        });
      } else if (requiredChallengeToken) {
        await getTenantApiClient().tenantAuth.resetPassword({
          mode: "required",
          challengeToken: requiredChallengeToken,
          newPassword: values.newPassword,
          confirmPassword: values.confirmPassword,
        });
        clearTenantChallengeState();
      } else {
        setErrorMessage("A valid reset link or challenge is required.");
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
    <CustomerAuthFrame
      brandingData={brandingData}
      cardTitle="Create a new passphrase"
      cardDescription={
        requiredChallengeToken
          ? "Your account requires a password update before continuing."
          : "Choose a unique passphrase of at least 15 characters."
      }
      footer={
        <div className="text-xs">
          <Link
            href="/login"
            className="font-medium text-[var(--plantivo-primary)] hover:underline"
          >
            Return to Sign In
          </Link>
        </div>
      }
    >
      {completed ? (
        <Alert variant="success" title="Password Updated" data-testid="reset-password-success">
          Your password has been updated and active sessions were refreshed. Redirecting to Sign
          In...
        </Alert>
      ) : !hasValidContext ? (
        <Alert variant="danger" title="Invalid or Missing Reset Link">
          This password reset link is missing or incomplete. Request a new password reset link from
          the login page.
        </Alert>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={form.handleSubmit(onSubmit)} noValidate>
          {errorMessage ? <Alert variant="danger">{errorMessage}</Alert> : null}

          <PasswordInput
            id="reset-new-pw"
            label="New passphrase"
            autoComplete="new-password"
            hint="Minimum 15 characters. Spaces and Unicode allowed."
            data-testid="reset-new-password"
            error={form.formState.errors.newPassword?.message}
            {...form.register("newPassword")}
          />

          <PasswordInput
            id="reset-confirm-pw"
            label="Confirm new passphrase"
            autoComplete="new-password"
            data-testid="reset-confirm-password"
            error={form.formState.errors.confirmPassword?.message}
            {...form.register("confirmPassword")}
          />

          <Button
            type="submit"
            className="w-full"
            disabled={form.formState.isSubmitting}
            data-testid="reset-submit-btn"
          >
            <KeyRound className="size-4" />
            {form.formState.isSubmitting ? "Saving..." : "Update Password"}
          </Button>
        </form>
      )}
    </CustomerAuthFrame>
  );
}

export default function CustomerResetPasswordPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center">
          <LoadingIndicator label="Preparing password reset..." />
        </div>
      }
    >
      <CustomerResetPasswordInner />
    </React.Suspense>
  );
}
