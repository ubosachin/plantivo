"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Alert, Button, Input, Label, mapSafeAuthErrorMessage } from "@plantivo/ui";
import { forgotPasswordSchema } from "@plantivo/validation";
import { Mail } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";

import { CustomerAuthFrame } from "../../../components/auth/customer-auth-frame";
import { getTenantApiClient, usePublicTenantBranding } from "../../../hooks/use-tenant-auth";

type ForgotValues = z.infer<typeof forgotPasswordSchema>;

export default function CustomerForgotPasswordPage() {
  const { data: brandingData } = usePublicTenantBranding();
  const [submittedMessage, setSubmittedMessage] = React.useState<string | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const form = useForm<ForgotValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
  });

  const onSubmit = async (values: ForgotValues) => {
    setErrorMessage(null);
    try {
      const res = await getTenantApiClient().tenantAuth.forgotPassword(values);
      setSubmittedMessage(res.data.message);
    } catch (err) {
      setErrorMessage(mapSafeAuthErrorMessage(err));
    }
  };

  return (
    <CustomerAuthFrame
      brandingData={brandingData}
      cardTitle="Reset your password"
      cardDescription="Enter your work email address to receive time-limited password reset instructions."
      footer={
        <div className="flex items-center justify-between text-xs">
          <Link
            href="/login"
            className="font-medium text-[var(--plantivo-primary)] hover:underline"
          >
            Back to Sign In
          </Link>
        </div>
      }
    >
      {submittedMessage ? (
        <Alert
          variant="success"
          title="Reset Instructions Queued"
          data-testid="forgot-password-success"
        >
          {submittedMessage}
        </Alert>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={form.handleSubmit(onSubmit)} noValidate>
          {errorMessage ? <Alert variant="danger">{errorMessage}</Alert> : null}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="forgot-email">Work email address</Label>
            <Input
              id="forgot-email"
              type="email"
              autoComplete="email"
              placeholder="name@company.com"
              data-testid="forgot-email-input"
              aria-invalid={Boolean(form.formState.errors.email)}
              {...form.register("email")}
            />
            {form.formState.errors.email ? (
              <p className="text-xs text-[var(--plantivo-danger)]">
                {form.formState.errors.email.message}
              </p>
            ) : null}
          </div>

          <Button
            type="submit"
            className="w-full"
            disabled={form.formState.isSubmitting}
            data-testid="forgot-submit-btn"
          >
            <Mail className="size-4" />
            {form.formState.isSubmitting ? "Submitting..." : "Send Reset Instructions"}
          </Button>
        </form>
      )}
    </CustomerAuthFrame>
  );
}
