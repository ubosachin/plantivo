import type { ServerConfig } from "@plantivo/config/server";
import type {
  AuthenticatedPrincipal,
  PlatformPrincipal,
  ResolvedHostContext,
} from "@plantivo/contracts";
import type { Logger } from "@plantivo/logger";
import type { Request } from "express";
import type { Pool } from "pg";

import type { EnqueueAuthEmailFn } from "../modules/auth/shared/notifications/email-queue.service.js";

export type PrincipalResolver = (
  req: Request,
) =>
  | Promise<AuthenticatedPrincipal | PlatformPrincipal | null>
  | AuthenticatedPrincipal
  | PlatformPrincipal
  | null;

export interface ApiDependencies {
  config: ServerConfig;
  logger: Logger;
  pool: Pool;
  platformPool?: Pool | undefined;
  enqueueVerificationJob: (payload: {
    idempotencyKey: string;
    note?: string | undefined;
    tenantId: string | null;
    requestId: string;
  }) => Promise<string>;
  enqueueAuthEmailJob?: EnqueueAuthEmailFn | undefined;
  principalResolver: PrincipalResolver;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      requestId: string;
      effectiveHost: string | null;
      resolvedTenantHost?: ResolvedHostContext;
      principal?: AuthenticatedPrincipal | PlatformPrincipal | null;
    }
  }
}
