import pino, { type Logger, type LoggerOptions } from "pino";

export interface CreateLoggerOptions {
  service: string;
  level?: string;
  environment?: string;
}

const REDACT_PATHS = [
  "password",
  "*.password",
  "secret",
  "*.secret",
  "token",
  "*.token",
  "accessKeyId",
  "secretAccessKey",
  "connectionString",
  "*.connectionString",
  "databaseUrl",
  "req.headers.authorization",
  "req.headers.cookie",
  "res.headers['set-cookie']",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "STORAGE_SIGNING_SECRET",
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
