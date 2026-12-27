import type {
  ApiResponse,
  AuthStepResponse,
  AuthenticationRealm,
  AuthorizedPlantOption,
  BillingCycle,
  BrandingOverviewItem,
  ClientAdministratorItem,
  CsrfTokenResponse,
  DashboardTemplateCategory,
  DashboardWidgetDefinition,
  DashboardWidgetLayoutItem,
  DateRangePreset,
  DomainRegistryItem,
  DomainVerificationStatus,
  EligibleCompanyOption,
  EligibleTenantOption,
  EntitlementOverviewItem,
  EntitlementType,
  GlobalSearchResult,
  HealthLiveResponse,
  HealthReadyResponse,
  InvitationVerificationResponse,
  LoginAttemptHistoryItem,
  MfaConfirmResult,
  MfaSetupChallengePayload,
  ModuleAdoptionItem,
  ModuleRegistryOverviewItem,
  OperationalExportRecord,
  OperationalReportCatalogItem,
  OperationalReportPreview,
  OrganizationDetailResponse,
  OrganizationListItem,
  PaginatedResult,
  PlanCatalogItem,
  PlanDistributionItem,
  PlantivoErrorCode,
  PlatformAuditLogItem,
  PlatformBackgroundJobItem,
  PlatformDashboardSummaryResponse,
  PlatformDashboardTrendsResponse,
  PlatformMeResponse,
  PlatformNotificationItem,
  PlatformPermissionCode,
  PlatformRole,
  PlatformSecurityEventItem,
  PlatformSecuritySummaryResponse,
  PlatformSessionAdminItem,
  PlatformSettingHistoryItem,
  PlatformSettingsState,
  PlatformSystemHealthResponse,
  PlatformTeamMemberItem,
  ProvisionTenantRequest,
  ProvisionTenantResult,
  PublicBrandingResponse,
  QuickActionRegistryEntry,
  SecurityEventItem,
  SessionDeviceSummary,
  SubscriptionOverviewItem,
  SubscriptionStatus,
  SystemStatusResponse,
  TenantEntitlementsSummary,
  TenantMeResponse,
  TenantStatus,
  TenantUsageSummary,
  UsageOverviewItem,
  UsageResourceType,
  VerificationJobRequest,
  VerificationJobResponse,
  WorkspaceActivityItem,
  WorkspaceCalendarEventItem,
  WorkspaceCalendarEventType,
  WorkspaceDashboardLayoutResponse,
  WorkspaceDashboardRangePreset,
  WorkspaceDashboardSummaryResponse,
  WorkspaceFavoriteItem,
  WorkspaceModulesResponse,
  WorkspaceNavigationResponse,
  WorkspaceNoteColor,
  WorkspaceNotificationCategory,
  WorkspaceNotificationItem,
  WorkspaceOverviewResponse,
  WorkspacePersonalNoteItem,
  WorkspacePlantContextResponse,
  WorkspacePreferencesDto,
  WorkspaceProfileResponse,
  WorkspaceRecentPageItem,
  WorkspaceSearchResult,
  WorkspaceTaskAnalyticsResponse,
  WorkspaceTaskHistoryItem,
  WorkspaceTaskItem,
  WorkspaceTaskPriority,
  WorkspaceTaskStatus,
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

  private buildQs(params?: Record<string, string | number | boolean | undefined | null>): string {
    if (!params) return "";
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && String(v).trim() !== "") {
        qs.set(k, String(v));
      }
    }
    const str = qs.toString();
    return str ? `?${str}` : "";
  }

  // ============================================================================
  // PLANTIVO PLATFORM CONSOLE API (/api/v1/platform/*)
  // ============================================================================
  readonly platformConsole = {
    getDashboardSummary: (query?: { preset?: DateRangePreset; from?: string; to?: string }) =>
      this.rawRequest<PlatformDashboardSummaryResponse>(
        `/platform/dashboard/summary${this.buildQs(query)}`,
      ),
    getDashboardTrends: (query?: { preset?: DateRangePreset; from?: string; to?: string }) =>
      this.rawRequest<PlatformDashboardTrendsResponse>(
        `/platform/dashboard/trends${this.buildQs(query)}`,
      ),
    getPlanDistribution: () =>
      this.rawRequest<PlanDistributionItem[]>("/platform/dashboard/plan-distribution"),
    getModuleAdoption: () =>
      this.rawRequest<ModuleAdoptionItem[]>("/platform/dashboard/module-adoption"),
    getDashboardAlerts: () =>
      this.rawRequest<PlatformNotificationItem[]>("/platform/dashboard/alerts"),

    checkTenantAvailability: (query: {
      slug?: string;
      tenantCode?: string;
      subdomainSlug?: string;
    }) =>
      this.rawRequest<{
        slugAvailable: boolean;
        tenantCodeAvailable: boolean;
        subdomainAvailable: boolean;
        proposedHostname: string | null;
      }>(`/platform/tenants/check-availability${this.buildQs(query)}`),

    listOrganizations: (query?: {
      page?: number;
      pageSize?: number;
      search?: string;
      status?: TenantStatus | "";
      subscriptionStatus?: SubscriptionStatus | "";
      planCode?: string;
      industry?: string;
      domainStatus?: DomainVerificationStatus | "";
      usageThreshold?: "all" | "approaching" | "reached" | "over";
      createdFrom?: string;
      createdTo?: string;
      expiryBefore?: string;
      sortBy?: string;
      sortDir?: "asc" | "desc";
    }) =>
      this.rawRequest<PaginatedResult<OrganizationListItem>>(
        `/platform/tenants${this.buildQs(query)}`,
      ),

    provisionOrganization: (body: ProvisionTenantRequest) =>
      this.rawRequest<ProvisionTenantResult>("/platform/tenants/provision", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "PLATFORM",
      }),

    getOrganizationDetail: (tenantId: string) =>
      this.rawRequest<OrganizationDetailResponse>(
        `/platform/tenants/${encodeURIComponent(tenantId)}`,
      ),

    updateOrganization: (
      tenantId: string,
      body: {
        displayName: string;
        legalName?: string | null;
        industry: string;
        country?: string | null;
        defaultTimezone: string;
        defaultCurrency: string;
        defaultLanguage: string;
        primaryContactEmail?: string | null;
        primaryContactPhone?: string | null;
        expectedVersion: number;
      },
    ) =>
      this.rawRequest<OrganizationDetailResponse["organization"]>(
        `/platform/tenants/${encodeURIComponent(tenantId)}`,
        { method: "PATCH", body: JSON.stringify(body), csrfRealm: "PLATFORM" },
      ),

    suspendOrganization: (
      tenantId: string,
      body: {
        confirmOrganizationName: string;
        reason: string;
        referenceCode?: string;
        expectedVersion: number;
      },
    ) =>
      this.rawRequest<{
        tenantId: string;
        previousStatus: TenantStatus;
        newStatus: TenantStatus;
        newVersion: number;
        revokedSessionsCount: number;
      }>(`/platform/tenants/${encodeURIComponent(tenantId)}/suspend`, {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "PLATFORM",
      }),

    reactivateOrganization: (
      tenantId: string,
      body: { reason: string; targetStatus?: "ACTIVE" | "TRIAL"; expectedVersion: number },
    ) =>
      this.rawRequest<{
        tenantId: string;
        previousStatus: TenantStatus;
        newStatus: TenantStatus;
        newVersion: number;
        revokedSessionsCount: number;
      }>(`/platform/tenants/${encodeURIComponent(tenantId)}/reactivate`, {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "PLATFORM",
      }),

    archiveOrganization: (
      tenantId: string,
      body: { confirmOrganizationName: string; reason: string; expectedVersion: number },
    ) =>
      this.rawRequest<{
        tenantId: string;
        previousStatus: TenantStatus;
        newStatus: TenantStatus;
        newVersion: number;
        revokedSessionsCount: number;
      }>(`/platform/tenants/${encodeURIComponent(tenantId)}/archive`, {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "PLATFORM",
      }),

    // Client Administrators
    listClientAdministrators: (query?: {
      tenantId?: string;
      search?: string;
      invitationStatus?: string;
      membershipStatus?: string;
      page?: number;
      pageSize?: number;
    }) =>
      this.rawRequest<PaginatedResult<ClientAdministratorItem>>(
        `/platform/client-administrators${this.buildQs(query)}`,
      ),

    inviteClientAdministrator: (
      tenantId: string,
      body: {
        fullName: string;
        email: string;
        companyId: string;
        employeeCode: string;
        role?: "OWNER" | "ADMIN";
      },
    ) =>
      this.rawRequest<{ invitationId: string; userId: string; emailDispatched: boolean }>(
        `/platform/tenants/${encodeURIComponent(tenantId)}/administrators/invite`,
        { method: "POST", body: JSON.stringify(body), csrfRealm: "PLATFORM" },
      ),

    resendClientInvitation: (invitationId: string) =>
      this.rawRequest<{ invitationId: string; emailDispatched: boolean }>(
        `/platform/invitations/${encodeURIComponent(invitationId)}/resend`,
        { method: "POST", body: JSON.stringify({}), csrfRealm: "PLATFORM" },
      ),

    revokeClientInvitation: (invitationId: string, body?: { reason?: string }) =>
      this.rawRequest<{ invitationId: string; revoked: true }>(
        `/platform/invitations/${encodeURIComponent(invitationId)}/revoke`,
        { method: "POST", body: JSON.stringify(body ?? {}), csrfRealm: "PLATFORM" },
      ),

    setClientAdminStatus: (
      tenantId: string,
      membershipId: string,
      body: { status: "active" | "suspended"; reason: string },
    ) =>
      this.rawRequest<{ tenantMembershipId: string; previousStatus: string; newStatus: string }>(
        `/platform/tenants/${encodeURIComponent(tenantId)}/administrators/${encodeURIComponent(membershipId)}/status`,
        { method: "POST", body: JSON.stringify(body), csrfRealm: "PLATFORM" },
      ),

    // Subscriptions & Plans
    listSubscriptions: (query?: {
      status?: string;
      expiringWithinDays?: number;
      search?: string;
      page?: number;
      pageSize?: number;
    }) =>
      this.rawRequest<PaginatedResult<SubscriptionOverviewItem>>(
        `/platform/subscriptions${this.buildQs(query)}`,
      ),

    getSubscriptionDetail: (subscriptionId: string) =>
      this.rawRequest<{
        subscription: SubscriptionOverviewItem;
        history: Array<{
          subscriptionId: string;
          planCode: string;
          planName: string;
          planVersion: number;
          subscriptionStatus: SubscriptionStatus;
          startsAt: string;
          currentPeriodStart: string;
          currentPeriodEnd: string;
          createdAt: string;
        }>;
      }>(`/platform/subscriptions/${encodeURIComponent(subscriptionId)}`),

    listPlans: () => this.rawRequest<PlanCatalogItem[]>("/platform/plans"),

    assignSubscription: (
      tenantId: string,
      body: {
        planVersionId: string;
        subscriptionStatus?: "TRIALING" | "ACTIVE" | "PAST_DUE" | "GRACE_PERIOD";
        billingCycle?: BillingCycle;
        startsAt?: string;
        trialEndsAt?: string | null;
        periodEnd: string;
        reason: string;
      },
    ) =>
      this.rawRequest<{
        subscriptionId: string;
        previousPlanCode: string | null;
        newPlanCode: string;
        newPlanVersion: number;
        subscriptionStatus: SubscriptionStatus;
      }>(`/platform/tenants/${encodeURIComponent(tenantId)}/subscription/assign`, {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "PLATFORM",
      }),

    // Modules & Entitlements
    listModules: () => this.rawRequest<ModuleRegistryOverviewItem[]>("/platform/modules"),

    getModuleDetail: (moduleId: string) =>
      this.rawRequest<{
        module: ModuleRegistryOverviewItem;
        tenantOverrides: EntitlementOverviewItem[];
      }>(`/platform/modules/${encodeURIComponent(moduleId)}`),

    listEntitlements: (query?: { tenantId?: string; moduleId?: string }) =>
      this.rawRequest<EntitlementOverviewItem[]>(`/platform/entitlements${this.buildQs(query)}`),

    upsertEntitlement: (
      tenantId: string,
      body: {
        moduleId: string;
        entitlementType: EntitlementType;
        effectiveFrom?: string;
        effectiveUntil?: string | null;
        reason: string;
        enableMissingDependencies?: boolean;
      },
    ) =>
      this.rawRequest<{
        entitlementId: string;
        moduleCode: string;
        entitlementType: EntitlementType;
        enabledDependencies: string[];
      }>(`/platform/tenants/${encodeURIComponent(tenantId)}/entitlements`, {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "PLATFORM",
      }),

    patchEntitlement: (
      entitlementId: string,
      body: {
        entitlementType?: EntitlementType;
        effectiveUntil?: string | null;
        reason: string;
      },
    ) =>
      this.rawRequest<{
        entitlementId: string;
        moduleCode: string;
        entitlementType: EntitlementType;
      }>(`/platform/entitlements/${encodeURIComponent(entitlementId)}`, {
        method: "PATCH",
        body: JSON.stringify(body),
        csrfRealm: "PLATFORM",
      }),

    revokeEntitlement: (tenantId: string, entitlementId: string, reason: string) =>
      this.rawRequest<{ entitlementId: string; restoredPlanDefault: boolean }>(
        `/platform/tenants/${encodeURIComponent(tenantId)}/entitlements/${encodeURIComponent(entitlementId)}`,
        { method: "DELETE", body: JSON.stringify({ reason }), csrfRealm: "PLATFORM" },
      ),

    // Usage & Limits
    listUsage: (query?: {
      tenantId?: string;
      resourceType?: UsageResourceType | "";
      status?: string;
      unlimitedFilter?: "all" | "unlimited" | "limited";
    }) =>
      this.rawRequest<{
        items: UsageOverviewItem[];
        summary: {
          totalTrackedMetrics: number;
          approachingLimitCount: number;
          limitReachedCount: number;
          overLimitCount: number;
          unlimitedCount: number;
        };
      }>(`/platform/usage${this.buildQs(query)}`),

    updateUsageLimit: (
      tenantId: string,
      resourceType: UsageResourceType,
      body: { isUnlimited: boolean; limitValue: number | null; reason: string },
    ) =>
      this.rawRequest<UsageOverviewItem>(
        `/platform/tenants/${encodeURIComponent(tenantId)}/usage-limits/${encodeURIComponent(resourceType)}`,
        { method: "PUT", body: JSON.stringify(body), csrfRealm: "PLATFORM" },
      ),

    // Domains & Branding
    listDomains: (query?: {
      tenantId?: string;
      verificationStatus?: DomainVerificationStatus | "";
      domainType?: "SUBDOMAIN" | "CUSTOM_DOMAIN" | "";
      search?: string;
    }) => this.rawRequest<DomainRegistryItem[]>(`/platform/domains${this.buildQs(query)}`),

    getDomainDetail: (domainId: string) =>
      this.rawRequest<DomainRegistryItem>(`/platform/domains/${encodeURIComponent(domainId)}`),

    registerDomain: (
      tenantId: string,
      body: {
        domainType: "SUBDOMAIN" | "CUSTOM_DOMAIN";
        subdomainSlug?: string;
        hostname?: string;
        isPrimary?: boolean;
      },
    ) =>
      this.rawRequest<DomainRegistryItem>(
        `/platform/tenants/${encodeURIComponent(tenantId)}/domains`,
        { method: "POST", body: JSON.stringify(body), csrfRealm: "PLATFORM" },
      ),

    setPrimaryDomain: (tenantId: string, domainId: string) =>
      this.rawRequest<DomainRegistryItem>(
        `/platform/tenants/${encodeURIComponent(tenantId)}/domains/${encodeURIComponent(domainId)}/primary`,
        { method: "POST", body: JSON.stringify({}), csrfRealm: "PLATFORM" },
      ),

    removePendingDomain: (tenantId: string, domainId: string) =>
      this.rawRequest<{ domainId: string; removed: boolean }>(
        `/platform/tenants/${encodeURIComponent(tenantId)}/domains/${encodeURIComponent(domainId)}`,
        { method: "DELETE", body: JSON.stringify({}), csrfRealm: "PLATFORM" },
      ),

    listBranding: (tenantId?: string) =>
      this.rawRequest<BrandingOverviewItem[]>(
        `/platform/branding${this.buildQs(tenantId ? { tenantId } : undefined)}`,
      ),

    // Platform Team
    listTeam: () => this.rawRequest<PlatformTeamMemberItem[]>("/platform/team"),
    getTeamPermissions: () =>
      this.rawRequest<Record<PlatformRole, PlatformPermissionCode[]>>("/platform/team/permissions"),
    getTeamMember: (membershipId: string) =>
      this.rawRequest<PlatformTeamMemberItem>(`/platform/team/${encodeURIComponent(membershipId)}`),
    inviteTeamMember: (body: { fullName: string; email: string; platformRole: PlatformRole }) =>
      this.rawRequest<{
        membershipId: string;
        userId: string;
        invitationId: string;
        emailDispatched: boolean;
      }>("/platform/team/invite", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "PLATFORM",
      }),
    updateTeamRole: (membershipId: string, body: { platformRole: PlatformRole; reason: string }) =>
      this.rawRequest<{
        membershipId: string;
        previousRole: PlatformRole;
        newRole: PlatformRole;
      }>(`/platform/team/${encodeURIComponent(membershipId)}/role`, {
        method: "PATCH",
        body: JSON.stringify(body),
        csrfRealm: "PLATFORM",
      }),
    setTeamMemberStatus: (
      membershipId: string,
      body: { status: "active" | "suspended"; reason: string },
    ) =>
      this.rawRequest<{
        membershipId: string;
        previousStatus: string;
        newStatus: string;
      }>(`/platform/team/${encodeURIComponent(membershipId)}/status`, {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "PLATFORM",
      }),
    revokeTeamMemberSessions: (membershipId: string) =>
      this.rawRequest<{ membershipId: string; revokedCount: number }>(
        `/platform/team/${encodeURIComponent(membershipId)}/revoke-sessions`,
        { method: "POST", body: JSON.stringify({}), csrfRealm: "PLATFORM" },
      ),
    resendTeamInvitation: (invitationId: string) =>
      this.rawRequest<{ invitationId: string; emailDispatched: boolean }>(
        `/platform/team/invitations/${encodeURIComponent(invitationId)}/resend`,
        { method: "POST", body: JSON.stringify({}), csrfRealm: "PLATFORM" },
      ),
    revokeTeamInvitation: (invitationId: string) =>
      this.rawRequest<{ invitationId: string; revoked: boolean }>(
        `/platform/team/invitations/${encodeURIComponent(invitationId)}/revoke`,
        { method: "POST", body: JSON.stringify({}), csrfRealm: "PLATFORM" },
      ),

    // Notifications & Search
    listNotifications: (query?: {
      category?: string;
      severity?: string;
      unreadOnly?: boolean;
      page?: number;
      pageSize?: number;
    }) =>
      this.rawRequest<PaginatedResult<PlatformNotificationItem>>(
        `/platform/notifications${this.buildQs(query)}`,
      ),
    getUnreadNotificationCount: () =>
      this.rawRequest<{ unreadCount: number }>("/platform/notifications/unread-count"),
    markNotificationRead: (notificationId: string) =>
      this.rawRequest<{ notificationId: string; readAt: string }>(
        `/platform/notifications/${encodeURIComponent(notificationId)}/read`,
        { method: "POST", body: JSON.stringify({}), csrfRealm: "PLATFORM" },
      ),
    markAllNotificationsRead: () =>
      this.rawRequest<{ markedCount: number }>("/platform/notifications/read-all", {
        method: "POST",
        body: JSON.stringify({}),
        csrfRealm: "PLATFORM",
      }),
    search: (q: string) =>
      this.rawRequest<GlobalSearchResult>(`/platform/search${this.buildQs({ q })}`),

    // Security, Sessions & Audit Logs
    getSecuritySummary: () =>
      this.rawRequest<PlatformSecuritySummaryResponse>("/platform/security/summary"),
    listSecurityEvents: (query?: {
      eventType?: string;
      severity?: string;
      actorId?: string;
      from?: string;
      to?: string;
      page?: number;
      pageSize?: number;
    }) =>
      this.rawRequest<PaginatedResult<PlatformSecurityEventItem>>(
        `/platform/security/events${this.buildQs(query)}`,
      ),
    listAllSessions: () =>
      this.rawRequest<PlatformSessionAdminItem[]>("/platform/security/sessions"),
    revokeAdminSession: (sessionId: string) =>
      this.rawRequest<{ sessionId: string; revoked: boolean }>(
        `/platform/security/sessions/${encodeURIComponent(sessionId)}/revoke`,
        { method: "POST", body: JSON.stringify({}), csrfRealm: "PLATFORM" },
      ),
    listAuditLogs: (query?: {
      tenantId?: string;
      actorId?: string;
      action?: string;
      outcome?: "success" | "denied" | "failure" | "";
      from?: string;
      to?: string;
      page?: number;
      pageSize?: number;
    }) =>
      this.rawRequest<PaginatedResult<PlatformAuditLogItem>>(
        `/platform/audit-logs${this.buildQs(query)}`,
      ),
    getAuditLogDetail: (eventId: string) =>
      this.rawRequest<PlatformAuditLogItem>(`/platform/audit-logs/${encodeURIComponent(eventId)}`),
    buildAuditExportUrl: (query?: {
      tenantId?: string;
      action?: string;
      from?: string;
      to?: string;
    }) => `${this.baseUrl}/platform/audit-logs/export${this.buildQs(query)}`,

    // System Health, Jobs & Settings
    getSystemHealth: () => this.rawRequest<PlatformSystemHealthResponse>("/platform/system/health"),
    listBackgroundJobs: (query?: {
      queueName?: string;
      status?: string;
      tenantId?: string;
      limit?: number;
    }) =>
      this.rawRequest<PlatformBackgroundJobItem[]>(`/platform/system/jobs${this.buildQs(query)}`),
    getBackgroundJobDetail: (jobId: string) =>
      this.rawRequest<PlatformBackgroundJobItem>(
        `/platform/system/jobs/${encodeURIComponent(jobId)}`,
      ),
    retryBackgroundJob: (
      jobId: string,
      body: { queueName: "tenant-verification" | "platform-notifications"; reason: string },
    ) =>
      this.rawRequest<{ jobId: string; queueName: string; newState: string }>(
        `/platform/system/jobs/${encodeURIComponent(jobId)}/retry`,
        { method: "POST", body: JSON.stringify(body), csrfRealm: "PLATFORM" },
      ),
    getSettings: () => this.rawRequest<PlatformSettingsState>("/platform/settings"),
    updateSettings: (body: {
      general?: PlatformSettingsState["general"];
      organizationDefaults?: PlatformSettingsState["organizationDefaults"];
      notifications?: PlatformSettingsState["notifications"];
      reason: string;
    }) =>
      this.rawRequest<PlatformSettingsState>("/platform/settings", {
        method: "PATCH",
        body: JSON.stringify(body),
        csrfRealm: "PLATFORM",
      }),
    listSettingsHistory: (query?: { settingKey?: string; page?: number; pageSize?: number }) =>
      this.rawRequest<PaginatedResult<PlatformSettingHistoryItem>>(
        `/platform/settings/history${this.buildQs(query)}`,
      ),

    // Operational Reports & Exports
    listReports: () => this.rawRequest<OperationalReportCatalogItem[]>("/platform/reports"),
    previewReport: (
      reportCode: OperationalReportCatalogItem["reportCode"],
      query?: { tenantId?: string; status?: string; from?: string; to?: string },
    ) =>
      this.rawRequest<OperationalReportPreview>(
        `/platform/reports/${encodeURIComponent(reportCode)}/preview${this.buildQs(query)}`,
      ),
    exportReport: (
      reportCode: OperationalReportCatalogItem["reportCode"],
      body: {
        format: "csv" | "xlsx";
        tenantId?: string;
        status?: string;
        from?: string;
        to?: string;
      },
    ) =>
      this.rawRequest<OperationalExportRecord>(
        `/platform/reports/${encodeURIComponent(reportCode)}/export`,
        { method: "POST", body: JSON.stringify(body), csrfRealm: "PLATFORM" },
      ),
    buildExportDownloadUrl: (exportId: string) =>
      `${this.baseUrl}/platform/exports/${encodeURIComponent(exportId)}/download`,
  };

  readonly workspace = {
    getOverview: () => this.rawRequest<WorkspaceOverviewResponse>("/tenant/workspace"),
    getNavigation: () =>
      this.rawRequest<WorkspaceNavigationResponse>("/tenant/workspace/navigation"),
    getModules: () => this.rawRequest<WorkspaceModulesResponse>("/tenant/workspace/modules"),
    getQuickActions: () =>
      this.rawRequest<QuickActionRegistryEntry[]>("/tenant/workspace/quick-actions"),
    getPlantContext: () =>
      this.rawRequest<WorkspacePlantContextResponse>("/tenant/workspace/plants"),
    selectPlant: (body: { plantId: string | null; expectedCompanyId?: string }) =>
      this.rawRequest<{ activePlant: AuthorizedPlantOption | null; activePlantId: string | null }>(
        "/tenant/workspace/select-plant",
        { method: "POST", body: JSON.stringify(body), csrfRealm: "TENANT" },
      ),

    getDashboardSummary: (query?: {
      preset?: WorkspaceDashboardRangePreset;
      from?: string;
      to?: string;
    }) =>
      this.rawRequest<WorkspaceDashboardSummaryResponse>(
        `/tenant/dashboard/summary${this.buildQs(query)}`,
      ),
    getDashboardWidgets: () =>
      this.rawRequest<DashboardWidgetDefinition[]>("/tenant/dashboard/widgets"),
    getDashboardLayout: () =>
      this.rawRequest<WorkspaceDashboardLayoutResponse>("/tenant/dashboard/layout"),
    saveDashboardLayout: (body: {
      templateKey: DashboardTemplateCategory;
      widgets: DashboardWidgetLayoutItem[];
      expectedVersion?: number;
    }) =>
      this.rawRequest<WorkspaceDashboardLayoutResponse>("/tenant/dashboard/layout", {
        method: "PUT",
        body: JSON.stringify(body),
        csrfRealm: "TENANT",
      }),
    resetDashboardLayout: () =>
      this.rawRequest<WorkspaceDashboardLayoutResponse>("/tenant/dashboard/layout/reset", {
        method: "POST",
        body: JSON.stringify({}),
        csrfRealm: "TENANT",
      }),
    getTaskAnalytics: (query?: {
      preset?: WorkspaceDashboardRangePreset;
      from?: string;
      to?: string;
    }) =>
      this.rawRequest<WorkspaceTaskAnalyticsResponse>(
        `/tenant/dashboard/task-analytics${this.buildQs(query)}`,
      ),

    listTasks: (query?: {
      status?: "ALL" | "OPEN" | WorkspaceTaskStatus;
      priority?: "ALL" | WorkspaceTaskPriority;
      viewFilter?: "all" | "today" | "upcoming" | "overdue" | "completed";
      includeArchived?: boolean;
      search?: string;
      sortBy?: "dueDate" | "priority" | "updatedAt" | "createdAt" | "title";
      sortOrder?: "asc" | "desc";
      page?: number;
      pageSize?: number;
    }) =>
      this.rawRequest<PaginatedResult<WorkspaceTaskItem>>(`/tenant/tasks${this.buildQs(query)}`),
    createTask: (body: {
      title: string;
      description?: string | null;
      priority?: WorkspaceTaskPriority;
      status?: "TODO" | "IN_PROGRESS";
      category?: string;
      labels?: string[];
      plantId?: string | null;
      startDate?: string | null;
      dueDate?: string | null;
      dueAt?: string | null;
      reminderAt?: string | null;
      expectedCompanyId?: string;
    }) =>
      this.rawRequest<WorkspaceTaskItem>("/tenant/tasks", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "TENANT",
      }),
    getTask: (taskId: string) =>
      this.rawRequest<WorkspaceTaskItem>(`/tenant/tasks/${encodeURIComponent(taskId)}`),
    updateTask: (
      taskId: string,
      body: {
        title?: string;
        description?: string | null;
        priority?: WorkspaceTaskPriority;
        status?: WorkspaceTaskStatus;
        category?: string;
        labels?: string[];
        plantId?: string | null;
        startDate?: string | null;
        dueDate?: string | null;
        dueAt?: string | null;
        reminderAt?: string | null;
        expectedVersion: number;
      },
    ) =>
      this.rawRequest<WorkspaceTaskItem>(`/tenant/tasks/${encodeURIComponent(taskId)}`, {
        method: "PATCH",
        body: JSON.stringify(body),
        csrfRealm: "TENANT",
      }),
    completeTask: (taskId: string, expectedVersion?: number) =>
      this.rawRequest<WorkspaceTaskItem>(`/tenant/tasks/${encodeURIComponent(taskId)}/complete`, {
        method: "POST",
        body: JSON.stringify(expectedVersion !== undefined ? { expectedVersion } : {}),
        csrfRealm: "TENANT",
      }),
    reopenTask: (taskId: string, expectedVersion?: number) =>
      this.rawRequest<WorkspaceTaskItem>(`/tenant/tasks/${encodeURIComponent(taskId)}/reopen`, {
        method: "POST",
        body: JSON.stringify(expectedVersion !== undefined ? { expectedVersion } : {}),
        csrfRealm: "TENANT",
      }),
    cancelTask: (taskId: string, expectedVersion?: number) =>
      this.rawRequest<WorkspaceTaskItem>(`/tenant/tasks/${encodeURIComponent(taskId)}/cancel`, {
        method: "POST",
        body: JSON.stringify(expectedVersion !== undefined ? { expectedVersion } : {}),
        csrfRealm: "TENANT",
      }),
    archiveTask: (taskId: string, expectedVersion?: number) =>
      this.rawRequest<WorkspaceTaskItem>(`/tenant/tasks/${encodeURIComponent(taskId)}/archive`, {
        method: "POST",
        body: JSON.stringify(expectedVersion !== undefined ? { expectedVersion } : {}),
        csrfRealm: "TENANT",
      }),
    getTaskHistory: (taskId: string) =>
      this.rawRequest<WorkspaceTaskHistoryItem[]>(
        `/tenant/tasks/${encodeURIComponent(taskId)}/history`,
      ),

    listCalendarEvents: (query?: { from?: string; to?: string; includeCancelled?: boolean }) =>
      this.rawRequest<WorkspaceCalendarEventItem[]>(
        `/tenant/calendar/events${this.buildQs(query)}`,
      ),
    createCalendarEvent: (body: {
      title: string;
      description?: string | null;
      eventType?: WorkspaceCalendarEventType;
      allDay?: boolean;
      startsAt?: string | null;
      endsAt?: string | null;
      startDate?: string | null;
      endDate?: string | null;
      timezone?: string;
      location?: string | null;
      color?: string;
      plantId?: string | null;
      reminderAt?: string | null;
      expectedCompanyId?: string;
    }) =>
      this.rawRequest<WorkspaceCalendarEventItem>("/tenant/calendar/events", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "TENANT",
      }),
    getCalendarEvent: (eventId: string) =>
      this.rawRequest<WorkspaceCalendarEventItem>(
        `/tenant/calendar/events/${encodeURIComponent(eventId)}`,
      ),
    updateCalendarEvent: (
      eventId: string,
      body: {
        title?: string;
        description?: string | null;
        eventType?: WorkspaceCalendarEventType;
        allDay?: boolean;
        startsAt?: string | null;
        endsAt?: string | null;
        startDate?: string | null;
        endDate?: string | null;
        timezone?: string;
        location?: string | null;
        color?: string;
        plantId?: string | null;
        reminderAt?: string | null;
        expectedVersion: number;
      },
    ) =>
      this.rawRequest<WorkspaceCalendarEventItem>(
        `/tenant/calendar/events/${encodeURIComponent(eventId)}`,
        { method: "PATCH", body: JSON.stringify(body), csrfRealm: "TENANT" },
      ),
    cancelCalendarEvent: (eventId: string, expectedVersion?: number) =>
      this.rawRequest<WorkspaceCalendarEventItem>(
        `/tenant/calendar/events/${encodeURIComponent(eventId)}/cancel`,
        {
          method: "POST",
          body: JSON.stringify(expectedVersion !== undefined ? { expectedVersion } : {}),
          csrfRealm: "TENANT",
        },
      ),

    listNotes: (query?: { search?: string; includeArchived?: boolean }) =>
      this.rawRequest<WorkspacePersonalNoteItem[]>(`/tenant/workspace/notes${this.buildQs(query)}`),
    createNote: (body: {
      title: string;
      content?: string;
      colorLabel?: WorkspaceNoteColor;
      pinned?: boolean;
      expectedCompanyId?: string;
    }) =>
      this.rawRequest<WorkspacePersonalNoteItem>("/tenant/workspace/notes", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "TENANT",
      }),
    getNote: (noteId: string) =>
      this.rawRequest<WorkspacePersonalNoteItem>(
        `/tenant/workspace/notes/${encodeURIComponent(noteId)}`,
      ),
    updateNote: (
      noteId: string,
      body: {
        title?: string;
        content?: string;
        colorLabel?: WorkspaceNoteColor;
        pinned?: boolean;
        expectedVersion: number;
      },
    ) =>
      this.rawRequest<WorkspacePersonalNoteItem>(
        `/tenant/workspace/notes/${encodeURIComponent(noteId)}`,
        { method: "PATCH", body: JSON.stringify(body), csrfRealm: "TENANT" },
      ),
    archiveNote: (noteId: string, expectedVersion?: number) =>
      this.rawRequest<WorkspacePersonalNoteItem>(
        `/tenant/workspace/notes/${encodeURIComponent(noteId)}/archive`,
        {
          method: "POST",
          body: JSON.stringify(expectedVersion !== undefined ? { expectedVersion } : {}),
          csrfRealm: "TENANT",
        },
      ),

    listFavorites: () => this.rawRequest<WorkspaceFavoriteItem[]>("/tenant/workspace/favorites"),
    addFavorite: (body: { navigationKey: string; pinned?: boolean }) =>
      this.rawRequest<WorkspaceFavoriteItem>("/tenant/workspace/favorites", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "TENANT",
      }),
    removeFavorite: (favoriteId: string) =>
      this.rawRequest<{ removed: boolean }>(
        `/tenant/workspace/favorites/${encodeURIComponent(favoriteId)}`,
        { method: "DELETE", csrfRealm: "TENANT" },
      ),
    reorderFavorites: (orderedFavoriteIds: string[]) =>
      this.rawRequest<WorkspaceFavoriteItem[]>("/tenant/workspace/favorites/order", {
        method: "PUT",
        body: JSON.stringify({ orderedFavoriteIds }),
        csrfRealm: "TENANT",
      }),

    listRecentPages: () =>
      this.rawRequest<WorkspaceRecentPageItem[]>("/tenant/workspace/recent-pages"),
    trackRecentPage: (navigationKey: string) =>
      this.rawRequest<{ tracked: boolean }>("/tenant/workspace/recent-pages", {
        method: "POST",
        body: JSON.stringify({ navigationKey }),
        csrfRealm: "TENANT",
      }),
    clearRecentPages: () =>
      this.rawRequest<{ cleared: boolean }>("/tenant/workspace/recent-pages", {
        method: "DELETE",
        csrfRealm: "TENANT",
      }),

    listNotifications: (query?: {
      category?: "ALL" | WorkspaceNotificationCategory;
      readStatus?: "all" | "unread" | "read";
      page?: number;
      pageSize?: number;
    }) =>
      this.rawRequest<PaginatedResult<WorkspaceNotificationItem>>(
        `/tenant/notifications${this.buildQs(query)}`,
      ),
    getUnreadNotificationCount: () =>
      this.rawRequest<{ unreadCount: number }>("/tenant/notifications/unread-count"),
    markNotificationRead: (notificationId: string) =>
      this.rawRequest<WorkspaceNotificationItem>(
        `/tenant/notifications/${encodeURIComponent(notificationId)}/read`,
        { method: "PATCH", body: JSON.stringify({}), csrfRealm: "TENANT" },
      ),
    markAllNotificationsRead: () =>
      this.rawRequest<{ markedCount: number }>("/tenant/notifications/read-all", {
        method: "POST",
        body: JSON.stringify({}),
        csrfRealm: "TENANT",
      }),

    search: (q: string, limit = 8) =>
      this.rawRequest<WorkspaceSearchResult>(
        `/tenant/workspace/search${this.buildQs({ q, limit })}`,
      ),

    getProfile: () => this.rawRequest<WorkspaceProfileResponse>("/tenant/profile"),
    updateProfile: (body: { preferredDisplayName: string | null }) =>
      this.rawRequest<WorkspaceProfileResponse>("/tenant/profile", {
        method: "PATCH",
        body: JSON.stringify(body),
        csrfRealm: "TENANT",
      }),
    uploadProfilePhoto: (body: {
      fileName: string;
      contentType: "image/png" | "image/jpeg" | "image/webp";
      base64Data: string;
    }) =>
      this.rawRequest<WorkspaceProfileResponse>("/tenant/profile/photo", {
        method: "POST",
        body: JSON.stringify(body),
        csrfRealm: "TENANT",
      }),
    deleteProfilePhoto: () =>
      this.rawRequest<WorkspaceProfileResponse>("/tenant/profile/photo", {
        method: "DELETE",
        csrfRealm: "TENANT",
      }),

    getPreferences: () => this.rawRequest<WorkspacePreferencesDto>("/tenant/preferences"),
    updatePreferences: (body: Partial<WorkspacePreferencesDto> & { expectedVersion?: number }) =>
      this.rawRequest<WorkspacePreferencesDto>("/tenant/preferences", {
        method: "PUT",
        body: JSON.stringify(body),
        csrfRealm: "TENANT",
      }),
    resetPreferences: () =>
      this.rawRequest<WorkspacePreferencesDto>("/tenant/preferences/reset", {
        method: "POST",
        body: JSON.stringify({}),
        csrfRealm: "TENANT",
      }),

    listActivity: (query?: {
      type?: "ALL" | "AUTH" | "TASK" | "CALENDAR" | "NOTES" | "PROFILE" | "CONTEXT";
      from?: string;
      to?: string;
      page?: number;
      pageSize?: number;
    }) =>
      this.rawRequest<PaginatedResult<WorkspaceActivityItem>>(
        `/tenant/activity${this.buildQs(query)}`,
      ),
  };
}
