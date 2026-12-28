"use client";

import { ApiClientError, PlantivoApiClient } from "@plantivo/api-client";
import { loadClientConfig } from "@plantivo/config";
import type { AuthStepResponse, ModuleCode, TenantMeResponse } from "@plantivo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import * as React from "react";

const CHALLENGE_STORAGE_KEY = "plantivo_tenant_auth_challenge";
const AUTH_BROADCAST_CHANNEL = "plantivo-erp-auth-sync";
const TAB_SYNC_CLIENT_ID = `tab-${Math.random().toString(36).slice(2)}-${Date.now()}`;
let intentionalTenantSignOut = false;

export function isIntentionalTenantSignOut(): boolean {
  return intentionalTenantSignOut;
}

export interface StoredTenantChallengeState {
  step: AuthStepResponse;
  savedAt: number;
}

export function saveTenantChallengeState(step: AuthStepResponse) {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(
    CHALLENGE_STORAGE_KEY,
    JSON.stringify({ step, savedAt: Date.now() } satisfies StoredTenantChallengeState),
  );
}

export function loadTenantChallengeState(): StoredTenantChallengeState | null {
  if (typeof window === "undefined") return null;
  const raw = window.sessionStorage.getItem(CHALLENGE_STORAGE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredTenantChallengeState;
  } catch {
    return null;
  }
}

export function clearTenantChallengeState() {
  if (typeof window === "undefined") return;
  window.sessionStorage.removeItem(CHALLENGE_STORAGE_KEY);
}

let sharedTenantApiClient: PlantivoApiClient | null = null;
export function getTenantApiClient(): PlantivoApiClient {
  if (!sharedTenantApiClient) {
    const cfg = loadClientConfig();
    sharedTenantApiClient = new PlantivoApiClient({ baseUrl: cfg.NEXT_PUBLIC_API_BASE_URL });
  }
  return sharedTenantApiClient;
}

export function broadcastTenantAuthSync(
  event: "LOGIN" | "LOGOUT" | "COMPANY_SWITCH" | "SESSION_REVOKED",
) {
  if (typeof window === "undefined") return;
  if ("BroadcastChannel" in window) {
    const ch = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
    ch.postMessage({ type: event, senderId: TAB_SYNC_CLIENT_ID, ts: Date.now() });
    ch.close();
  }
}

export function useTenantAuthSyncListener(onSessionLost: () => void) {
  const queryClient = useQueryClient();
  const router = useRouter();

  React.useEffect(() => {
    if (typeof window === "undefined" || !("BroadcastChannel" in window)) return;
    const ch = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
    ch.onmessage = (evt: MessageEvent<{ type?: string; senderId?: string }>) => {
      if (evt.data?.senderId === TAB_SYNC_CLIENT_ID) return;
      const kind = evt.data?.type;
      if (kind === "LOGOUT" || kind === "SESSION_REVOKED") {
        if (intentionalTenantSignOut) return;
        queryClient.clear();
        getTenantApiClient().invalidateCsrf("TENANT");
        onSessionLost();
      } else if (kind === "COMPANY_SWITCH" || kind === "LOGIN") {
        void queryClient.invalidateQueries({ queryKey: ["tenant-auth"] });
        router.refresh();
      }
    };
    return () => ch.close();
  }, [onSessionLost, queryClient, router]);
}

export function usePublicTenantBranding() {
  const api = getTenantApiClient();
  return useQuery({
    queryKey: ["public-branding", typeof window !== "undefined" ? window.location.host : "ssr"],
    queryFn: async () => (await api.getPublicBranding()).data,
    staleTime: 30_000,
  });
}

export function useTenantAuth() {
  const api = getTenantApiClient();
  return useQuery<TenantMeResponse, ApiClientError>({
    queryKey: ["tenant-auth", "me"],
    queryFn: async () => (await api.tenantAuth.me()).data,
    retry: (count, error) => {
      if (error instanceof ApiClientError && (error.status === 401 || error.status === 403)) {
        return false;
      }
      return count < 1;
    },
    staleTime: 15_000,
  });
}

export const useCurrentUser = useTenantAuth;
export const useAuth = useTenantAuth;

export function useTenantContext() {
  const { data } = useTenantAuth();
  return data?.tenant ?? null;
}

export function useCompanyContext() {
  const { data } = useTenantAuth();
  return {
    activeCompany: data?.activeCompany ?? null,
    availableCompanies: data?.availableCompanies ?? [],
  };
}

export function usePermission(permissionCode: string): boolean {
  const { data } = useTenantAuth();
  return Boolean(data?.permissions.includes(permissionCode));
}

export function useEntitlements() {
  const api = getTenantApiClient();
  const { data } = useTenantAuth();
  const tenantId = data?.tenant.tenantId;
  return useQuery({
    queryKey: ["tenant-auth", "entitlements", tenantId ?? "none"],
    enabled: Boolean(
      tenantId &&
      data?.tenant.accessMode !== "BLOCKED" &&
      data?.tenant.accessMode !== "EXPIRED_RESTRICTED",
    ),
    queryFn: async () => (await api.getTenantEntitlements()).data,
    select: (summary) => ({
      summary,
      hasModule: (moduleCode: ModuleCode) => Boolean(summary.modules[moduleCode]?.allowed),
    }),
  });
}

export function useLogin() {
  const api = getTenantApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: Parameters<PlantivoApiClient["tenantAuth"]["login"]>[0]) =>
      (await api.tenantAuth.login(body)).data,
    onSuccess: async (step) => {
      intentionalTenantSignOut = false;
      if (step.step === "AUTHENTICATED" || step.step === "SUBSCRIPTION_EXPIRED") {
        clearTenantChallengeState();
        queryClient.clear();
        broadcastTenantAuthSync("LOGIN");
      } else if (step.challengeToken) {
        saveTenantChallengeState(step);
      }
    },
  });
}

export function useLogout() {
  const api = getTenantApiClient();
  const queryClient = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: async (opts?: { allDevices?: boolean }) => {
      if (opts?.allDevices) {
        return (await api.tenantAuth.logoutAll()).data;
      }
      return (await api.tenantAuth.logout()).data;
    },
    onMutate: async () => {
      intentionalTenantSignOut = true;
      await queryClient.cancelQueries();
    },
    onSettled: () => {
      clearTenantChallengeState();
      queryClient.removeQueries();
      api.invalidateCsrf("TENANT");
      broadcastTenantAuthSync("LOGOUT");
      router.replace("/login");
    },
  });
}

export function useMfa() {
  const api = getTenantApiClient();
  const queryClient = useQueryClient();
  return {
    setupMutation: useMutation({
      mutationFn: async (body?: { challengeToken?: string }) =>
        (await api.tenantAuth.mfaSetup(body)).data,
    }),
    confirmMutation: useMutation({
      mutationFn: async (body: { challengeToken?: string; code: string }) =>
        (await api.tenantAuth.mfaConfirm(body)).data,
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: ["tenant-auth"] });
      },
    }),
    verifyMutation: useMutation({
      mutationFn: async (body: { challengeToken: string; code: string }) =>
        (await api.tenantAuth.mfaVerify(body)).data,
      onSuccess: (step) => {
        if (step.step === "AUTHENTICATED" || step.step === "SUBSCRIPTION_EXPIRED") {
          clearTenantChallengeState();
          queryClient.clear();
          broadcastTenantAuthSync("LOGIN");
        } else if (step.challengeToken) {
          saveTenantChallengeState(step);
        }
      },
    }),
    recoveryVerifyMutation: useMutation({
      mutationFn: async (body: { challengeToken: string; recoveryCode: string }) =>
        (await api.tenantAuth.mfaRecoveryVerify(body)).data,
      onSuccess: (step) => {
        if (step.step === "AUTHENTICATED" || step.step === "SUBSCRIPTION_EXPIRED") {
          clearTenantChallengeState();
          queryClient.clear();
          broadcastTenantAuthSync("LOGIN");
        } else if (step.challengeToken) {
          saveTenantChallengeState(step);
        }
      },
    }),
    replaceMutation: useMutation({
      mutationFn: async (body: { currentPassword: string }) =>
        (await api.tenantAuth.mfaReplace(body)).data,
    }),
    disableMutation: useMutation({
      mutationFn: async (body: { currentPassword: string }) =>
        (await api.tenantAuth.mfaDisable(body)).data,
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: ["tenant-auth"] });
      },
    }),
    regenerateRecoveryMutation: useMutation({
      mutationFn: async () => (await api.tenantAuth.mfaRegenerateRecovery()).data,
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: ["tenant-auth"] });
      },
    }),
  };
}

export function useActiveSessions() {
  const api = getTenantApiClient();
  const queryClient = useQueryClient();
  const { data: me } = useTenantAuth();

  const query = useQuery({
    queryKey: ["tenant-auth", "sessions", me?.tenant.tenantId, me?.userId],
    enabled: Boolean(me),
    queryFn: async () => (await api.tenantAuth.listSessions()).data.sessions,
  });

  const revokeOne = useMutation({
    mutationFn: async (sessionId: string) => (await api.tenantAuth.revokeSession(sessionId)).data,
    onSuccess: (res) => {
      if (res.revokedSelf) {
        queryClient.clear();
        broadcastTenantAuthSync("LOGOUT");
      } else {
        void queryClient.invalidateQueries({ queryKey: ["tenant-auth", "sessions"] });
      }
    },
  });

  const revokeOthers = useMutation({
    mutationFn: async () => (await api.tenantAuth.revokeOtherSessions()).data,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenant-auth", "sessions"] });
    },
  });

  return { query, revokeOne, revokeOthers };
}

export function useSecurityEvents(page = 1, pageSize = 15) {
  const api = getTenantApiClient();
  const { data: me } = useTenantAuth();
  return useQuery({
    queryKey: ["tenant-auth", "security-events", me?.tenant.tenantId, page, pageSize],
    enabled: Boolean(me),
    queryFn: async () => (await api.tenantAuth.securityEvents({ page, pageSize })).data,
  });
}

export function useLoginHistory(params: { page: number; pageSize: number; outcome: string }) {
  const api = getTenantApiClient();
  const { data: me } = useTenantAuth();
  return useQuery({
    queryKey: [
      "tenant-auth",
      "login-history",
      me?.tenant.tenantId,
      params.page,
      params.pageSize,
      params.outcome,
    ],
    enabled: Boolean(me),
    queryFn: async () => (await api.tenantAuth.loginHistory(params)).data,
  });
}

export function navigateWithTenantAuthStep(
  step: AuthStepResponse,
  router: ReturnType<typeof useRouter>,
) {
  if (step.redirectHostUrl && step.handoffToken) {
    window.location.href = `${step.redirectHostUrl}#handoff=${encodeURIComponent(step.handoffToken)}`;
    return;
  }
  if (step.challengeToken) {
    saveTenantChallengeState(step);
  }
  router.replace(step.redirectTo || "/dashboard");
}
