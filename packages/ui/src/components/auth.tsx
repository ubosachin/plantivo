"use client";

import type { PlantivoErrorCode } from "@plantivo/contracts";
import { Check, Copy, Download, Eye, EyeOff, KeyRound, ShieldAlert } from "lucide-react";
import * as React from "react";

import { cn } from "../lib/cn.js";

import { Alert } from "./alert.js";
import { Button } from "./button.js";
import { Input } from "./input.js";
import { Label } from "./label.js";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./overlays.js";

const FRIENDLY_ERROR_MESSAGES: Partial<Record<PlantivoErrorCode | "NETWORK_ERROR", string>> = {
  INVALID_CREDENTIALS:
    "The credentials provided could not be verified. Check your details and try again.",
  AUTH_TEMPORARILY_RESTRICTED:
    "Sign-in attempts are temporarily restricted for security. Wait 15 minutes before trying again.",
  ACCOUNT_SUSPENDED:
    "Your account is currently suspended. Contact your administrator for assistance.",
  ACCOUNT_INACTIVE: "Your account is currently inactive.",
  MEMBERSHIP_INACTIVE:
    "Your membership for this workspace is awaiting activation or has been suspended.",
  MFA_INVALID_CODE: "The verification code is incorrect or expired. Try a fresh code.",
  MFA_CODE_ALREADY_USED:
    "That 6-digit code was already used. Wait for the next code in your authenticator app.",
  MFA_POLICY_MANDATORY:
    "Two-factor authentication is mandatory under security policy and cannot be disabled.",
  MFA_ENROLLMENT_REQUIRED: "Multi-factor authentication setup is required before continuing.",
  CHALLENGE_EXPIRED: "This verification step has expired. Return to sign-in to continue.",
  CHALLENGE_INVALID: "This verification step is no longer valid. Start the sign-in flow again.",
  TOKEN_INVALID: "This security link is invalid or could not be recognized.",
  TOKEN_EXPIRED: "This security link has expired. Request a new link to continue.",
  TOKEN_ALREADY_USED: "This security link has already been used.",
  INVITATION_REVOKED: "This invitation has been revoked by an administrator.",
  INVITATION_EXPIRED: "This invitation link has expired. Ask an administrator to re-invite you.",
  CSRF_TOKEN_INVALID:
    "Your browser security check expired. Refreshing security token—please retry.",
  ORIGIN_NOT_ALLOWED: "Request origin is not permitted for this authentication workspace.",
  REAUTHENTICATION_REQUIRED: "Confirm your current password before making this security change.",
  SESSION_EXPIRED: "Your session expired due to inactivity. Sign in again.",
  SESSION_REVOKED: "This session was signed out or revoked on another device.",
  UNAUTHENTICATED: "Please sign in to access this page.",
  UNAUTHORIZED: "You do not have permission to perform this action.",
  SUBSCRIPTION_EXPIRED:
    "Your organization's subscription requires attention before accessing ERP modules.",
  SUBSCRIPTION_REQUIRED: "Your organization's subscription is suspended or inactive.",
  TENANT_SUSPENDED: "This organization workspace is currently suspended.",
  TENANT_ARCHIVED: "This organization workspace is archived.",
  INVALID_DOMAIN: "This workspace domain could not be verified.",
  DOMAIN_UNVERIFIED: "This custom domain is awaiting DNS verification.",
  NETWORK_ERROR:
    "Unable to connect to Plantivo authentication services. Check connectivity and retry.",
  PASSWORD_POLICY_VIOLATION:
    "Use at least 15 characters (passphrases with spaces and Unicode allowed).",
  PASSWORD_COMPROMISED: "Choose a unique passphrase that is not on compromised password lists.",
};

export function mapSafeAuthErrorMessage(err: unknown): string {
  if (err && typeof err === "object" && "code" in err) {
    const code = String((err as { code?: unknown }).code) as PlantivoErrorCode | "NETWORK_ERROR";
    if (FRIENDLY_ERROR_MESSAGES[code]) {
      return FRIENDLY_ERROR_MESSAGES[code]!;
    }
  }
  return "We could not complete your request right now. Please try again.";
}

export interface PasswordInputProps extends Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "type"
> {
  label?: string;
  error?: string | undefined;
  hint?: string | undefined;
}

export const PasswordInput = React.forwardRef<HTMLInputElement, PasswordInputProps>(
  ({ className, label, error, hint, id, ...props }, ref) => {
    const [visible, setVisible] = React.useState(false);
    const autoId = React.useId();
    const inputId = id ?? autoId;

    return (
      <div className="flex flex-col gap-1.5">
        {label ? <Label htmlFor={inputId}>{label}</Label> : null}
        <div className="relative flex items-center">
          <Input
            ref={ref}
            id={inputId}
            type={visible ? "text" : "password"}
            aria-invalid={Boolean(error)}
            className={cn(
              "h-10 pr-10",
              error ? "border-[var(--plantivo-danger)] focus-visible:ring-red-600" : "",
              className,
            )}
            {...props}
          />
          <button
            type="button"
            aria-label={visible ? "Hide password" : "Show password"}
            onClick={() => setVisible((prev) => !prev)}
            className="absolute right-1.5 flex size-8 items-center justify-center rounded-md text-[var(--plantivo-text-secondary)] hover:bg-slate-100 hover:text-[var(--plantivo-text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--plantivo-accent)]"
          >
            {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
        {hint && !error ? (
          <p className="text-[11px] text-[var(--plantivo-text-secondary)]">{hint}</p>
        ) : null}
        {error ? <p className="text-xs text-[var(--plantivo-danger)]">{error}</p> : null}
      </div>
    );
  },
);
PasswordInput.displayName = "PasswordInput";

export function OtpInput({
  value,
  onChange,
  disabled,
  error,
}: {
  value: string;
  onChange: (nextValue: string) => void;
  disabled?: boolean;
  error?: string | undefined;
}) {
  const inputRefs = React.useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? "");

  const updateAt = (index: number, char: string) => {
    const clean = char.replace(/\D/g, "");
    if (clean.length > 1) {
      const next = clean.slice(0, 6);
      onChange(next);
      const focusIdx = Math.min(5, next.length - 1);
      inputRefs.current[focusIdx]?.focus();
      return;
    }
    const chars = Array.from({ length: 6 }, (_, i) => value[i] ?? "");
    chars[index] = clean;
    onChange(chars.join(""));
    if (clean && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div
        className="grid grid-cols-6 gap-2"
        onPaste={(e) => {
          const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
          if (pasted.length > 0) {
            e.preventDefault();
            onChange(pasted);
            inputRefs.current[Math.min(5, pasted.length - 1)]?.focus();
          }
        }}
      >
        {digits.map((digit, index) => (
          <input
            key={index}
            ref={(el) => {
              inputRefs.current[index] = el;
            }}
            type="text"
            inputMode="numeric"
            autoComplete={index === 0 ? "one-time-code" : "off"}
            maxLength={6}
            aria-label={`Verification digit ${index + 1}`}
            disabled={disabled}
            value={digit}
            onChange={(e) => updateAt(index, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Backspace" && !digit && index > 0) {
                inputRefs.current[index - 1]?.focus();
              } else if (e.key === "ArrowLeft" && index > 0) {
                inputRefs.current[index - 1]?.focus();
              } else if (e.key === "ArrowRight" && index < 5) {
                inputRefs.current[index + 1]?.focus();
              }
            }}
            className={cn(
              "h-12 w-full rounded-md border bg-[var(--plantivo-surface)] text-center font-mono text-lg font-semibold text-[var(--plantivo-text-primary)] shadow-2xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--plantivo-accent)] disabled:opacity-50",
              error ? "border-[var(--plantivo-danger)]" : "border-[var(--plantivo-border)]",
            )}
          />
        ))}
      </div>
      {error ? <p className="text-xs text-[var(--plantivo-danger)]">{error}</p> : null}
    </div>
  );
}

export function RecoveryCodesPanel({
  codes,
  acknowledged,
  onAcknowledgeChange,
  brandLabel = "Plantivo",
}: {
  codes: string[];
  acknowledged: boolean;
  onAcknowledgeChange: (checked: boolean) => void;
  brandLabel?: string;
}) {
  const [copied, setCopied] = React.useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(codes.join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const content = [
      `${brandLabel} — Single-Use MFA Recovery Codes`,
      `Generated: ${new Date().toISOString()}`,
      "Store these offline in a password manager or printed vault. Each code works once.",
      "",
      ...codes.map((c, idx) => `${String(idx + 1).padStart(2, "0")}. ${c}`),
    ].join("\n");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${brandLabel.toLowerCase().replace(/\s+/g, "-")}-recovery-codes.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col gap-4 rounded-lg border border-amber-200 bg-amber-50/70 p-4">
      <div className="flex items-start gap-2.5">
        <KeyRound className="mt-0.5 size-4 shrink-0 text-amber-800" />
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold text-amber-950">
            Save Your Single-Use Recovery Codes
          </h3>
          <p className="text-xs leading-relaxed text-amber-900">
            These 10 recovery codes are shown only once. If you lose access to your authenticator
            device, you will need one of these codes to sign in.
          </p>
        </div>
      </div>

      <div
        className="grid grid-cols-2 gap-2 rounded-md border border-amber-200/80 bg-white p-3"
        data-testid="recovery-codes-grid"
      >
        {codes.map((code) => (
          <code
            key={code}
            className="rounded bg-slate-50 px-2.5 py-1.5 text-center font-mono text-xs font-semibold tracking-wider text-slate-900"
          >
            {code}
          </code>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={() => void handleCopy()}>
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          {copied ? "Copied" : "Copy Codes"}
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={handleDownload}>
          <Download className="size-3.5" />
          Download .txt
        </Button>
      </div>

      <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-amber-950">
        <input
          type="checkbox"
          checked={acknowledged}
          onChange={(e) => onAcknowledgeChange(e.target.checked)}
          className="size-4 rounded border-amber-400 accent-[var(--plantivo-primary)]"
        />
        <span>I have saved these recovery codes in a secure location.</span>
      </label>
    </div>
  );
}

export function ReauthModal({
  open,
  onOpenChange,
  onSubmitPassword,
  isPending,
  errorMessage,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmitPassword: (password: string) => void;
  isPending: boolean;
  errorMessage?: string | null;
}) {
  const [password, setPassword] = React.useState("");

  React.useEffect(() => {
    if (!open) setPassword("");
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Confirm Your Password</DialogTitle>
        <DialogDescription>
          This security action requires recent password verification.
        </DialogDescription>
        <form
          className="mt-4 flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmitPassword(password);
          }}
        >
          {errorMessage ? <Alert variant="danger">{errorMessage}</Alert> : null}
          <PasswordInput
            label="Current password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={isPending || password.length === 0}>
              {isPending ? "Verifying..." : "Verify & Continue"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ConfirmActionModal({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
  isPending,
  destructive = true,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  isPending: boolean;
  destructive?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={destructive ? "danger" : "primary"}
            size="sm"
            disabled={isPending}
            onClick={onConfirm}
          >
            {isPending ? "Processing..." : confirmLabel}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Original industrial structural engineering SVG + CSS scene for Customer ERP desktop login.
 */
export function IndustrialBlueprintPanel({
  primaryColor = "#082F2A",
  secondaryColor = "#103F37",
  accentColor = "#14B88A",
  brandName = "PLANTIVO",
  headline = "One Platform.\nEvery Operation.",
  supportingText = "Manage your people, projects, production and business operations from one connected workspace.",
  supportEmail,
  supportPhone,
  isWhiteLabeled = false,
}: {
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
  brandName?: string;
  headline?: string;
  supportingText?: string;
  supportEmail?: string | null;
  supportPhone?: string | null;
  isWhiteLabeled?: boolean;
}) {
  const lines = headline.split("\n");
  return (
    <div
      className="relative flex h-full min-h-screen w-full flex-col justify-between overflow-hidden px-10 py-10 text-white"
      style={{
        background: `linear-gradient(155deg, ${primaryColor} 0%, ${secondaryColor} 58%, #14594B 100%)`,
      }}
    >
      {/* Engineering Blueprint Grid Overlay */}
      <div
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(255,255,255,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.12) 1px, transparent 1px)",
          backgroundSize: "36px 36px",
        }}
        aria-hidden="true"
      />

      {/* Header Brand Lockup */}
      <div className="relative z-10 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div
            className="flex size-10 items-center justify-center rounded-lg border border-white/20 bg-white/10 backdrop-blur-xs"
            aria-hidden="true"
          >
            <svg viewBox="0 0 24 24" className="size-5 fill-none stroke-current" strokeWidth={2}>
              <path d="M4 20V8l8-4 8 4v12" />
              <path d="M9 20v-7h6v7" />
              <circle cx="12" cy="8.5" r="1.5" fill={accentColor} stroke="none" />
            </svg>
          </div>
          <div className="flex flex-col">
            <span className="text-base font-bold tracking-wider uppercase">{brandName}</span>
            <span className="text-[11px] font-medium text-emerald-100/80">
              {isWhiteLabeled ? "Powered by Plantivo" : "Industrial ERP Cloud"}
            </span>
          </div>
        </div>
      </div>

      {/* Main Typography & Precision SVG Blueprint Illustration */}
      <div className="relative z-10 my-auto flex flex-col gap-6 py-8">
        <div className="flex flex-col gap-3">
          <h1 className="text-4xl font-semibold leading-tight tracking-tight text-white xl:text-5xl">
            {lines.map((line, i) => (
              <React.Fragment key={i}>
                {line}
                {i < lines.length - 1 ? <br /> : null}
              </React.Fragment>
            ))}
          </h1>
          <p className="max-w-md text-sm leading-relaxed text-emerald-100/85">{supportingText}</p>
        </div>

        {/* Original Structural Bay / Manufacturing Line Schematic SVG */}
        <div className="rounded-xl border border-white/15 bg-black/15 p-4 backdrop-blur-xs">
          <svg
            viewBox="0 0 480 185"
            className="h-auto w-full"
            role="img"
            aria-label="Industrial plant operations blueprint illustration"
          >
            <defs>
              <pattern id="smallGrid" width="20" height="20" patternUnits="userSpaceOnUse">
                <path
                  d="M 20 0 L 0 0 0 20"
                  fill="none"
                  stroke="rgba(255,255,255,0.08)"
                  strokeWidth="0.8"
                />
              </pattern>
            </defs>
            <rect width="480" height="185" fill="url(#smallGrid)" rx="6" />

            {/* Portal Frame Structural Truss & Warehouse Bays */}
            <path
              d="M36 148 L36 62 L130 34 L224 62 L224 148"
              fill="none"
              stroke="rgba(255,255,255,0.65)"
              strokeWidth="1.6"
            />
            <path
              d="M224 72 L340 48 L444 72 L444 148"
              fill="none"
              stroke="rgba(255,255,255,0.45)"
              strokeWidth="1.4"
            />
            {/* Steel Crane Girder & Cross Bracing */}
            <line x1="36" y1="78" x2="224" y2="78" stroke={accentColor} strokeWidth="1.5" />
            <path
              d="M46 62 L92 78 M92 62 L130 78 M130 62 L176 78 M176 62 L214 78"
              stroke="rgba(255,255,255,0.3)"
              strokeWidth="1"
            />
            {/* Ground Baseline */}
            <line
              x1="20"
              y1="148"
              x2="460"
              y2="148"
              stroke="rgba(255,255,255,0.5)"
              strokeWidth="1.5"
            />
            {/* Connected Operation Nodes */}
            <circle cx="84" cy="116" r="6" fill={accentColor} />
            <circle cx="176" cy="116" r="6" fill="rgba(255,255,255,0.85)" />
            <circle cx="288" cy="116" r="6" fill={accentColor} />
            <circle cx="388" cy="116" r="6" fill="rgba(255,255,255,0.85)" />
            <path
              d="M90 116 L170 116 M182 116 L282 116 M294 116 L382 116"
              stroke={accentColor}
              strokeDasharray="4 4"
              strokeWidth="1.4"
            />
            {/* Dimension Callouts */}
            <text x="58" y="138" fill="rgba(255,255,255,0.68)" fontSize="9" fontFamily="monospace">
              DESIGN
            </text>
            <text x="148" y="138" fill="rgba(255,255,255,0.68)" fontSize="9" fontFamily="monospace">
              FABRICATION
            </text>
            <text x="262" y="138" fill="rgba(255,255,255,0.68)" fontSize="9" fontFamily="monospace">
              DISPATCH
            </text>
            <text x="366" y="138" fill="rgba(255,255,255,0.68)" fontSize="9" fontFamily="monospace">
              ERECTION
            </text>
            <text x="32" y="22" fill={accentColor} fontSize="9" fontFamily="monospace">
              ISO-REALM / TENANT-ISOLATED WORKSPACE
            </text>
          </svg>
        </div>
      </div>

      {/* Footer Metadata & Optional Approved Support */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-t border-white/15 pt-4 text-xs text-emerald-100/75">
        <span>Enterprise Multi-Tenant Isolation</span>
        {supportEmail || supportPhone ? (
          <span>
            Support: {supportEmail ?? ""} {supportPhone ? `(${supportPhone})` : ""}
          </span>
        ) : (
          <span>PostgreSQL RLS &amp; Verified Sessions</span>
        )}
      </div>
    </div>
  );
}

export function SecurityNoticeBanner({ title, message }: { title: string; message: string }) {
  return (
    <div className="flex items-start gap-2.5 rounded-md border border-[var(--plantivo-border)] bg-slate-50 px-3.5 py-2.5 text-xs text-[var(--plantivo-text-secondary)]">
      <ShieldAlert className="mt-0.5 size-4 shrink-0 text-[var(--plantivo-primary)]" />
      <div className="flex flex-col gap-0.5">
        <span className="font-semibold text-[var(--plantivo-text-primary)]">{title}</span>
        <span>{message}</span>
      </div>
    </div>
  );
}
