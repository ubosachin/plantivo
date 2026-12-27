"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import {
  Alert,
  Button,
  Input,
  Label,
  PasswordInput,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  mapSafeAuthErrorMessage,
} from "@plantivo/ui";
import { authCodeSchema, authEmailSchema, rawLoginPasswordSchema } from "@plantivo/validation";
import { Building2, KeyRound, Mail, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import {
  navigateWithTenantAuthStep,
  useLogin,
  usePublicTenantBranding,
} from "../../hooks/use-tenant-auth";

import { CustomerAuthFrame } from "./customer-auth-frame";

const emailLoginFormSchema = z.object({
  email: authEmailSchema,
  password: rawLoginPasswordSchema,
});

type EmailLoginValues = z.infer<typeof emailLoginFormSchema>;

const employeeLoginFormSchema = z.object({
  organizationCode: z.string().trim().optional(),
  companyCode: z.string().trim().optional(),
  employeeCode: authCodeSchema,
  password: rawLoginPasswordSchema,
});

type EmployeeLoginValues = z.infer<typeof employeeLoginFormSchema>;

export function CustomerLoginView() {
  const router = useRouter();
  const { data: brandingData } = usePublicTenantBranding();
  const loginMutation = useLogin();
  const [loginMethod, setLoginMethod] = React.useState<"email" | "employeeId">("email");
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const isTenantHost = Boolean(brandingData?.hostKind === "TENANT" && brandingData.resolved);
  const tenantDisplayName = brandingData?.branding.displayName || "Plantivo";

  const emailForm = useForm<EmailLoginValues>({
    resolver: zodResolver(emailLoginFormSchema),
    defaultValues: { email: "", password: "" },
  });

  const employeeForm = useForm<EmployeeLoginValues>({
    resolver: zodResolver(employeeLoginFormSchema),
    defaultValues: {
      organizationCode: "",
      companyCode: "",
      employeeCode: "",
      password: "",
    },
  });

  const submitEmailLogin = async (values: EmailLoginValues) => {
    setErrorMessage(null);
    try {
      const step = await loginMutation.mutateAsync({
        loginMethod: "email",
        email: values.email,
        password: values.password,
      });
      navigateWithTenantAuthStep(step, router);
    } catch (err: unknown) {
      setErrorMessage(mapSafeAuthErrorMessage(err));
    }
  };

  const submitEmployeeLogin = async (values: EmployeeLoginValues) => {
    setErrorMessage(null);
    if (!isTenantHost && (!values.organizationCode || values.organizationCode.trim().length < 2)) {
      employeeForm.setError("organizationCode", {
        type: "manual",
        message: "Organization code is required on the central login portal.",
      });
      return;
    }

    try {
      const payload: {
        loginMethod: "employeeId";
        organizationCode?: string;
        companyCode?: string;
        employeeCode: string;
        password: string;
      } = {
        loginMethod: "employeeId",
        employeeCode: values.employeeCode,
        password: values.password,
      };
      if (!isTenantHost && values.organizationCode?.trim()) {
        payload.organizationCode = values.organizationCode.trim().toUpperCase();
      }
      if (values.companyCode?.trim()) {
        payload.companyCode = values.companyCode.trim().toUpperCase();
      }

      const step = await loginMutation.mutateAsync(payload);
      navigateWithTenantAuthStep(step, router);
    } catch (err: unknown) {
      setErrorMessage(mapSafeAuthErrorMessage(err));
    }
  };

  return (
    <CustomerAuthFrame
      brandingData={brandingData}
      cardTitle={isTenantHost ? `Welcome to ${tenantDisplayName}` : "Welcome back"}
      cardDescription={
        isTenantHost
          ? `Sign in to your authorized ${tenantDisplayName} workspace.`
          : "Sign in to your Plantivo workspace."
      }
      footer={
        <div className="flex flex-col gap-2 text-xs text-[var(--plantivo-text-secondary)]">
          <div className="flex items-center justify-between">
            <Link
              href="/forgot-password"
              className="font-medium text-[var(--plantivo-primary)] hover:underline"
              data-testid="forgot-password-link"
            >
              Forgot password?
            </Link>
            <Link href="/" className="hover:text-[var(--plantivo-text-primary)] hover:underline">
              System status
            </Link>
          </div>
          <p className="text-[11px] leading-relaxed">
            Access is provisioned by your organization administrator. Use your invitation link if
            activating your account for the first time.
          </p>
        </div>
      }
    >
      {errorMessage ? (
        <Alert variant="danger" className="mb-4" data-testid="login-error-alert">
          {errorMessage}
        </Alert>
      ) : null}

      <Tabs
        value={loginMethod}
        onValueChange={(v) => {
          setErrorMessage(null);
          setLoginMethod(v as "email" | "employeeId");
        }}
      >
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="email" data-testid="tab-email-login">
            <Mail className="mr-1.5 size-3.5" />
            Work Email
          </TabsTrigger>
          <TabsTrigger value="employeeId" data-testid="tab-employee-login">
            <Building2 className="mr-1.5 size-3.5" />
            Employee ID
          </TabsTrigger>
        </TabsList>

        <TabsContent value="email">
          <form
            className="flex flex-col gap-4"
            onSubmit={emailForm.handleSubmit(submitEmailLogin)}
            noValidate
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="login-email">Work email</Label>
              <Input
                id="login-email"
                type="email"
                autoComplete="username"
                placeholder="name@company.com"
                data-testid="input-email"
                aria-invalid={Boolean(emailForm.formState.errors.email)}
                {...emailForm.register("email")}
              />
              {emailForm.formState.errors.email ? (
                <p className="text-xs text-[var(--plantivo-danger)]">
                  {emailForm.formState.errors.email.message}
                </p>
              ) : null}
            </div>

            <PasswordInput
              id="login-email-password"
              label="Password"
              autoComplete="current-password"
              placeholder="Enter your password"
              data-testid="input-password"
              error={emailForm.formState.errors.password?.message}
              {...emailForm.register("password")}
            />

            <Button
              type="submit"
              className="w-full"
              size="lg"
              disabled={loginMutation.isPending}
              data-testid="signin-submit-btn"
            >
              <ShieldCheck className="size-4" />
              {loginMutation.isPending ? "Signing In..." : "Sign In"}
            </Button>
          </form>
        </TabsContent>

        <TabsContent value="employeeId">
          <form
            className="flex flex-col gap-4"
            onSubmit={employeeForm.handleSubmit(submitEmployeeLogin)}
            noValidate
          >
            {!isTenantHost ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="login-org-code">Organization code</Label>
                <Input
                  id="login-org-code"
                  type="text"
                  autoComplete="organization"
                  placeholder="e.g. DEMO-MFG"
                  data-testid="input-org-code"
                  aria-invalid={Boolean(employeeForm.formState.errors.organizationCode)}
                  {...employeeForm.register("organizationCode")}
                />
                {employeeForm.formState.errors.organizationCode ? (
                  <p className="text-xs text-[var(--plantivo-danger)]">
                    {employeeForm.formState.errors.organizationCode.message}
                  </p>
                ) : null}
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="login-company-code">Company code (optional)</Label>
                <Input
                  id="login-company-code"
                  type="text"
                  placeholder="e.g. MFG-01"
                  data-testid="input-company-code"
                  aria-invalid={Boolean(employeeForm.formState.errors.companyCode)}
                  {...employeeForm.register("companyCode")}
                />
                {employeeForm.formState.errors.companyCode ? (
                  <p className="text-xs text-[var(--plantivo-danger)]">
                    {employeeForm.formState.errors.companyCode.message}
                  </p>
                ) : null}
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="login-employee-id">Employee ID</Label>
                <Input
                  id="login-employee-id"
                  type="text"
                  autoComplete="username"
                  placeholder="e.g. EMP-101"
                  data-testid="input-employee-code"
                  aria-invalid={Boolean(employeeForm.formState.errors.employeeCode)}
                  {...employeeForm.register("employeeCode")}
                />
                {employeeForm.formState.errors.employeeCode ? (
                  <p className="text-xs text-[var(--plantivo-danger)]">
                    {employeeForm.formState.errors.employeeCode.message}
                  </p>
                ) : null}
              </div>
            </div>

            <PasswordInput
              id="login-emp-password"
              label="Password"
              autoComplete="current-password"
              placeholder="Enter your password"
              data-testid="input-employee-password"
              error={employeeForm.formState.errors.password?.message}
              {...employeeForm.register("password")}
            />

            <Button
              type="submit"
              className="w-full"
              size="lg"
              disabled={loginMutation.isPending}
              data-testid="employee-signin-submit-btn"
            >
              <KeyRound className="size-4" />
              {loginMutation.isPending ? "Signing In..." : "Sign In"}
            </Button>
          </form>
        </TabsContent>
      </Tabs>
    </CustomerAuthFrame>
  );
}
