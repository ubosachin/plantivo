import { RESERVED_SUBDOMAINS } from "@plantivo/contracts";
import { ZodError, z } from "zod";

export { ZodError, z };

const HOSTNAME_REGEX =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;
const SAFE_OBJECT_KEY_REGEX =
  /^tenants\/[0-9a-f-]{36}\/(branding|avatars\/(?:[0-9a-f-]{36}\/)?|companies\/[0-9a-f-]{36}\/(documents|drawings|invoices)|exports)\/[A-Za-z0-9._-]+$/;

export const normalizedHostnameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((value) => {
    const withoutPort = value.split(":")[0] ?? "";
    return withoutPort.replace(/\.+$/, "");
  })
  .refine((value) => HOSTNAME_REGEX.test(value), {
    message: "Invalid hostname format.",
  });

export const tenantSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2)
  .max(63)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Slug must contain lowercase alphanumeric characters and hyphens only.",
  )
  .refine(
    (value) => !(RESERVED_SUBDOMAINS as readonly string[]).includes(value),
    "Subdomain slug is reserved by the Plantivo platform.",
  );

export const hexColorSchema = z
  .string()
  .trim()
  .regex(HEX_COLOR_REGEX, "Color must be a 6-digit hex color code (e.g., #123B36).");

export const safeBrandingAssetKeySchema = z
  .string()
  .trim()
  .max(512)
  .refine((val) => !val.includes("..") && !/^(https?:|javascript:|data:|vbscript:|<)/i.test(val), {
    message: "Branding asset key contains disallowed scheme or traversal sequence.",
  })
  .refine((val) => SAFE_OBJECT_KEY_REGEX.test(val), {
    message: "Branding asset key must follow tenant-scoped storage path conventions.",
  });

export const safeDisplayTextSchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine((val) => !/[<>]/.test(val) && !/javascript:/i.test(val), {
    message: "Display text must not contain HTML tags or script directives.",
  });

export const verificationJobRequestSchema = z.object({
  note: z.string().trim().max(240).optional(),
  idempotencyKey: z
    .string()
    .trim()
    .min(8)
    .max(128)
    .regex(/^[A-Za-z0-9._:-]+$/)
    .optional(),
  tenantSlug: tenantSlugSchema.optional(),
});

export const storageUploadValidationSchema = z.object({
  tenantId: z.string().uuid(),
  companyId: z.string().uuid().nullable(),
  userId: z.string().uuid().nullable().optional(),
  category: z.enum(["branding", "avatars", "documents", "drawings", "invoices", "exports"]),
  fileName: z
    .string()
    .trim()
    .min(1)
    .max(180)
    .regex(/^[A-Za-z0-9._-]+$/, "Filename contains unsupported characters."),
  contentType: z.enum([
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/svg+xml",
    "application/pdf",
    "text/csv",
    "application/json",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ]),
  sizeBytes: z.number().int().positive(),
});

export const uuidSchema = z.string().uuid();
