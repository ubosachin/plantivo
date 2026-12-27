"use client";

import { ApiClientError } from "@plantivo/api-client";
import type {
  DateRangePreset,
  DomainVerificationStatus,
  OperationalReportCatalogItem,
  PlatformMeResponse,
  PlatformPermissionCode,
  ProvisionTenantRequest,
  SubscriptionStatus,
  TenantStatus,
  UsageResourceType,
} from "@plantivo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getPlatformApiClient, usePlatformAuth } from "./use-platform-auth";

export function hasPermission(
  me: PlatformMeResponse | null | undefined,
  permission: PlatformPermissionCode,
): boolean {
  if (!me) return false;
  return Array.isArray(me.permissions) && me.permissions.includes(permission);
}

export function isReauthRequiredError(error: unknown): boolean {
  return error instanceof ApiClientError && error.code === "REAUTHENTICATION_REQUIRED";
}

export function formatApiErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiClientError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export function useDashboardSummary(query: {
  preset: DateRangePreset;
  from?: string | undefined;
  to?: string | undefined;
}) {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "dashboard", "summary", query.preset, query.from ?? "", query.to ?? ""],
    enabled: hasPermission(me, "platform.dashboard.read"),
    queryFn: async () =>
      (
        await api.platformConsole.getDashboardSummary({
          preset: query.preset,
          ...(query.from ? { from: query.from } : {}),
          ...(query.to ? { to: query.to } : {}),
        })
      ).data,
  });
}

export function useDashboardTrends(query: {
  preset: DateRangePreset;
  from?: string | undefined;
  to?: string | undefined;
}) {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "dashboard", "trends", query.preset, query.from ?? "", query.to ?? ""],
    enabled: hasPermission(me, "platform.dashboard.read"),
    queryFn: async () =>
      (
        await api.platformConsole.getDashboardTrends({
          preset: query.preset,
          ...(query.from ? { from: query.from } : {}),
          ...(query.to ? { to: query.to } : {}),
        })
      ).data,
  });
}

export function usePlanDistribution() {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "dashboard", "plan-distribution"],
    enabled: hasPermission(me, "platform.subscriptions.read"),
    queryFn: async () => (await api.platformConsole.getPlanDistribution()).data,
  });
}

export function useModuleAdoption() {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "dashboard", "module-adoption"],
    enabled: hasPermission(me, "platform.modules.read"),
    queryFn: async () => (await api.platformConsole.getModuleAdoption()).data,
  });
}

export function useOrganizations(query: {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: TenantStatus | "";
  subscriptionStatus?: SubscriptionStatus | "";
  planCode?: string;
  industry?: string;
  domainStatus?: DomainVerificationStatus | "";
  usageThreshold?: "all" | "approaching" | "reached" | "over";
  sortBy?: string;
  sortDir?: "asc" | "desc";
}) {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "tenants", query],
    enabled: hasPermission(me, "platform.tenants.read"),
    queryFn: async () => (await api.platformConsole.listOrganizations(query)).data,
  });
}

export function useOrganizationDetail(tenantId: string) {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "tenant-detail", tenantId],
    enabled: Boolean(tenantId) && hasPermission(me, "platform.tenants.read"),
    queryFn: async () => (await api.platformConsole.getOrganizationDetail(tenantId)).data,
  });
}

export function useProvisionTenant() {
  const api = getPlatformApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: ProvisionTenantRequest) =>
      (await api.platformConsole.provisionOrganization(input)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["console"] });
    },
  });
}

export function useUpdateOrganization(tenantId: string) {
  const api = getPlatformApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (
      body: Parameters<typeof api.platformConsole.updateOrganization>[1],
    ) => (await api.platformConsole.updateOrganization(tenantId, body)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["console", "tenant-detail", tenantId] });
      void qc.invalidateQueries({ queryKey: ["console", "tenants"] });
      void qc.invalidateQueries({ queryKey: ["console", "dashboard"] });
    },
  });
}

export function useTenantLifecycleActions(tenantId: string) {
  const api = getPlatformApiClient();
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["console", "tenant-detail", tenantId] });
    void qc.invalidateQueries({ queryKey: ["console", "tenants"] });
    void qc.invalidateQueries({ queryKey: ["console", "dashboard"] });
    void qc.invalidateQueries({ queryKey: ["console", "notifications"] });
  };
  return {
    suspendMutation: useMutation({
      mutationFn: async (body: Parameters<typeof api.platformConsole.suspendOrganization>[1]) =>
        (await api.platformConsole.suspendOrganization(tenantId, body)).data,
      onSuccess: invalidate,
    }),
    reactivateMutation: useMutation({
      mutationFn: async (body: Parameters<typeof api.platformConsole.reactivateOrganization>[1]) =>
        (await api.platformConsole.reactivateOrganization(tenantId, body)).data,
      onSuccess: invalidate,
    }),
    archiveMutation: useMutation({
      mutationFn: async (body: Parameters<typeof api.platformConsole.archiveOrganization>[1]) =>
        (await api.platformConsole.archiveOrganization(tenantId, body)).data,
      onSuccess: invalidate,
    }),
  };
}

export function useClientAdministrators(query?: {
  tenantId?: string;
  search?: string;
  invitationStatus?: string;
  membershipStatus?: string;
  page?: number;
  pageSize?: number;
}) {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "client-admins", query ?? {}],
    enabled: hasPermission(me, "platform.tenant_admins.read"),
    queryFn: async () => (await api.platformConsole.listClientAdministrators(query)).data,
  });
}

export function useClientAdminMutations() {
  const api = getPlatformApiClient();
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["console", "client-admins"] });
    void qc.invalidateQueries({ queryKey: ["console", "tenant-detail"] });
    void qc.invalidateQueries({ queryKey: ["console", "dashboard"] });
  };
  return {
    inviteMutation: useMutation({
      mutationFn: async (params: {
        tenantId: string;
        fullName: string;
        email: string;
        companyId: string;
        employeeCode: string;
        role?: "OWNER" | "ADMIN";
      }) => (await api.platformConsole.inviteClientAdministrator(params.tenantId, params)).data,
      onSuccess: invalidate,
    }),
    resendMutation: useMutation({
      mutationFn: async (invitationId: string) =>
        (await api.platformConsole.resendClientInvitation(invitationId)).data,
      onSuccess: invalidate,
    }),
    revokeMutation: useMutation({
      mutationFn: async (params: { invitationId: string; reason?: string }) =>
        (
          await api.platformConsole.revokeClientInvitation(params.invitationId, {
            ...(params.reason ? { reason: params.reason } : {}),
          })
        ).data,
      onSuccess: invalidate,
    }),
    toggleStatusMutation: useMutation({
      mutationFn: async (params: {
        tenantId: string;
        membershipId: string;
        status: "active" | "suspended";
        reason: string;
      }) =>
        (
          await api.platformConsole.setClientAdminStatus(params.tenantId, params.membershipId, {
            status: params.status,
            reason: params.reason,
          })
        ).data,
      onSuccess: invalidate,
    }),
  };
}

export function usePlansCatalog() {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "plans"],
    enabled: hasPermission(me, "platform.subscriptions.read"),
    queryFn: async () => (await api.platformConsole.listPlans()).data,
  });
}

export function useSubscriptionsList(query?: {
  status?: string;
  expiringWithinDays?: number;
  search?: string;
  page?: number;
  pageSize?: number;
}) {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "subscriptions", query ?? {}],
    enabled: hasPermission(me, "platform.subscriptions.read"),
    queryFn: async () => (await api.platformConsole.listSubscriptions(query)).data,
  });
}

export function useAssignSubscription() {
  const api = getPlatformApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (params: {
      tenantId: string;
      body: Parameters<typeof api.platformConsole.assignSubscription>[1];
    }) => (await api.platformConsole.assignSubscription(params.tenantId, params.body)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["console"] });
    },
  });
}

export function useModulesCatalog() {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "modules"],
    enabled: hasPermission(me, "platform.modules.read"),
    queryFn: async () => (await api.platformConsole.listModules()).data,
  });
}

export function useModuleDetail(moduleId: string) {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "module-detail", moduleId],
    enabled: Boolean(moduleId) && hasPermission(me, "platform.modules.read"),
    queryFn: async () => (await api.platformConsole.getModuleDetail(moduleId)).data,
  });
}

export function useEntitlementsList(query?: { tenantId?: string; moduleId?: string }) {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "entitlements", query ?? {}],
    enabled: hasPermission(me, "platform.modules.read"),
    queryFn: async () => (await api.platformConsole.listEntitlements(query)).data,
  });
}

export function useEntitlementMutations() {
  const api = getPlatformApiClient();
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["console", "entitlements"] });
    void qc.invalidateQueries({ queryKey: ["console", "modules"] });
    void qc.invalidateQueries({ queryKey: ["console", "module-detail"] });
    void qc.invalidateQueries({ queryKey: ["console", "tenant-detail"] });
  };
  return {
    upsertMutation: useMutation({
      mutationFn: async (params: {
        tenantId: string;
        body: Parameters<typeof api.platformConsole.upsertEntitlement>[1];
      }) => (await api.platformConsole.upsertEntitlement(params.tenantId, params.body)).data,
      onSuccess: invalidate,
    }),
    patchMutation: useMutation({
      mutationFn: async (params: {
        entitlementId: string;
        body: Parameters<typeof api.platformConsole.patchEntitlement>[1];
      }) => (await api.platformConsole.patchEntitlement(params.entitlementId, params.body)).data,
      onSuccess: invalidate,
    }),
    revokeMutation: useMutation({
      mutationFn: async (params: { tenantId: string; entitlementId: string; reason: string }) =>
        (
          await api.platformConsole.revokeEntitlement(
            params.tenantId,
            params.entitlementId,
            params.reason,
          )
        ).data,
      onSuccess: invalidate,
    }),
  };
}

export function useUsageOverview(query?: {
  tenantId?: string;
  resourceType?: UsageResourceType | "";
  status?: string;
  unlimitedFilter?: "all" | "unlimited" | "limited";
}) {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "usage", query ?? {}],
    enabled: hasPermission(me, "platform.usage.read"),
    queryFn: async () => (await api.platformConsole.listUsage(query)).data,
  });
}

export function useUpdateUsageLimit() {
  const api = getPlatformApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (params: {
      tenantId: string;
      resourceType: UsageResourceType;
      isUnlimited: boolean;
      limitValue: number | null;
      reason: string;
    }) =>
      (
        await api.platformConsole.updateUsageLimit(params.tenantId, params.resourceType, {
          isUnlimited: params.isUnlimited,
          limitValue: params.limitValue,
          reason: params.reason,
        })
      ).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["console", "usage"] });
      void qc.invalidateQueries({ queryKey: ["console", "tenant-detail"] });
      void qc.invalidateQueries({ queryKey: ["console", "dashboard"] });
      void qc.invalidateQueries({ queryKey: ["console", "notifications"] });
    },
  });
}

export function useDomainsList(query?: {
  tenantId?: string;
  verificationStatus?: DomainVerificationStatus | "";
  domainType?: "SUBDOMAIN" | "CUSTOM_DOMAIN" | "";
  search?: string;
}) {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "domains", query ?? {}],
    enabled: hasPermission(me, "platform.domains.read"),
    queryFn: async () => (await api.platformConsole.listDomains(query)).data,
  });
}

export function useDomainMutations() {
  const api = getPlatformApiClient();
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["console", "domains"] });
    void qc.invalidateQueries({ queryKey: ["console", "tenant-detail"] });
  };
  return {
    registerMutation: useMutation({
      mutationFn: async (params: {
        tenantId: string;
        body: Parameters<typeof api.platformConsole.registerDomain>[1];
      }) => (await api.platformConsole.registerDomain(params.tenantId, params.body)).data,
      onSuccess: invalidate,
    }),
    setPrimaryMutation: useMutation({
      mutationFn: async (params: { tenantId: string; domainId: string }) =>
        (await api.platformConsole.setPrimaryDomain(params.tenantId, params.domainId)).data,
      onSuccess: invalidate,
    }),
    removeMutation: useMutation({
      mutationFn: async (params: { tenantId: string; domainId: string }) =>
        (await api.platformConsole.removePendingDomain(params.tenantId, params.domainId)).data,
      onSuccess: invalidate,
    }),
  };
}

export function useBrandingList(tenantId?: string) {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "branding", tenantId ?? ""],
    enabled: hasPermission(me, "platform.branding.read"),
    queryFn: async () => (await api.platformConsole.listBranding(tenantId)).data,
  });
}

export function usePlatformTeam() {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "team"],
    enabled: hasPermission(me, "platform.team.read"),
    queryFn: async () => (await api.platformConsole.listTeam()).data,
  });
}

export function usePlatformTeamMember(membershipId: string) {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "team-member", membershipId],
    enabled: Boolean(membershipId) && hasPermission(me, "platform.team.read"),
    queryFn: async () => (await api.platformConsole.getTeamMember(membershipId)).data,
  });
}

export function usePlatformRoleMatrix() {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "team-permissions"],
    enabled: hasPermission(me, "platform.team.read"),
    queryFn: async () => (await api.platformConsole.getTeamPermissions()).data,
  });
}

export function usePlatformTeamMutations() {
  const api = getPlatformApiClient();
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["console", "team"] });
    void qc.invalidateQueries({ queryKey: ["console", "team-member"] });
  };
  return {
    inviteMutation: useMutation({
      mutationFn: async (body: Parameters<typeof api.platformConsole.inviteTeamMember>[0]) =>
        (await api.platformConsole.inviteTeamMember(body)).data,
      onSuccess: invalidate,
    }),
    updateRoleMutation: useMutation({
      mutationFn: async (params: {
        membershipId: string;
        body: Parameters<typeof api.platformConsole.updateTeamRole>[1];
      }) => (await api.platformConsole.updateTeamRole(params.membershipId, params.body)).data,
      onSuccess: invalidate,
    }),
    setStatusMutation: useMutation({
      mutationFn: async (params: {
        membershipId: string;
        body: Parameters<typeof api.platformConsole.setTeamMemberStatus>[1];
      }) => (await api.platformConsole.setTeamMemberStatus(params.membershipId, params.body)).data,
      onSuccess: invalidate,
    }),
    revokeSessionsMutation: useMutation({
      mutationFn: async (membershipId: string) =>
        (await api.platformConsole.revokeTeamMemberSessions(membershipId)).data,
      onSuccess: invalidate,
    }),
    resendInvitationMutation: useMutation({
      mutationFn: async (invitationId: string) =>
        (await api.platformConsole.resendTeamInvitation(invitationId)).data,
      onSuccess: invalidate,
    }),
    revokeInvitationMutation: useMutation({
      mutationFn: async (invitationId: string) =>
        (await api.platformConsole.revokeTeamInvitation(invitationId)).data,
      onSuccess: invalidate,
    }),
  };
}

export function useNotifications(query?: {
  category?: string;
  severity?: string;
  unreadOnly?: boolean;
  page?: number;
  pageSize?: number;
}) {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "notifications", "list", query ?? {}],
    enabled: hasPermission(me, "platform.notifications.read"),
    queryFn: async () => (await api.platformConsole.listNotifications(query)).data,
  });
}

export function useUnreadNotificationCount() {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "notifications", "unread-count"],
    enabled: hasPermission(me, "platform.notifications.read"),
    queryFn: async () => (await api.platformConsole.getUnreadNotificationCount()).data,
    refetchInterval: 30_000,
  });
}

export function useNotificationMutations() {
  const api = getPlatformApiClient();
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["console", "notifications"] });
  };
  return {
    markReadMutation: useMutation({
      mutationFn: async (notificationId: string) =>
        (await api.platformConsole.markNotificationRead(notificationId)).data,
      onSuccess: invalidate,
    }),
    markAllReadMutation: useMutation({
      mutationFn: async () => (await api.platformConsole.markAllNotificationsRead()).data,
      onSuccess: invalidate,
    }),
  };
}

export function useGlobalSearch(queryText: string) {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "search", queryText],
    enabled: hasPermission(me, "platform.search.read"),
    queryFn: async () => (await api.platformConsole.search(queryText)).data,
  });
}

export function useSecuritySummary() {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "security", "summary"],
    enabled: hasPermission(me, "platform.security.read"),
    queryFn: async () => (await api.platformConsole.getSecuritySummary()).data,
  });
}

export function usePlatformSecurityCentreEvents(query?: {
  eventType?: string;
  severity?: string;
  page?: number;
  pageSize?: number;
}) {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "security", "events", query ?? {}],
    enabled: hasPermission(me, "platform.security.read"),
    queryFn: async () => (await api.platformConsole.listSecurityEvents(query)).data,
  });
}

export function useAllPlatformSessions() {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "security", "sessions"],
    enabled: hasPermission(me, "platform.security.read"),
    queryFn: async () => (await api.platformConsole.listAllSessions()).data,
  });
}

export function useRevokeAdminSession() {
  const api = getPlatformApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (sessionId: string) =>
      (await api.platformConsole.revokeAdminSession(sessionId)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["console", "security"] });
      void qc.invalidateQueries({ queryKey: ["platform-auth", "sessions"] });
    },
  });
}

export function useAuditLogs(query?: {
  tenantId?: string;
  actorId?: string;
  action?: string;
  outcome?: "success" | "denied" | "failure" | "";
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}) {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "audit-logs", query ?? {}],
    enabled: hasPermission(me, "platform.audit.read"),
    queryFn: async () => (await api.platformConsole.listAuditLogs(query)).data,
  });
}

export function useAuditLogDetail(eventId: string | null) {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "audit-log-detail", eventId ?? ""],
    enabled: Boolean(eventId) && hasPermission(me, "platform.audit.read"),
    queryFn: async () => (await api.platformConsole.getAuditLogDetail(eventId!)).data,
  });
}

export function useSystemHealth() {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "system", "health"],
    enabled: hasPermission(me, "platform.system.read"),
    queryFn: async () => (await api.platformConsole.getSystemHealth()).data,
  });
}

export function useBackgroundJobs(query?: {
  queueName?: string;
  status?: string;
  tenantId?: string;
  limit?: number;
}) {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "system", "jobs", query ?? {}],
    enabled: hasPermission(me, "platform.system.read"),
    queryFn: async () => (await api.platformConsole.listBackgroundJobs(query)).data,
  });
}

export function useRetryBackgroundJob() {
  const api = getPlatformApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (params: {
      jobId: string;
      queueName: "tenant-verification" | "platform-notifications";
      reason: string;
    }) =>
      (
        await api.platformConsole.retryBackgroundJob(params.jobId, {
          queueName: params.queueName,
          reason: params.reason,
        })
      ).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["console", "system"] });
      void qc.invalidateQueries({ queryKey: ["console", "dashboard"] });
    },
  });
}

export function usePlatformSettings() {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "settings"],
    enabled: hasPermission(me, "platform.settings.read"),
    queryFn: async () => (await api.platformConsole.getSettings()).data,
  });
}

export function usePlatformSettingsHistory(page = 1) {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "settings", "history", page],
    enabled: hasPermission(me, "platform.settings.read"),
    queryFn: async () =>
      (await api.platformConsole.listSettingsHistory({ page, pageSize: 20 })).data,
  });
}

export function useUpdatePlatformSettings() {
  const api = getPlatformApiClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Parameters<typeof api.platformConsole.updateSettings>[0]) =>
      (await api.platformConsole.updateSettings(body)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["console", "settings"] });
    },
  });
}

export function useReportsCatalog() {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "reports", "catalog"],
    enabled: hasPermission(me, "platform.reports.read"),
    queryFn: async () => (await api.platformConsole.listReports()).data,
  });
}

export function useReportPreview(
  reportCode: OperationalReportCatalogItem["reportCode"] | null,
  query?: { tenantId?: string; status?: string },
) {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["console", "reports", "preview", reportCode ?? "", query ?? {}],
    enabled: Boolean(reportCode) && hasPermission(me, "platform.reports.read"),
    queryFn: async () => (await api.platformConsole.previewReport(reportCode!, query)).data,
  });
}

export function useExportReport() {
  const api = getPlatformApiClient();
  return useMutation({
    mutationFn: async (params: {
      reportCode: OperationalReportCatalogItem["reportCode"];
      format: "csv" | "xlsx";
      tenantId?: string;
      status?: string;
    }) =>
      (
        await api.platformConsole.exportReport(params.reportCode, {
          format: params.format,
          ...(params.tenantId ? { tenantId: params.tenantId } : {}),
          ...(params.status ? { status: params.status } : {}),
        })
      ).data,
  });
}
