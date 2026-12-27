"use client";

import type { PlantivoErrorCode } from "@plantivo/contracts";
import { Check, Copy, Download, Eye, EyeOff, KeyRound, ShieldAlert } from "lucide-react";
import * as React from "react";

import { cn } from "../lib/cn.js";

import { Alert } from "./alert.js";
import { Button } from "./button.js";
import { PlantivoLogoIcon } from "./feedback.js";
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

export function MfaQrSetupBox({
  qrCodeDataUri,
  manualKey,
  issuer,
  accountLabel,
  alt = "Authenticator QR code",
  qrTestId = "mfa-qr-image",
  manualKeyTestId = "mfa-manual-key",
  revealButtonTestId = "mfa-reveal-secret-btn",
}: {
  qrCodeDataUri: string;
  manualKey: string;
  issuer: string;
  accountLabel: string;
  alt?: string | undefined;
  qrTestId?: string | undefined;
  manualKeyTestId?: string | undefined;
  revealButtonTestId?: string | undefined;
}) {
  const [revealed, setRevealed] = React.useState(false);

  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-[var(--plantivo-border)] bg-slate-50 p-4">
      <div className="relative flex size-44 items-center justify-center overflow-hidden rounded-md border border-slate-200 bg-white p-2 shadow-2xs">
        {/* Keep raw TOTP QR data out of the screenshot/screen until user chooses Reveal */}
        {revealed ? (
          <img
            src={qrCodeDataUri}
            alt={alt}
            className="size-full object-contain"
            data-testid={qrTestId}
          />
        ) : (
          <div
            className="flex size-full flex-col items-center justify-center gap-2 rounded bg-slate-100/90 px-3 text-center"
            data-testid={`${qrTestId}-masked`}
          >
            <KeyRound className="size-6 text-[var(--plantivo-primary)]" />
            <span className="text-xs font-semibold text-slate-800">
              Authenticator Secret Masked
            </span>
            <span className="text-[11px] leading-snug text-slate-600">
              Reveal only when scanning with your authenticator app.
            </span>
          </div>
        )}
      </div>

      <div className="flex w-full flex-col items-center gap-1.5 text-center">
        <p className="text-xs font-medium text-slate-600">
          {issuer} · {accountLabel}
        </p>
        {revealed ? (
          <code
            className="inline-block max-w-full break-all rounded border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs font-semibold text-slate-900 select-all"
            data-testid={manualKeyTestId}
          >
            {manualKey}
          </code>
        ) : (
          <code
            className="inline-block rounded border border-slate-200 bg-white px-2.5 py-1 font-mono text-xs font-semibold tracking-widest text-slate-700"
            data-testid={`${manualKeyTestId}-masked`}
          >
            •••• •••• •••• ••••
          </code>
        )}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => setRevealed((prev) => !prev)}
          data-testid={revealButtonTestId}
          className="mt-1"
        >
          {revealed ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
          {revealed ? "Hide setup secret" : "Reveal QR & setup key"}
        </Button>
      </div>
    </div>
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
            className="flex size-10 items-center justify-center rounded-lg border border-white/20 bg-white/10 text-white backdrop-blur-xs"
            aria-hidden="true"
          >
            <PlantivoLogoIcon accentColor={accentColor} className="size-6" />
          </div>
          <div className="flex flex-col">
            <span className="text-base font-bold tracking-wider uppercase">{brandName}</span>
            <span className="text-xs font-medium text-emerald-50/90">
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
          <p className="max-w-md text-sm leading-relaxed text-emerald-50/90">{supportingText}</p>
        </div>

        {/* Original Structural Bay / Overhead Crane & Workflow Schematic SVG */}
        <div className="rounded-xl border border-white/20 bg-black/20 p-4 backdrop-blur-xs">
          <svg
            viewBox="0 0 480 205"
            className="h-auto w-full"
            role="img"
            aria-label="Industrial plant engineering and operations blueprint"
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
            <rect width="480" height="205" fill="url(#smallGrid)" rx="6" />

            {/* Top Schematic Header & Reference Markers */}
            <line
              x1="20"
              y1="26"
              x2="460"
              y2="26"
              stroke="rgba(255,255,255,0.16)"
              strokeWidth="0.8"
            />
            <text
              x="24"
              y="18"
              fill={accentColor}
              fontSize="9.5"
              fontFamily="monospace"
              fontWeight="600"
            >
              CONNECTED OPERATIONS · DESIGN TO ERECTION
            </text>
            <text x="386" y="18" fill="rgba(255,255,255,0.72)" fontSize="9" fontFamily="monospace">
              PLANTIVO CAD
            </text>

            {/* Primary High-Bay Portal Truss + Secondary Shop Bay */}
            <path
              d="M36 156 L36 66 L134 38 L232 66 L232 156"
              fill="rgba(255,255,255,0.03)"
              stroke="rgba(255,255,255,0.78)"
              strokeWidth="1.6"
            />
            <path
              d="M232 82 L342 56 L444 82 L444 156"
              fill="rgba(255,255,255,0.02)"
              stroke="rgba(255,255,255,0.55)"
              strokeWidth="1.4"
            />

            {/* Column Structural Webs & Footings */}
            <rect x="30" y="156" width="12" height="5" fill="rgba(255,255,255,0.55)" rx="1" />
            <rect x="226" y="156" width="12" height="5" fill="rgba(255,255,255,0.55)" rx="1" />
            <rect x="438" y="156" width="12" height="5" fill="rgba(255,255,255,0.45)" rx="1" />
            <line
              x1="134"
              y1="38"
              x2="134"
              y2="80"
              stroke="rgba(255,255,255,0.38)"
              strokeWidth="1"
            />
            <line
              x1="342"
              y1="56"
              x2="342"
              y2="96"
              stroke="rgba(255,255,255,0.3)"
              strokeWidth="1"
            />

            {/* Steel Truss Bracing */}
            <path
              d="M46 66 L90 80 L134 66 L178 80 L222 66"
              fill="none"
              stroke="rgba(255,255,255,0.35)"
              strokeWidth="1"
            />
            <path
              d="M244 82 L292 96 L342 82 L392 96 L432 82"
              fill="none"
              stroke="rgba(255,255,255,0.28)"
              strokeWidth="1"
            />

            {/* Overhead Gantry Crane Beam & Trolley Assembly */}
            <line x1="36" y1="80" x2="232" y2="80" stroke={accentColor} strokeWidth="2" />
            <rect x="148" y="75" width="24" height="8" rx="1.5" fill={accentColor} />
            <line x1="160" y1="83" x2="160" y2="99" stroke={accentColor} strokeWidth="1.4" />
            <path d="M156 99 H164 L160 105 Z" fill={accentColor} />

            {/* Ground Datum Slab */}
            <line
              x1="20"
              y1="156"
              x2="460"
              y2="156"
              stroke="rgba(255,255,255,0.62)"
              strokeWidth="1.5"
            />

            {/* Connected Workflow Stage Nodes */}
            <circle cx="84" cy="124" r="10" fill={accentColor} fillOpacity="0.22" />
            <circle cx="84" cy="124" r="5.5" fill={accentColor} />
            <circle cx="182" cy="124" r="10" fill="rgba(255,255,255,0.14)" />
            <circle cx="182" cy="124" r="5.5" fill="rgba(255,255,255,0.92)" />
            <circle cx="290" cy="124" r="10" fill={accentColor} fillOpacity="0.22" />
            <circle cx="290" cy="124" r="5.5" fill={accentColor} />
            <circle cx="394" cy="124" r="10" fill="rgba(255,255,255,0.14)" />
            <circle cx="394" cy="124" r="5.5" fill="rgba(255,255,255,0.92)" />

            <path
              d="M94 124 L172 124 M192 124 L280 124 M300 124 L384 124"
              stroke={accentColor}
              strokeDasharray="4 4"
              strokeWidth="1.5"
            />

            {/* Precision Stage Labels & Span Dimensions */}
            <text
              x="84"
              y="146"
              textAnchor="middle"
              fill="rgba(255,255,255,0.88)"
              fontSize="9.5"
              fontFamily="monospace"
              fontWeight="600"
            >
              DESIGN
            </text>
            <text
              x="182"
              y="146"
              textAnchor="middle"
              fill="rgba(255,255,255,0.88)"
              fontSize="9.5"
              fontFamily="monospace"
              fontWeight="600"
            >
              FABRICATION
            </text>
            <text
              x="290"
              y="146"
              textAnchor="middle"
              fill="rgba(255,255,255,0.88)"
              fontSize="9.5"
              fontFamily="monospace"
              fontWeight="600"
            >
              DISPATCH
            </text>
            <text
              x="394"
              y="146"
              textAnchor="middle"
              fill="rgba(255,255,255,0.88)"
              fontSize="9.5"
              fontFamily="monospace"
              fontWeight="600"
            >
              ERECTION
            </text>

            {/* Span Dimension Lines */}
            <line
              x1="36"
              y1="176"
              x2="232"
              y2="176"
              stroke="rgba(255,255,255,0.38)"
              strokeWidth="1"
            />
            <line
              x1="36"
              y1="171"
              x2="36"
              y2="181"
              stroke="rgba(255,255,255,0.48)"
              strokeWidth="1"
            />
            <line
              x1="232"
              y1="171"
              x2="232"
              y2="181"
              stroke="rgba(255,255,255,0.48)"
              strokeWidth="1"
            />
            <text
              x="134"
              y="191"
              textAnchor="middle"
              fill="rgba(255,255,255,0.75)"
              fontSize="8.5"
              fontFamily="monospace"
            >
              BAY 01 · PRODUCTION
            </text>

            <line
              x1="232"
              y1="176"
              x2="444"
              y2="176"
              stroke="rgba(255,255,255,0.3)"
              strokeWidth="1"
            />
            <line
              x1="444"
              y1="171"
              x2="444"
              y2="181"
              stroke="rgba(255,255,255,0.4)"
              strokeWidth="1"
            />
            <text
              x="338"
              y="191"
              textAnchor="middle"
              fill="rgba(255,255,255,0.75)"
              fontSize="8.5"
              fontFamily="monospace"
            >
              BAY 02 · LOGISTICS &amp; SITE
            </text>
          </svg>
        </div>
      </div>

      {/* Footer Metadata & Optional Approved Support */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-t border-white/20 pt-4 text-xs text-emerald-50/90">
        <span>Enterprise Multi-Tenant Isolation</span>
        {supportEmail || supportPhone ? (
          <span>
            Support: {supportEmail ?? ""} {supportPhone ? `(${supportPhone})` : ""}
          </span>
        ) : (
          <span>Verified Workspace Security</span>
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
