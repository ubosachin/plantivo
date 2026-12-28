"use client";

import { ApiClientError, PlantivoApiClient } from "@plantivo/api-client";
import { loadClientConfig } from "@plantivo/config";
import type { AuthStepResponse, PlatformMeResponse } from "@plantivo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import * as React from "react";

const CHALLENGE_STORAGE_KEY = "plantivo_platform_auth_challenge";
const AUTH_BROADCAST_CHANNEL = "plantivo-console-auth-sync";
const TAB_SYNC_CLIENT_ID = `tab-${Math.random().toString(36).slice(2)}-${Date.now()}`;

export function savePlatformChallengeState(step: AuthStepResponse) {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(
    CHALLENGE_STORAGE_KEY,
    JSON.stringify({ step, savedAt: Date.now() }),
  );
}

export function loadPlatformChallengeState(): { step: AuthStepResponse; savedAt: number } | null {
  if (typeof window === "undefined") return null;
  const raw = window.sessionStorage.getItem(CHALLENGE_STORAGE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as { step: AuthStepResponse; savedAt: number };
  } catch {
    return null;
  }
}

export function clearPlatformChallengeState() {
  if (typeof window === "undefined") return;
  window.sessionStorage.removeItem(CHALLENGE_STORAGE_KEY);
}

let sharedPlatformApiClient: PlantivoApiClient | null = null;
export function getPlatformApiClient(): PlantivoApiClient {
  if (!sharedPlatformApiClient) {
    const cfg = loadClientConfig();
    sharedPlatformApiClient = new PlantivoApiClient({ baseUrl: cfg.NEXT_PUBLIC_API_BASE_URL });
  }
  return sharedPlatformApiClient;
}

export function broadcastPlatformAuthSync(event: "LOGIN" | "LOGOUT" | "SESSION_REVOKED") {
  if (typeof window === "undefined") return;
  if ("BroadcastChannel" in window) {
    const ch = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
    ch.postMessage({ type: event, senderId: TAB_SYNC_CLIENT_ID, ts: Date.now() });
    ch.close();
  }
}

export function usePlatformAuthSyncListener(onSessionLost: () => void) {
  const queryClient = useQueryClient();
  const router = useRouter();

  React.useEffect(() => {
    if (typeof window === "undefined" || !("BroadcastChannel" in window)) return;
    const ch = new BroadcastChannel(AUTH_BROADCAST_CHANNEL);
    ch.onmessage = (evt: MessageEvent<{ type?: string; senderId?: string }>) => {
      if (evt.data?.senderId === TAB_SYNC_CLIENT_ID) return;
      const kind = evt.data?.type;
      if (kind === "LOGOUT" || kind === "SESSION_REVOKED") {
        queryClient.clear();
        getPlatformApiClient().invalidateCsrf("PLATFORM");
        onSessionLost();
      } else if (kind === "LOGIN") {
        void queryClient.invalidateQueries({ queryKey: ["platform-auth"] });
        router.refresh();
      }
    };
    return () => ch.close();
  }, [onSessionLost, queryClient, router]);
}

export function usePlatformAuth() {
  const api = getPlatformApiClient();
  return useQuery<PlatformMeResponse, ApiClientError>({
    queryKey: ["platform-auth", "me"],
    queryFn: async () => (await api.platformAuth.me()).data,
    retry: (count, error) => {
      if (error instanceof ApiClientError && (error.status === 401 || error.status === 403)) {
        return false;
      }
      return count < 1;
    },
    staleTime: 15_000,
  });
}

export const useCurrentUser = usePlatformAuth;
export const useAuth = usePlatformAuth;

export function useLogin() {
  const api = getPlatformApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { email: string; password: string }) =>
      (await api.platformAuth.login(body)).data,
    onSuccess: (step) => {
      if (step.step === "AUTHENTICATED") {
        clearPlatformChallengeState();
        queryClient.clear();
        broadcastPlatformAuthSync("LOGIN");
      } else if (step.challengeToken) {
        savePlatformChallengeState(step);
      }
    },
  });
}

export function useLogout() {
  const api = getPlatformApiClient();
  const queryClient = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: async (opts?: { allDevices?: boolean }) => {
      if (opts?.allDevices) {
        return (await api.platformAuth.logoutAll()).data;
      }
      return (await api.platformAuth.logout()).data;
    },
    onMutate: async () => {
      await queryClient.cancelQueries();
    },
    onSettled: () => {
      clearPlatformChallengeState();
      queryClient.removeQueries();
      api.invalidateCsrf("PLATFORM");
      broadcastPlatformAuthSync("LOGOUT");
      router.replace("/login");
    },
  });
}

export function useMfa() {
  const api = getPlatformApiClient();
  const queryClient = useQueryClient();
  return {
    setupMutation: useMutation({
      mutationFn: async (body?: { challengeToken?: string }) =>
        (await api.platformAuth.mfaSetup(body)).data,
    }),
    confirmMutation: useMutation({
      mutationFn: async (body: { challengeToken?: string; code: string }) =>
        (await api.platformAuth.mfaConfirm(body)).data,
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: ["platform-auth"] });
      },
    }),
    verifyMutation: useMutation({
      mutationFn: async (body: { challengeToken: string; code: string }) =>
        (await api.platformAuth.mfaVerify(body)).data,
      onSuccess: (step) => {
        if (step.step === "AUTHENTICATED") {
          clearPlatformChallengeState();
          queryClient.clear();
          broadcastPlatformAuthSync("LOGIN");
        } else if (step.challengeToken) {
          savePlatformChallengeState(step);
        }
      },
    }),
    recoveryVerifyMutation: useMutation({
      mutationFn: async (body: { challengeToken: string; recoveryCode: string }) =>
        (await api.platformAuth.mfaRecoveryVerify(body)).data,
      onSuccess: (step) => {
        if (step.step === "AUTHENTICATED") {
          clearPlatformChallengeState();
          queryClient.clear();
          broadcastPlatformAuthSync("LOGIN");
        } else if (step.challengeToken) {
          savePlatformChallengeState(step);
        }
      },
    }),
    replaceMutation: useMutation({
      mutationFn: async (body: { currentPassword: string }) =>
        (await api.platformAuth.mfaReplace(body)).data,
    }),
    regenerateRecoveryMutation: useMutation({
      mutationFn: async () => (await api.platformAuth.mfaRegenerateRecovery()).data,
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: ["platform-auth"] });
      },
    }),
  };
}

export function useActiveSessions() {
  const api = getPlatformApiClient();
  const queryClient = useQueryClient();
  const { data: me } = usePlatformAuth();

  const query = useQuery({
    queryKey: ["platform-auth", "sessions", me?.userId],
    enabled: Boolean(me),
    queryFn: async () => (await api.platformAuth.listSessions()).data.sessions,
  });

  const revokeOne = useMutation({
    mutationFn: async (sessionId: string) => (await api.platformAuth.revokeSession(sessionId)).data,
    onSuccess: (res) => {
      if (res.revokedSelf) {
        queryClient.clear();
        broadcastPlatformAuthSync("LOGOUT");
      } else {
        void queryClient.invalidateQueries({ queryKey: ["platform-auth", "sessions"] });
      }
    },
  });

  const revokeOthers = useMutation({
    mutationFn: async () => (await api.platformAuth.revokeOtherSessions()).data,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["platform-auth", "sessions"] });
    },
  });

  return { query, revokeOne, revokeOthers };
}

export function useSecurityEvents(page = 1, pageSize = 15) {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: ["platform-auth", "security-events", me?.userId, page, pageSize],
    enabled: Boolean(me),
    queryFn: async () => (await api.platformAuth.securityEvents({ page, pageSize })).data,
  });
}

export function useLoginHistory(params: { page: number; pageSize: number; outcome: string }) {
  const api = getPlatformApiClient();
  const { data: me } = usePlatformAuth();
  return useQuery({
    queryKey: [
      "platform-auth",
      "login-history",
      me?.userId,
      params.page,
      params.pageSize,
      params.outcome,
    ],
    enabled: Boolean(me),
    queryFn: async () => (await api.platformAuth.loginHistory(params)).data,
  });
}
