import { uuidSchema } from "@plantivo/validation";

import { AppError } from "../../../common/errors.js";

export function parseUuidParam(raw: unknown, fieldName: string): string {
  const val = typeof raw === "string" ? raw : "";
  const parsed = uuidSchema.safeParse(val);
  if (!parsed.success) {
    throw new AppError({
      statusCode: 400,
      code: "VALIDATION_ERROR",
      message: `Invalid UUID parameter '${fieldName}'.`,
    });
  }
  return parsed.data;
}

export function getQueryString(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function getQueryInt(raw: unknown): number | undefined {
  if (typeof raw !== "string" || raw.trim().length === 0) return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) {
    throw new AppError({
      statusCode: 400,
      code: "VALIDATION_ERROR",
      message: "Query numeric parameter must be a positive integer.",
    });
  }
  return n;
}
