import { z } from "zod";

export const PASSWORD_MIN_LENGTH = 15;
export const PASSWORD_MAX_LENGTH = 128;

// Normalized lowercase compromised password & passphrase prefixes/exact set
// Used locally to reject well-known compromised passwords without leaking inputs externally.
const COMPROMISED_PASSWORD_LIST = new Set([
  "123456789012345",
  "1234567890123456",
  "password1234567",
  "password12345678",
  "plantivo1234567",
  "plantivo@123456",
  "admin1234567890",
  "qwertyuiop12345",
  "letmein12345678",
  "welcome12345678",
  "correct horse battery staple",
  "tr0ub4dor&312345",
  "aaaaaaaaaaaaaaaa",
  "000000000000000",
]);

export function normalizeAuthEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizeEmployeeCode(code: string): string {
  return code.trim().toUpperCase();
}

export function normalizeOrgOrCompanyCode(code: string): string {
  return code.trim().toUpperCase();
}

export function isCommonCompromisedPassword(password: string): boolean {
  const lower = password.toLowerCase();
  if (COMPROMISED_PASSWORD_LIST.has(lower)) {
    return true;
  }
  const stripped = lower.replace(/[\s\-_!@#$%^&*().,?]/g, "");
  if (COMPROMISED_PASSWORD_LIST.has(stripped)) {
    return true;
  }
  // Reject passwords consisting of a single repeated character (e.g. "zzzzzzzzzzzzzzz")
  if (new Set([...password]).size <= 2) {
    return true;
  }
  return false;
}

export function evaluatePasswordPolicy(
  password: string,
  hints?: { email?: string; employeeCode?: string; displayName?: string },
): {
  valid: boolean;
  errors: string[];
  reasonCode: "PASSWORD_POLICY_VIOLATION" | "PASSWORD_COMPROMISED" | null;
} {
  const errors: string[] = [];

  if (password.length < PASSWORD_MIN_LENGTH) {
    errors.push(`Password must be at least ${PASSWORD_MIN_LENGTH} characters long.`);
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    errors.push(`Password must not exceed ${PASSWORD_MAX_LENGTH} characters.`);
  }

  // Note: spaces and Unicode are explicitly allowed; check only control characters like NUL
  if (password.includes("\u0000")) {
    errors.push("Password contains an unsupported control character.");
  }

  if (errors.length > 0) {
    return { valid: false, errors, reasonCode: "PASSWORD_POLICY_VIOLATION" };
  }

  if (isCommonCompromisedPassword(password)) {
    return {
      valid: false,
      errors: [
        "This passphrase appears in common compromised password lists. Choose a unique passphrase.",
      ],
      reasonCode: "PASSWORD_COMPROMISED",
    };
  }

  const lower = password.toLowerCase();
  if (hints?.email && lower === hints.email.trim().toLowerCase()) {
    return {
      valid: false,
      errors: ["Password cannot match your email address."],
      reasonCode: "PASSWORD_POLICY_VIOLATION",
    };
  }
  if (
    hints?.employeeCode &&
    hints.employeeCode.trim().length >= 3 &&
    lower === hints.employeeCode.trim().toLowerCase()
  ) {
    return {
      valid: false,
      errors: ["Password cannot match your employee identifier."],
      reasonCode: "PASSWORD_POLICY_VIOLATION",
    };
  }

  return { valid: true, errors: [], reasonCode: null };
}

// IMPORTANT: never trim() passwords so spaces & passphrases preserve exact entropy without silent truncation
export const policyPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`)
  .max(PASSWORD_MAX_LENGTH, `Password must be at most ${PASSWORD_MAX_LENGTH} characters.`)
  .refine((val) => !val.includes("\u0000"), "Invalid character in password.")
  .refine((val) => !isCommonCompromisedPassword(val), {
    message: "This passphrase is too common or compromised. Choose a stronger unique passphrase.",
  });

export const rawLoginPasswordSchema = z
  .string()
  .min(1, "Password is required.")
  .max(PASSWORD_MAX_LENGTH, `Password must not exceed ${PASSWORD_MAX_LENGTH} characters.`);

export const authEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Enter a valid email address.")
  .max(254);

export const authCodeSchema = z
  .string()
  .trim()
  .min(2, "Code must be at least 2 characters.")
  .max(64, "Code must be at most 64 characters.")
  .regex(/^[A-Za-z0-9._-]+$/, "Contains unsupported characters.")
  .transform((v) => v.toUpperCase());

export const totpCodeSchema = z
  .string()
  .transform((val) => val.replace(/[\s-]+/g, ""))
  .refine((val) => /^\d{6}$/.test(val), "Enter the 6-digit code from your authenticator app.");

export const recoveryCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .transform((val) => val.replace(/\s+/g, ""))
  .refine((val) => /^[A-Z0-9-]{8,32}$/.test(val), "Enter a valid recovery code.");

export const opaqueTokenSchema = z
  .string()
  .trim()
  .min(24, "Invalid security token format.")
  .max(256, "Invalid security token format.");

export const platformLoginSchema = z.object({
  email: authEmailSchema,
  password: rawLoginPasswordSchema,
});

export const tenantLoginSchema = z
  .object({
    loginMethod: z.enum(["email", "employeeId"]).default("email"),
    email: authEmailSchema.optional(),
    organizationCode: authCodeSchema.optional(),
    companyCode: authCodeSchema.optional(),
    employeeCode: authCodeSchema.optional(),
    password: rawLoginPasswordSchema,
  })
  .superRefine((data, ctx) => {
    if (data.loginMethod === "email" && !data.email) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["email"],
        message: "Official email address is required.",
      });
    }
    if (data.loginMethod === "employeeId" && !data.employeeCode) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["employeeCode"],
        message: "Employee ID is required.",
      });
    }
  });

export const forgotPasswordSchema = z.object({
  email: authEmailSchema,
});

export const resetPasswordSchema = z
  .object({
    token: opaqueTokenSchema,
    newPassword: policyPasswordSchema,
    confirmPassword: z.string().min(1, "Please confirm your new password."),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

export const requiredPasswordChangeSchema = z
  .object({
    mode: z.literal("required"),
    challengeToken: opaqueTokenSchema,
    newPassword: policyPasswordSchema,
    confirmPassword: z.string().min(1, "Please confirm your new password."),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

export const uuidParamSchema = z.string().uuid("Invalid identifier parameter.");

export const changePasswordSchema = z
  .object({
    currentPassword: rawLoginPasswordSchema,
    newPassword: policyPasswordSchema,
    confirmPassword: z.string().min(1, "Please confirm your new password."),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    path: ["newPassword"],
    message: "New password must be different from your current password.",
  });

export const reauthenticateSchema = z.object({
  password: rawLoginPasswordSchema,
});

export const invitationVerifySchema = z.object({
  token: opaqueTokenSchema,
});

export const invitationAcceptSchema = z
  .object({
    token: opaqueTokenSchema,
    password: rawLoginPasswordSchema.optional(),
    newPassword: policyPasswordSchema.optional(),
    confirmPassword: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.newPassword !== undefined) {
      if (data.newPassword !== data.confirmPassword) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["confirmPassword"],
          message: "Passwords do not match.",
        });
      }
    }
  });

export const mfaSetupSchema = z.object({
  challengeToken: opaqueTokenSchema.optional(),
});

export const mfaConfirmSchema = z.object({
  challengeToken: opaqueTokenSchema.optional(),
  code: totpCodeSchema,
});

export const mfaVerifySchema = z.object({
  challengeToken: opaqueTokenSchema,
  code: totpCodeSchema,
});

export const mfaRecoveryVerifySchema = z.object({
  challengeToken: opaqueTokenSchema,
  recoveryCode: recoveryCodeSchema,
});

export const mfaReplaceSchema = z.object({
  currentPassword: rawLoginPasswordSchema,
  code: totpCodeSchema.optional(),
});

export const mfaDisableSchema = z.object({
  currentPassword: rawLoginPasswordSchema,
});

export const selectOrganizationSchema = z.object({
  challengeToken: opaqueTokenSchema.optional(),
  tenantId: z.string().uuid(),
});

export const switchOrganizationSchema = z.object({
  tenantId: z.string().uuid(),
});

export const selectCompanySchema = z.object({
  challengeToken: opaqueTokenSchema.optional(),
  companyId: z.string().uuid(),
});

export const switchCompanySchema = z.object({
  companyId: z.string().uuid(),
});

export const exchangeHandoffSchema = z.object({
  handoffToken: opaqueTokenSchema,
});

export const loginHistoryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(15),
  outcome: z.enum(["all", "success", "failure", "restricted"]).default("all"),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});
