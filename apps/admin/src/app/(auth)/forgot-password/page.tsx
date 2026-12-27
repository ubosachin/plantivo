"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Alert, Button, Input, Label, mapSafeAuthErrorMessage } from "@plantivo/ui";
import { forgotPasswordSchema } from "@plantivo/validation";
import { Mail } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";

import { ConsoleAuthFrame } from "../../../components/auth/console-auth-frame";
import { getPlatformApiClient } from "../../../hooks/use-platform-auth";

type ForgotValues = z.infer<typeof forgotPasswordSchema>;

export default function ConsoleForgotPasswordPage() {
  const [submittedMessage, setSubmittedMessage] = React.useState<string | null>(null);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const form = useForm<ForgotValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
  });

  const onSubmit = async (values: ForgotValues) => {
    setErrorMessage(null);
    try {
      const res = await getPlatformApiClient().platformAuth.forgotPassword(values);
      setSubmittedMessage(res.data.message);
    } catch (err) {
      setErrorMessage(mapSafeAuthErrorMessage(err));
    }
  };

  return (
    <ConsoleAuthFrame
      title="Operator password reset"
      description="Enter your official Plantivo Console email address to receive platform password recovery instructions."
      footer={
        <div className="text-xs">
          <Link href="/login" className="font-medium text-[#0B1725] hover:underline">
            Back to Sign In
          </Link>
        </div>
      }
    >
      {submittedMessage ? (
        <Alert variant="success" title="Reset Instructions Queued">
          {submittedMessage}
        </Alert>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={form.handleSubmit(onSubmit)} noValidate>
          {errorMessage ? <Alert variant="danger">{errorMessage}</Alert> : null}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="console-forgot-email">Official email address</Label>
            <Input
              id="console-forgot-email"
              type="email"
              autoComplete="email"
              placeholder="operator@plantivo.io"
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
            className="w-full bg-[#0B1725] hover:bg-[#122437]"
            disabled={form.formState.isSubmitting}
          >
            <Mail className="size-4" />
            {form.formState.isSubmitting ? "Submitting..." : "Send Reset Instructions"}
          </Button>
        </form>
      )}
    </ConsoleAuthFrame>
  );
}
