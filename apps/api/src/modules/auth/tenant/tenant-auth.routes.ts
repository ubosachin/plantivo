import type { ServerConfig } from "@plantivo/config/server";
import { Router } from "express";
import type { Pool } from "pg";

import type { EnqueueAuthEmailFn } from "../shared/notifications/email-queue.service.js";

import { createTenantAuthController } from "./tenant-auth.controller.js";

export function createTenantAuthRouter(params: {
  tenantPool: Pool;
  config: ServerConfig;
  enqueueEmailJob?: EnqueueAuthEmailFn | undefined;
}): Router {
  const router = Router();
  const c = createTenantAuthController(params);

  router.get("/csrf", c.getCsrf);
  router.post("/login", c.login);
  router.post("/logout", c.logout);
  router.post("/logout-all", c.logoutAll);
  router.get("/me", c.me);
  router.post("/reauthenticate", c.reauthenticate);

  router.post("/forgot-password", c.forgotPassword);
  router.post("/reset-password", c.resetPassword);
  router.post("/change-password", c.changePassword);

  router.post("/invitations/verify", c.verifyInvitation);
  router.post("/invitations/accept", c.acceptInvitation);

  router.post("/mfa/setup", c.mfaSetup);
  router.post("/mfa/confirm", c.mfaConfirm);
  router.post("/mfa/verify", c.mfaVerify);
  router.post("/mfa/recovery/verify", c.mfaRecoveryVerify);
  router.post("/mfa/recovery/regenerate", c.mfaRegenerateRecovery);
  router.post("/mfa/replace", c.mfaReplace);
  router.post("/mfa/disable", c.mfaDisable);

  router.get("/organizations", c.organizations);
  router.post("/select-organization", c.selectOrganization);
  router.post("/switch-organization", c.switchOrganization);

  router.get("/companies", c.companies);
  router.post("/select-company", c.selectCompany);
  router.post("/switch-company", c.switchCompany);
  router.post("/handoff/exchange", c.exchangeHandoff);

  router.get("/sessions", c.listSessions);
  router.delete("/sessions/:sessionId", c.revokeSession);
  router.post("/sessions/revoke-others", c.revokeOtherSessions);

  router.get("/login-history", c.loginHistory);
  router.get("/security-events", c.securityEvents);

  return router;
}
