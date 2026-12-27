import pino, { type Logger, type LoggerOptions } from "pino";

export interface CreateLoggerOptions {
  service: string;
  level?: string;
  environment?: string;
}

const REDACT_PATHS = [
  "password",
  "*.password",
  "currentPassword",
  "newPassword",
  "confirmPassword",
  "secret",
  "*.secret",
  "encryptedSecret",
  "mfaSecret",
  "manualKey",
  "qrCodeDataUri",
  "otpauthUrl",
  "token",
  "*.token",
  "sessionToken",
  "resetToken",
  "invitationToken",
  "challengeToken",
  "handoffToken",
  "csrfToken",
  "totpCode",
  "recoveryCode",
  "recoveryCodes",
  "code",
  "accessKeyId",
  "secretAccessKey",
  "connectionString",
  "*.connectionString",
  "databaseUrl",
  "req.headers.authorization",
  "req.headers.cookie",
  "req.headers['x-csrf-token']",
  "req.headers['x-plantivo-csrf']",
  "res.headers['set-cookie']",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "STORAGE_SIGNING_SECRET",
  "MFA_ENCRYPTION_KEY",
  "SMTP_PASSWORD",
];

export function sanitizeConnectionString(input: string): string {
  return input.replace(/:\/\/([^:@]+):([^@]+)@/g, "://$1:***@");
}

export function createLogger(options: CreateLoggerOptions): Logger {
  const pinoOptions: LoggerOptions = {
    level: options.level ?? process.env["LOG_LEVEL"] ?? "info",
    base: {
      service: options.service,
      environment: options.environment ?? process.env["APP_ENV"] ?? "development",
    },
    redact: {
      paths: REDACT_PATHS,
      censor: "[REDACTED]",
    },
    formatters: {
      level(label) {
        return { level: label };
      },
    },
    timestamp: pino.stdTimeFunctions.isoTime,
  };

  return pino(pinoOptions);
}

export type { Logger };
