import { z } from "zod";

const clientEnvSchema = z.object({
  NEXT_PUBLIC_API_BASE_URL: z.string().trim().min(1).default("/api/v1"),
  NEXT_PUBLIC_APP_NAME: z.string().trim().min(1).default("Plantivo"),
  NEXT_PUBLIC_APP_ENV: z.string().trim().min(1).default("development"),
  NEXT_PUBLIC_APP_VERSION: z.string().trim().min(1).default("0.1.0"),
});

export type ClientConfig = z.infer<typeof clientEnvSchema>;

export function loadClientConfig(
  rawEnv: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {},
): ClientConfig {
  return clientEnvSchema.parse({
    NEXT_PUBLIC_API_BASE_URL: rawEnv["NEXT_PUBLIC_API_BASE_URL"],
    NEXT_PUBLIC_APP_NAME: rawEnv["NEXT_PUBLIC_APP_NAME"],
    NEXT_PUBLIC_APP_ENV: rawEnv["NEXT_PUBLIC_APP_ENV"],
    NEXT_PUBLIC_APP_VERSION: rawEnv["NEXT_PUBLIC_APP_VERSION"],
  });
}
