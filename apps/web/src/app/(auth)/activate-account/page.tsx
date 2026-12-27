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

import { CustomerAuthFrame } from "../../../components/auth/customer-auth-frame";
import {
  getTenantApiClient,
  navigateWithTenantAuthStep,
  usePublicTenantBranding,
} from "../../../hooks/use-tenant-auth";

const newUserSchema = z
  .object({
    newPassword: policyPasswordSchema,
    confirmPassword: z.string().min(1, "Confirm your passphrase."),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

const existingUserSchema = z.object({
  password: rawLoginPasswordSchema,
});

function CustomerActivateAccountInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: brandingData } = usePublicTenantBranding();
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
      if (!token) {
        setErrorMessage("Activation link is missing its invitation token.");
        setVerifying(false);
        return;
      }
      try {
        const res = await getTenantApiClient().tenantAuth.verifyInvitation({ token });
        if (!cancelled) {
          setVerification(res.data);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMessage(mapSafeAuthErrorMessage(err));
        }
      } finally {
        if (!cancelled) {
          setVerifying(false);
        }
      }
    }
    void verify();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const newForm = useForm<z.infer<typeof newUserSchema>>({
    resolver: zodResolver(newUserSchema),
    defaultValues: { newPassword: "", confirmPassword: "" },
  });

  const existingForm = useForm<z.infer<typeof existingUserSchema>>({
    resolver: zodResolver(existingUserSchema),
    defaultValues: { password: "" },
  });

  const acceptNewUser = async (values: z.infer<typeof newUserSchema>) => {
    setErrorMessage(null);
    try {
      const res = await getTenantApiClient().tenantAuth.acceptInvitation({
        token,
        newPassword: values.newPassword,
        confirmPassword: values.confirmPassword,
      });
      if (res.data.challengeToken) {
        navigateWithTenantAuthStep(res.data, router);
        return;
      }
      setActivatedMessage("Your workspace account is now active. Redirecting to Sign In...");
      setTimeout(() => router.replace("/login"), 1200);
    } catch (err) {
      setErrorMessage(mapSafeAuthErrorMessage(err));
    }
  };

  const acceptExistingUser = async (values: z.infer<typeof existingUserSchema>) => {
    setErrorMessage(null);
    try {
      const res = await getTenantApiClient().tenantAuth.acceptInvitation({
        token,
        password: values.password,
      });
      if (res.data.challengeToken || res.data.step === "AUTHENTICATED") {
        navigateWithTenantAuthStep(res.data, router);
        return;
      }
      setActivatedMessage("Membership activated. Redirecting to Sign In...");
      setTimeout(() => router.replace("/login"), 1200);
    } catch (err) {
      setErrorMessage(mapSafeAuthErrorMessage(err));
    }
  };

  return (
    <CustomerAuthFrame
      brandingData={brandingData}
      cardTitle="Activate your workspace account"
      cardDescription="Confirm your invited organizational access and configure your credentials."
      footer={
        <div className="text-xs">
          <Link
            href="/login"
            className="font-medium text-[var(--plantivo-primary)] hover:underline"
          >
            Already active? Sign In
          </Link>
        </div>
      }
    >
      {verifying ? (
        <LoadingIndicator label="Verifying invitation..." />
      ) : activatedMessage ? (
        <Alert variant="success" title="Account Activated" data-testid="activation-success-alert">
          {activatedMessage}
        </Alert>
      ) : !verification ? (
        <Alert variant="danger" title="Invitation Unavailable">
          {errorMessage ?? "This invitation link is invalid, revoked, or expired."}
        </Alert>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="rounded-lg border border-[var(--plantivo-border)] bg-slate-50 p-3.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[var(--plantivo-text-primary)]">
                {verification.displayName}
              </span>
              <Badge variant="accent">{verification.roleSummary}</Badge>
            </div>
            <p className="mt-1 text-[var(--plantivo-text-secondary)]">
              Account: <span className="font-mono">{verification.maskedEmail}</span>
            </p>
            {verification.organizationName ? (
              <p className="mt-0.5 text-[var(--plantivo-text-secondary)]">
                Organization: {verification.organizationName}
                {verification.companyName ? ` · ${verification.companyName}` : ""}
              </p>
            ) : null}
          </div>

          {errorMessage ? <Alert variant="danger">{errorMessage}</Alert> : null}

          {verification.requiresPasswordCreation ? (
            <form
              className="flex flex-col gap-4"
              onSubmit={newForm.handleSubmit(acceptNewUser)}
              noValidate
            >
              <PasswordInput
                id="activate-new-pw"
                label="Create passphrase"
                autoComplete="new-password"
                hint="Minimum 15 characters. Passphrases with spaces and Unicode allowed."
                data-testid="activate-new-password"
                error={newForm.formState.errors.newPassword?.message}
                {...newForm.register("newPassword")}
              />
              <PasswordInput
                id="activate-confirm-pw"
                label="Confirm passphrase"
                autoComplete="new-password"
                data-testid="activate-confirm-password"
                error={newForm.formState.errors.confirmPassword?.message}
                {...newForm.register("confirmPassword")}
              />
              <Button
                type="submit"
                className="w-full"
                disabled={newForm.formState.isSubmitting}
                data-testid="activate-submit-btn"
              >
                <UserCheck className="size-4" />
                {newForm.formState.isSubmitting ? "Activating..." : "Activate Account"}
              </Button>
            </form>
          ) : (
            <form
              className="flex flex-col gap-4"
              onSubmit={existingForm.handleSubmit(acceptExistingUser)}
              noValidate
            >
              <Alert variant="info">
                Your Plantivo identity already has active credentials. Verify your current password
                to bind this organization membership.
              </Alert>
              <PasswordInput
                id="activate-existing-pw"
                label="Current password"
                autoComplete="current-password"
                data-testid="activate-existing-password"
                error={existingForm.formState.errors.password?.message}
                {...existingForm.register("password")}
              />
              <Button
                type="submit"
                className="w-full"
                disabled={existingForm.formState.isSubmitting}
                data-testid="activate-submit-btn"
              >
                <UserCheck className="size-4" />
                {existingForm.formState.isSubmitting ? "Confirming..." : "Confirm & Activate"}
              </Button>
            </form>
          )}
        </div>
      )}
    </CustomerAuthFrame>
  );
}

export default function CustomerActivateAccountPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center">
          <LoadingIndicator label="Loading activation details..." />
        </div>
      }
    >
      <CustomerActivateAccountInner />
    </React.Suspense>
  );
}
