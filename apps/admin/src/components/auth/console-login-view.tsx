"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Alert, Button, Input, Label, PasswordInput, mapSafeAuthErrorMessage } from "@plantivo/ui";
import { platformLoginSchema } from "@plantivo/validation";
import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";

import { savePlatformChallengeState, useLogin } from "../../hooks/use-platform-auth";

import { ConsoleAuthFrame } from "./console-auth-frame";

type PlatformLoginValues = z.infer<typeof platformLoginSchema>;

export function ConsoleLoginView() {
  const router = useRouter();
  const loginMutation = useLogin();
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const form = useForm<PlatformLoginValues>({
    resolver: zodResolver(platformLoginSchema),
    defaultValues: { email: "", password: "" },
  });

  const onSubmit = async (values: PlatformLoginValues) => {
    setErrorMessage(null);
    try {
      const step = await loginMutation.mutateAsync(values);
      if (step.challengeToken) {
        savePlatformChallengeState(step);
      }
      router.replace(step.redirectTo || "/dashboard");
    } catch (err) {
      setErrorMessage(mapSafeAuthErrorMessage(err));
    }
  };

  return (
    <ConsoleAuthFrame
      title="Sign in to Platform Administration"
      description="Internal control plane access for authorized Plantivo operations and security teams."
      footer={
        <div className="flex items-center justify-between text-xs text-slate-600">
          <Link
            href="/forgot-password"
            className="font-medium text-[#0B1725] hover:underline"
            data-testid="console-forgot-password-link"
          >
            Forgot password?
          </Link>
          <span>MFA required for every operator</span>
        </div>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={form.handleSubmit(onSubmit)} noValidate>
        {errorMessage ? (
          <Alert variant="danger" data-testid="console-login-error">
            {errorMessage}
          </Alert>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="console-email">Official email address</Label>
          <Input
            id="console-email"
            type="email"
            autoComplete="username"
            placeholder="operator@plantivo.io"
            data-testid="console-email-input"
            aria-invalid={Boolean(form.formState.errors.email)}
            {...form.register("email")}
          />
          {form.formState.errors.email ? (
            <p className="text-xs text-[var(--plantivo-danger)]">
              {form.formState.errors.email.message}
            </p>
          ) : null}
        </div>

        <PasswordInput
          id="console-password"
          label="Password"
          autoComplete="current-password"
          placeholder="Enter your platform passphrase"
          data-testid="console-password-input"
          error={form.formState.errors.password?.message}
          {...form.register("password")}
        />

        <Button
          type="submit"
          size="lg"
          disabled={loginMutation.isPending}
          className="w-full bg-[#0B1725] hover:bg-[#122437]"
          data-testid="console-signin-submit-btn"
        >
          <ShieldCheck className="size-4" />
          {loginMutation.isPending ? "Verifying..." : "Continue"}
        </Button>
      </form>
    </ConsoleAuthFrame>
  );
}
