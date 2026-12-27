import type {
  ApiResponse,
  AuthStepResponse,
  AuthenticationRealm,
  CsrfTokenResponse,
  EligibleCompanyOption,
  EligibleTenantOption,
  HealthLiveResponse,
  HealthReadyResponse,
  InvitationVerificationResponse,
  LoginAttemptHistoryItem,
  MfaConfirmResult,
  MfaSetupChallengePayload,
  PaginatedResult,
  PlantivoErrorCode,
  PlatformMeResponse,
  PublicBrandingResponse,
  SecurityEventItem,
  SessionDeviceSummary,
  SystemStatusResponse,
  TenantEntitlementsSummary,
  TenantMeResponse,
  TenantUsageSummary,
  VerificationJobRequest,
  VerificationJobResponse,
} from "@plantivo/contracts";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: PlantivoErrorCode | "NETWORK_ERROR";
  readonly requestId: string | undefined;
  readonly details: Record<string, unknown> | undefined;

  constructor(params: {
    status: number;
    code: PlantivoErrorCode | "NETWORK_ERROR";
    message: string;
    requestId?: string | undefined;
    details?: Record<string, unknown> | undefined;
  }) {
    super(params.message);
    this.name = "ApiClientError";
    this.status = params.status;
    this.code = params.code;
    this.requestId = params.requestId;
    this.details = params.details;
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  headers?: Record<string, string>;
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export class PlantivoApiClient {
  private readonly baseUrl: string;
  private readonly defaultHeaders: Record<string, string>;
  private readonly csrfTokens: Partial<Record<AuthenticationRealm, string>> = {};

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.defaultHeaders = options.headers ?? {};
  }

  invalidateCsrf(realm?: AuthenticationRealm) {
    if (realm) {
      delete this.csrfTokens[realm];
    } else {
      delete this.csrfTokens.PLATFORM;
      delete this.csrfTokens.TENANT;
    }
  }

  setCsrfToken(realm: AuthenticationRealm, token: string) {
    this.csrfTokens[realm] = token;
  }

  private async ensureCsrf(realm: AuthenticationRealm): Promise<string> {
    const existing = this.csrfTokens[realm];
    if (existing) {
      return existing;
    }
    const prefix = realm === "PLATFORM" ? "/platform/auth" : "/tenant/auth";
    const res = await this.rawRequest<CsrfTokenResponse>(`${prefix}/csrf`);
    this.csrfTokens[realm] = res.data.csrfToken;
    return res.data.csrfToken;
  }

  private async rawRequest<T>(
    path: string,
    init?: RequestInit & {
      extraHeaders?: Record<string, string>;
      csrfRealm?: AuthenticationRealm;
    },
  ): Promise<{ data: T; requestId: string; timestamp: string }> {
    const url = `${this.baseUrl}${path.startsWith("/") ? path : `/${path}`}`;
    const method = (init?.method ?? "GET").toUpperCase();
    const csrfHeaders: Record<string, string> = {};

    if (init?.csrfRealm && MUTATING_METHODS.has(method)) {
      const token = await this.ensureCsrf(init.csrfRealm);
      csrfHeaders["X-CSRF-Token"] = token;
    }

    const executeFetch = async (overrideCsrf?: string): Promise<Response> => {
      try {
        return await fetch(url, {
          ...init,
          credentials: "include",
          headers: {
            "content-type": "application/json",
            ...this.defaultHeaders,
            ...csrfHeaders,
            ...(overrideCsrf ? { "X-CSRF-Token": overrideCsrf } : {}),
            ...(init?.extraHeaders ?? {}),
            ...(init?.headers as Record<string, string> | undefined),
          },
          cache: "no-store",
        });
      } catch (err: unknown) {
        throw new ApiClientError({
          status: 0,
          code: "NETWORK_ERROR",
          message: err instanceof Error ? err.message : "Backend API is unreachable.",
        });
      }
    };

    let response = await executeFetch();
    let payload: ApiResponse<T> | null = null;
    try {
      payload = (await response.json()) as ApiResponse<T>;
    } catch {
      throw new ApiClientError({
        status: response.status,
        code: "INTERNAL_ERROR",
        message: `Unexpected non-JSON response (HTTP ${response.status}).`,
      });
    }

    // Automatically refresh CSRF token once if server rejected a stale pre-rotation CSRF token
    if (
      init?.csrfRealm &&
      response.status === 403 &&
      payload &&
      !payload.success &&
      payload.error.code === "CSRF_TOKEN_INVALID"
    ) {
      this.invalidateCsrf(init.csrfRealm);
      const freshToken = await this.ensureCsrf(init.csrfRealm);
      response = await executeFetch(freshToken);
      payload = (await response.json()) as ApiResponse<T>;
    }

    if (!response.ok || !payload.success) {
      const errorCode = payload && !payload.success ? payload.error.code : "INTERNAL_ERROR";
      const errorMsg =
        payload && !payload.success
          ? payload.error.message
          : `Request failed with HTTP ${response.status}.`;
      throw new ApiClientError({
        status: response.status,
        code: errorCode,
        message: errorMsg,
        requestId: payload?.meta?.requestId,
        details: payload && !payload.success ? payload.error.details : undefined,
      });
    }

    return {
      data: payload.data,
      requestId: payload.meta.requestId,
      timestamp: payload.meta.timestamp,
    };
  }

  getHealthLive(extraHeaders?: Record<string, string>) {
    return this.rawRequest<HealthLiveResponse>("/health/live", {
      extraHeaders: extraHeaders ?? {},
    });
  }

  getHealthReady(extraHeaders?: Record<string, string>) {
    return this.rawRequest<HealthReadyResponse>("/health/ready", {
      extraHeaders: extraHeaders ?? {},
    });
  }

  getVersion(extraHeaders?: Record<string, string>) {
    return this.rawRequest<{
      name: string;
      version: string;
      environment: string;
      timezone: string;
    }>("/version", { extraHeaders: extraHeaders ?? {} });
  }

  getPublicBranding(extraHeaders?: Record<string, string>) {
    return this.rawRequest<PublicBrandingResponse>("/public/branding", {
      extraHeaders: extraHeaders ?? {},
    });
  }

  getSystemStatus(extraHeaders?: Record<string, string>) {
    return this.rawRequest<SystemStatusResponse>("/system/status", {
      extraHeaders: extraHeaders ?? {},
    });
  }

  triggerVerificationJob(body: VerificationJobRequest, extraHeaders?: Record<string, string>) {
    return this.rawRequest<VerificationJobResponse>("/system/verification-job", {
      method: "POST",
      body: JSON.stringify(body),
      extraHeaders: extraHeaders ?? {},
    });
  }

  // Protected Tenant Foundation Endpoints
  getTenantContext() {
    return this.rawRequest<{
      tenant: Record<string, unknown>;
      principal: Record<string, unknown>;
    }>("/tenant/context");
  }

  getTenantEntitlements() {
    return this.rawRequest<TenantEntitlementsSummary>("/tenant/entitlements");
  }

  getTenantUsage() {
    return this.rawRequest<TenantUsageSummary>("/tenant/usage");
  }

  // ============================================================================
  // PLATFORM CONSOLE AUTH API (/api/v1/platform/auth)
  // ============================================================================
  readonly platformAuth = {
    getCsrf: async () => {
      const res = await this.rawRequest<CsrfTokenResponse>("/platform/auth/csrf");
      this.setCsrfToken("PLATFORM", res.data.csrfToken);
      return res;
    },
    me: () => this.rawRequest<PlatformMeResponse>("/platform/auth/me"),
    login: async (body: { email: string; password: string }) => {
      const res = await this.rawRequest<AuthStepResponse>("/platform/auth/login", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "PLATFORM",
      });
      this.invalidateCsrf("PLATFORM");
      return res;
    },
    logout: async () => {
      const res = await this.rawRequest<{ loggedOut: boolean; redirectTo: string }>(
        "/platform/auth/logout",
        { method: "POST", body: JSON.stringify({}), csrfRealm: "PLATFORM" },
      );
      this.invalidateCsrf("PLATFORM");
      return res;
    },
    logoutAll: async () => {
      const res = await this.rawRequest<{ loggedOutAll: boolean; redirectTo: string }>(
        "/platform/auth/logout-all",
        { method: "POST", body: JSON.stringify({}), csrfRealm: "PLATFORM" },
      );
      this.invalidateCsrf("PLATFORM");
      return res;
    },
    reauthenticate: async (body: { password: string }) => {
      const res = await this.rawRequest<{ reauthenticated: boolean; csrfToken: string }>(
        "/platform/auth/reauthenticate",
        { method: "POST", body: JSON.stringify(body), csrfRealm: "PLATFORM" },
      );
      this.setCsrfToken("PLATFORM", res.data.csrfToken);
      return res;
    },
    forgotPassword: (body: { email: string }) =>
      this.rawRequest<{ message: string }>("/platform/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "PLATFORM",
      }),
    resetPassword: (
      body:
        | { token: string; newPassword: string; confirmPassword: string }
        | {
            mode: "required";
            challengeToken: string;
            newPassword: string;
            confirmPassword: string;
          },
    ) =>
      this.rawRequest<{ reset: boolean; redirectTo: string }>("/platform/auth/reset-password", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "PLATFORM",
      }),
    changePassword: async (body: {
      currentPassword: string;
      newPassword: string;
      confirmPassword: string;
    }) => {
      const res = await this.rawRequest<{ changed: boolean; csrfToken: string }>(
        "/platform/auth/change-password",
        { method: "POST", body: JSON.stringify(body), csrfRealm: "PLATFORM" },
      );
      this.setCsrfToken("PLATFORM", res.data.csrfToken);
      return res;
    },
    verifyInvitation: (body: { token: string }) =>
      this.rawRequest<InvitationVerificationResponse>("/platform/auth/invitations/verify", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "PLATFORM",
      }),
    acceptInvitation: (body: {
      token: string;
      newPassword?: string;
      confirmPassword?: string;
      password?: string;
    }) =>
      this.rawRequest<AuthStepResponse>("/platform/auth/invitations/accept", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "PLATFORM",
      }),
    mfaSetup: (body?: { challengeToken?: string }) =>
      this.rawRequest<MfaSetupChallengePayload>("/platform/auth/mfa/setup", {
        method: "POST",
        body: JSON.stringify(body ?? {}),
        csrfRealm: "PLATFORM",
      }),
    mfaConfirm: async (body: { challengeToken?: string; code: string }) => {
      const res = await this.rawRequest<MfaConfirmResult>("/platform/auth/mfa/confirm", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "PLATFORM",
      });
      this.invalidateCsrf("PLATFORM");
      return res;
    },
    mfaVerify: async (body: { challengeToken: string; code: string }) => {
      const res = await this.rawRequest<AuthStepResponse>("/platform/auth/mfa/verify", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "PLATFORM",
      });
      this.invalidateCsrf("PLATFORM");
      return res;
    },
    mfaRecoveryVerify: async (body: { challengeToken: string; recoveryCode: string }) => {
      const res = await this.rawRequest<AuthStepResponse>("/platform/auth/mfa/recovery/verify", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "PLATFORM",
      });
      this.invalidateCsrf("PLATFORM");
      return res;
    },
    mfaReplace: (body: { currentPassword: string }) =>
      this.rawRequest<MfaSetupChallengePayload>("/platform/auth/mfa/replace", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "PLATFORM",
      }),
    mfaRegenerateRecovery: () =>
      this.rawRequest<{ recoveryCodes: string[]; recoveryCodesRemaining: number }>(
        "/platform/auth/mfa/recovery/regenerate",
        { method: "POST", body: JSON.stringify({}), csrfRealm: "PLATFORM" },
      ),
    listSessions: () =>
      this.rawRequest<{ sessions: SessionDeviceSummary[] }>("/platform/auth/sessions"),
    revokeSession: (sessionId: string) =>
      this.rawRequest<{ revoked: boolean; revokedSelf: boolean }>(
        `/platform/auth/sessions/${encodeURIComponent(sessionId)}`,
        { method: "DELETE", csrfRealm: "PLATFORM" },
      ),
    revokeOtherSessions: () =>
      this.rawRequest<{ revokedCount: number }>("/platform/auth/sessions/revoke-others", {
        method: "POST",
        body: JSON.stringify({}),
        csrfRealm: "PLATFORM",
      }),
    loginHistory: (query?: { page?: number; pageSize?: number; outcome?: string }) => {
      const qs = new URLSearchParams();
      if (query?.page) qs.set("page", String(query.page));
      if (query?.pageSize) qs.set("pageSize", String(query.pageSize));
      if (query?.outcome && query.outcome !== "all") qs.set("outcome", query.outcome);
      const qStr = qs.toString();
      return this.rawRequest<PaginatedResult<LoginAttemptHistoryItem>>(
        `/platform/auth/login-history${qStr ? `?${qStr}` : ""}`,
      );
    },
    securityEvents: (query?: { page?: number; pageSize?: number }) => {
      const qs = new URLSearchParams();
      if (query?.page) qs.set("page", String(query.page));
      if (query?.pageSize) qs.set("pageSize", String(query.pageSize));
      const qStr = qs.toString();
      return this.rawRequest<PaginatedResult<SecurityEventItem>>(
        `/platform/auth/security-events${qStr ? `?${qStr}` : ""}`,
      );
    },
  };

  // ============================================================================
  // CUSTOMER ERP TENANT AUTH API (/api/v1/tenant/auth)
  // ============================================================================
  readonly tenantAuth = {
    getCsrf: async () => {
      const res = await this.rawRequest<CsrfTokenResponse>("/tenant/auth/csrf");
      this.setCsrfToken("TENANT", res.data.csrfToken);
      return res;
    },
    me: () => this.rawRequest<TenantMeResponse>("/tenant/auth/me"),
    login: async (body: {
      loginMethod: "email" | "employeeId";
      email?: string;
      organizationCode?: string;
      companyCode?: string;
      employeeCode?: string;
      password: string;
    }) => {
      const res = await this.rawRequest<AuthStepResponse>("/tenant/auth/login", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "TENANT",
      });
      this.invalidateCsrf("TENANT");
      return res;
    },
    logout: async () => {
      const res = await this.rawRequest<{ loggedOut: boolean; redirectTo: string }>(
        "/tenant/auth/logout",
        { method: "POST", body: JSON.stringify({}), csrfRealm: "TENANT" },
      );
      this.invalidateCsrf("TENANT");
      return res;
    },
    logoutAll: async () => {
      const res = await this.rawRequest<{ loggedOutAll: boolean; redirectTo: string }>(
        "/tenant/auth/logout-all",
        { method: "POST", body: JSON.stringify({}), csrfRealm: "TENANT" },
      );
      this.invalidateCsrf("TENANT");
      return res;
    },
    reauthenticate: async (body: { password: string }) => {
      const res = await this.rawRequest<{ reauthenticated: boolean; csrfToken: string }>(
        "/tenant/auth/reauthenticate",
        { method: "POST", body: JSON.stringify(body), csrfRealm: "TENANT" },
      );
      this.setCsrfToken("TENANT", res.data.csrfToken);
      return res;
    },
    forgotPassword: (body: { email: string }) =>
      this.rawRequest<{ message: string }>("/tenant/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "TENANT",
      }),
    resetPassword: (
      body:
        | { token: string; newPassword: string; confirmPassword: string }
        | {
            mode: "required";
            challengeToken: string;
            newPassword: string;
            confirmPassword: string;
          },
    ) =>
      this.rawRequest<{ reset: boolean; redirectTo: string }>("/tenant/auth/reset-password", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "TENANT",
      }),
    changePassword: async (body: {
      currentPassword: string;
      newPassword: string;
      confirmPassword: string;
    }) => {
      const res = await this.rawRequest<{ changed: boolean; csrfToken: string }>(
        "/tenant/auth/change-password",
        { method: "POST", body: JSON.stringify(body), csrfRealm: "TENANT" },
      );
      this.setCsrfToken("TENANT", res.data.csrfToken);
      return res;
    },
    verifyInvitation: (body: { token: string }) =>
      this.rawRequest<InvitationVerificationResponse>("/tenant/auth/invitations/verify", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "TENANT",
      }),
    acceptInvitation: (body: {
      token: string;
      newPassword?: string;
      confirmPassword?: string;
      password?: string;
    }) =>
      this.rawRequest<AuthStepResponse>("/tenant/auth/invitations/accept", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "TENANT",
      }),
    mfaSetup: (body?: { challengeToken?: string }) =>
      this.rawRequest<MfaSetupChallengePayload>("/tenant/auth/mfa/setup", {
        method: "POST",
        body: JSON.stringify(body ?? {}),
        csrfRealm: "TENANT",
      }),
    mfaConfirm: async (body: { challengeToken?: string; code: string }) => {
      const res = await this.rawRequest<MfaConfirmResult>("/tenant/auth/mfa/confirm", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "TENANT",
      });
      this.invalidateCsrf("TENANT");
      return res;
    },
    mfaVerify: async (body: { challengeToken: string; code: string }) => {
      const res = await this.rawRequest<AuthStepResponse>("/tenant/auth/mfa/verify", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "TENANT",
      });
      this.invalidateCsrf("TENANT");
      return res;
    },
    mfaRecoveryVerify: async (body: { challengeToken: string; recoveryCode: string }) => {
      const res = await this.rawRequest<AuthStepResponse>("/tenant/auth/mfa/recovery/verify", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "TENANT",
      });
      this.invalidateCsrf("TENANT");
      return res;
    },
    mfaReplace: (body: { currentPassword: string }) =>
      this.rawRequest<MfaSetupChallengePayload>("/tenant/auth/mfa/replace", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "TENANT",
      }),
    mfaDisable: async (body: { currentPassword: string }) => {
      const res = await this.rawRequest<{ disabled: boolean; csrfToken: string }>(
        "/tenant/auth/mfa/disable",
        { method: "POST", body: JSON.stringify(body), csrfRealm: "TENANT" },
      );
      this.setCsrfToken("TENANT", res.data.csrfToken);
      return res;
    },
    mfaRegenerateRecovery: () =>
      this.rawRequest<{ recoveryCodes: string[]; recoveryCodesRemaining: number }>(
        "/tenant/auth/mfa/recovery/regenerate",
        { method: "POST", body: JSON.stringify({}), csrfRealm: "TENANT" },
      ),
    organizations: (challengeToken?: string) =>
      this.rawRequest<{ organizations: EligibleTenantOption[]; currentTenantId?: string }>(
        "/tenant/auth/organizations",
        challengeToken ? { extraHeaders: { "X-Auth-Challenge": challengeToken } } : undefined,
      ),
    selectOrganization: async (body: { challengeToken: string; tenantId: string }) => {
      const res = await this.rawRequest<AuthStepResponse>("/tenant/auth/select-organization", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "TENANT",
      });
      this.invalidateCsrf("TENANT");
      return res;
    },
    switchOrganization: async (body: { tenantId: string }) => {
      const res = await this.rawRequest<AuthStepResponse>("/tenant/auth/switch-organization", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "TENANT",
      });
      this.invalidateCsrf("TENANT");
      return res;
    },
    companies: (challengeToken?: string) =>
      this.rawRequest<{ companies: EligibleCompanyOption[]; activeCompanyId?: string | null }>(
        "/tenant/auth/companies",
        challengeToken ? { extraHeaders: { "X-Auth-Challenge": challengeToken } } : undefined,
      ),
    selectCompany: async (body: { challengeToken: string; companyId: string }) => {
      const res = await this.rawRequest<AuthStepResponse>("/tenant/auth/select-company", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "TENANT",
      });
      this.invalidateCsrf("TENANT");
      return res;
    },
    switchCompany: async (body: { companyId: string }) => {
      const res = await this.rawRequest<{
        switched: boolean;
        activeCompany: EligibleCompanyOption;
        csrfToken: string;
      }>("/tenant/auth/switch-company", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "TENANT",
      });
      this.setCsrfToken("TENANT", res.data.csrfToken);
      return res;
    },
    exchangeHandoff: async (body: { handoffToken: string }) => {
      const res = await this.rawRequest<AuthStepResponse>("/tenant/auth/handoff/exchange", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "TENANT",
      });
      this.invalidateCsrf("TENANT");
      return res;
    },
    listSessions: () =>
      this.rawRequest<{ sessions: SessionDeviceSummary[] }>("/tenant/auth/sessions"),
    revokeSession: (sessionId: string) =>
      this.rawRequest<{ revoked: boolean; revokedSelf: boolean }>(
        `/tenant/auth/sessions/${encodeURIComponent(sessionId)}`,
        { method: "DELETE", csrfRealm: "TENANT" },
      ),
    revokeOtherSessions: () =>
      this.rawRequest<{ revokedCount: number }>("/tenant/auth/sessions/revoke-others", {
        method: "POST",
        body: JSON.stringify({}),
        csrfRealm: "TENANT",
      }),
    loginHistory: (query?: { page?: number; pageSize?: number; outcome?: string }) => {
      const qs = new URLSearchParams();
      if (query?.page) qs.set("page", String(query.page));
      if (query?.pageSize) qs.set("pageSize", String(query.pageSize));
      if (query?.outcome && query.outcome !== "all") qs.set("outcome", query.outcome);
      const qStr = qs.toString();
      return this.rawRequest<PaginatedResult<LoginAttemptHistoryItem>>(
        `/tenant/auth/login-history${qStr ? `?${qStr}` : ""}`,
      );
    },
    securityEvents: (query?: { page?: number; pageSize?: number }) => {
      const qs = new URLSearchParams();
      if (query?.page) qs.set("page", String(query.page));
      if (query?.pageSize) qs.set("pageSize", String(query.pageSize));
      const qStr = qs.toString();
      return this.rawRequest<PaginatedResult<SecurityEventItem>>(
        `/tenant/auth/security-events${qStr ? `?${qStr}` : ""}`,
      );
    },
  };
}
