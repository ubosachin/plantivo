"use client";

import type {
  DashboardTemplateCategory,
  DashboardWidgetLayoutItem,
  WorkspaceCalendarEventType,
  WorkspaceDashboardRangePreset,
  WorkspaceNoteColor,
  WorkspaceNotificationCategory,
  WorkspacePreferencesDto,
  WorkspaceTaskPriority,
  WorkspaceTaskStatus,
} from "@plantivo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getTenantApiClient, useTenantAuth } from "./use-tenant-auth";

function useScopeKey() {
  const { data: me } = useTenantAuth();
  return {
    tenantId: me?.tenant.tenantId ?? "none",
    companyId: me?.activeCompany?.companyId ?? "none",
    plantId: me?.activePlant?.plantId ?? "all",
    userId: me?.userId ?? "anon",
    enabled: Boolean(
      me && me.tenant.accessMode !== "BLOCKED" && me.tenant.accessMode !== "EXPIRED_RESTRICTED",
    ),
  };
}

export function useWorkspaceOverview() {
  const scope = useScopeKey();
  const api = getTenantApiClient();
  return useQuery({
    queryKey: [
      "workspace",
      "overview",
      scope.tenantId,
      scope.companyId,
      scope.plantId,
      scope.userId,
    ],
    enabled: scope.enabled,
    queryFn: async () => (await api.workspace.getOverview()).data,
  });
}

export function useWorkspaceNavigation() {
  const scope = useScopeKey();
  const api = getTenantApiClient();
  return useQuery({
    queryKey: ["workspace", "navigation", scope.tenantId, scope.companyId, scope.userId],
    enabled: scope.enabled,
    queryFn: async () => (await api.workspace.getNavigation()).data,
    staleTime: 20_000,
  });
}

export function useWorkspaceModules() {
  const scope = useScopeKey();
  const api = getTenantApiClient();
  return useQuery({
    queryKey: ["workspace", "modules", scope.tenantId, scope.companyId, scope.userId],
    enabled: scope.enabled,
    queryFn: async () => (await api.workspace.getModules()).data,
  });
}

export function useWorkspacePlants() {
  const scope = useScopeKey();
  const api = getTenantApiClient();
  return useQuery({
    queryKey: ["workspace", "plants", scope.tenantId, scope.companyId, scope.userId],
    enabled: scope.enabled,
    queryFn: async () => (await api.workspace.getPlantContext()).data,
  });
}

export function useSelectWorkspacePlant() {
  const queryClient = useQueryClient();
  const api = getTenantApiClient();
  return useMutation({
    mutationFn: async (body: { plantId: string | null; expectedCompanyId?: string }) =>
      (await api.workspace.selectPlant(body)).data,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["tenant-auth"] });
      await queryClient.invalidateQueries({ queryKey: ["workspace"] });
    },
  });
}

export function useDashboardSummary(params: {
  preset: WorkspaceDashboardRangePreset;
  from?: string;
  to?: string;
}) {
  const scope = useScopeKey();
  const api = getTenantApiClient();
  return useQuery({
    queryKey: [
      "workspace",
      "dashboard-summary",
      scope.tenantId,
      scope.companyId,
      scope.plantId,
      scope.userId,
      params.preset,
      params.from ?? "",
      params.to ?? "",
    ],
    enabled: scope.enabled,
    queryFn: async () => (await api.workspace.getDashboardSummary(params)).data,
  });
}

export function useDashboardLayout() {
  const scope = useScopeKey();
  const api = getTenantApiClient();
  return useQuery({
    queryKey: ["workspace", "dashboard-layout", scope.tenantId, scope.companyId, scope.userId],
    enabled: scope.enabled,
    queryFn: async () => (await api.workspace.getDashboardLayout()).data,
  });
}

export function useSaveDashboardLayout() {
  const queryClient = useQueryClient();
  const api = getTenantApiClient();
  return useMutation({
    mutationFn: async (body: {
      templateKey: DashboardTemplateCategory;
      widgets: DashboardWidgetLayoutItem[];
      expectedVersion?: number;
    }) => (await api.workspace.saveDashboardLayout(body)).data,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["workspace", "dashboard-layout"] });
    },
  });
}

export function useResetDashboardLayout() {
  const queryClient = useQueryClient();
  const api = getTenantApiClient();
  return useMutation({
    mutationFn: async () => (await api.workspace.resetDashboardLayout()).data,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["workspace", "dashboard-layout"] });
    },
  });
}

export function useTaskAnalytics(params: {
  preset: WorkspaceDashboardRangePreset;
  from?: string;
  to?: string;
}) {
  const scope = useScopeKey();
  const api = getTenantApiClient();
  return useQuery({
    queryKey: [
      "workspace",
      "task-analytics",
      scope.tenantId,
      scope.companyId,
      scope.plantId,
      scope.userId,
      params.preset,
      params.from ?? "",
      params.to ?? "",
    ],
    enabled: scope.enabled,
    queryFn: async () => (await api.workspace.getTaskAnalytics(params)).data,
  });
}

export function useWorkspaceTasks(query?: {
  status?: "ALL" | "OPEN" | WorkspaceTaskStatus;
  priority?: "ALL" | WorkspaceTaskPriority;
  viewFilter?: "all" | "today" | "upcoming" | "overdue" | "completed";
  includeArchived?: boolean;
  search?: string;
  sortBy?: "dueDate" | "priority" | "updatedAt" | "createdAt" | "title";
  sortOrder?: "asc" | "desc";
  page?: number;
  pageSize?: number;
}) {
  const scope = useScopeKey();
  const api = getTenantApiClient();
  return useQuery({
    queryKey: [
      "workspace",
      "tasks",
      scope.tenantId,
      scope.companyId,
      scope.plantId,
      scope.userId,
      query ?? {},
    ],
    enabled: scope.enabled && scope.companyId !== "none",
    queryFn: async () => (await api.workspace.listTasks(query)).data,
  });
}

export function useWorkspaceTaskDetail(taskId: string) {
  const scope = useScopeKey();
  const api = getTenantApiClient();
  return useQuery({
    queryKey: ["workspace", "task-detail", scope.tenantId, scope.companyId, taskId],
    enabled: scope.enabled && scope.companyId !== "none" && Boolean(taskId),
    queryFn: async () => (await api.workspace.getTask(taskId)).data,
  });
}

export function useWorkspaceTaskHistory(taskId: string) {
  const scope = useScopeKey();
  const api = getTenantApiClient();
  return useQuery({
    queryKey: ["workspace", "task-history", scope.tenantId, scope.companyId, taskId],
    enabled: scope.enabled && scope.companyId !== "none" && Boolean(taskId),
    queryFn: async () => (await api.workspace.getTaskHistory(taskId)).data,
  });
}

export function useTaskMutations() {
  const queryClient = useQueryClient();
  const api = getTenantApiClient();
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["workspace"] });
  };

  return {
    createTask: useMutation({
      mutationFn: async (body: Parameters<typeof api.workspace.createTask>[0]) =>
        (await api.workspace.createTask(body)).data,
      onSuccess: invalidate,
    }),
    updateTask: useMutation({
      mutationFn: async (p: {
        taskId: string;
        body: Parameters<typeof api.workspace.updateTask>[1];
      }) => (await api.workspace.updateTask(p.taskId, p.body)).data,
      onSuccess: invalidate,
    }),
    completeTask: useMutation({
      mutationFn: async (p: { taskId: string; expectedVersion?: number }) =>
        (await api.workspace.completeTask(p.taskId, p.expectedVersion)).data,
      onSuccess: invalidate,
    }),
    reopenTask: useMutation({
      mutationFn: async (p: { taskId: string; expectedVersion?: number }) =>
        (await api.workspace.reopenTask(p.taskId, p.expectedVersion)).data,
      onSuccess: invalidate,
    }),
    cancelTask: useMutation({
      mutationFn: async (p: { taskId: string; expectedVersion?: number }) =>
        (await api.workspace.cancelTask(p.taskId, p.expectedVersion)).data,
      onSuccess: invalidate,
    }),
    archiveTask: useMutation({
      mutationFn: async (p: { taskId: string; expectedVersion?: number }) =>
        (await api.workspace.archiveTask(p.taskId, p.expectedVersion)).data,
      onSuccess: invalidate,
    }),
  };
}

export function useCalendarEvents(query?: {
  from?: string;
  to?: string;
  includeCancelled?: boolean;
}) {
  const scope = useScopeKey();
  const api = getTenantApiClient();
  return useQuery({
    queryKey: [
      "workspace",
      "calendar-events",
      scope.tenantId,
      scope.companyId,
      scope.plantId,
      scope.userId,
      query ?? {},
    ],
    enabled: scope.enabled && scope.companyId !== "none",
    queryFn: async () => (await api.workspace.listCalendarEvents(query)).data,
  });
}

export function useCalendarMutations() {
  const queryClient = useQueryClient();
  const api = getTenantApiClient();
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["workspace"] });
  };
  return {
    createEvent: useMutation({
      mutationFn: async (body: {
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
      }) => (await api.workspace.createCalendarEvent(body)).data,
      onSuccess: invalidate,
    }),
    updateEvent: useMutation({
      mutationFn: async (p: {
        eventId: string;
        body: Parameters<typeof api.workspace.updateCalendarEvent>[1];
      }) => (await api.workspace.updateCalendarEvent(p.eventId, p.body)).data,
      onSuccess: invalidate,
    }),
    cancelEvent: useMutation({
      mutationFn: async (p: { eventId: string; expectedVersion?: number }) =>
        (await api.workspace.cancelCalendarEvent(p.eventId, p.expectedVersion)).data,
      onSuccess: invalidate,
    }),
  };
}

export function useWorkspaceNotes(query?: { search?: string; includeArchived?: boolean }) {
  const scope = useScopeKey();
  const api = getTenantApiClient();
  return useQuery({
    queryKey: ["workspace", "notes", scope.tenantId, scope.companyId, scope.userId, query ?? {}],
    enabled: scope.enabled && scope.companyId !== "none",
    queryFn: async () => (await api.workspace.listNotes(query)).data,
  });
}

export function useNoteMutations() {
  const queryClient = useQueryClient();
  const api = getTenantApiClient();
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["workspace"] });
  };
  return {
    createNote: useMutation({
      mutationFn: async (body: {
        title: string;
        content?: string;
        colorLabel?: WorkspaceNoteColor;
        pinned?: boolean;
        expectedCompanyId?: string;
      }) => (await api.workspace.createNote(body)).data,
      onSuccess: invalidate,
    }),
    updateNote: useMutation({
      mutationFn: async (p: {
        noteId: string;
        body: Parameters<typeof api.workspace.updateNote>[1];
      }) => (await api.workspace.updateNote(p.noteId, p.body)).data,
      onSuccess: invalidate,
    }),
    archiveNote: useMutation({
      mutationFn: async (p: { noteId: string; expectedVersion?: number }) =>
        (await api.workspace.archiveNote(p.noteId, p.expectedVersion)).data,
      onSuccess: invalidate,
    }),
  };
}

export function useFavorites() {
  const scope = useScopeKey();
  const api = getTenantApiClient();
  return useQuery({
    queryKey: ["workspace", "favorites", scope.tenantId, scope.companyId, scope.userId],
    enabled: scope.enabled,
    queryFn: async () => (await api.workspace.listFavorites()).data,
  });
}

export function useFavoriteMutations() {
  const queryClient = useQueryClient();
  const api = getTenantApiClient();
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["workspace", "favorites"] });
    void queryClient.invalidateQueries({ queryKey: ["workspace", "navigation"] });
    void queryClient.invalidateQueries({ queryKey: ["workspace", "modules"] });
  };
  return {
    addFavorite: useMutation({
      mutationFn: async (body: { navigationKey: string; pinned?: boolean }) =>
        (await api.workspace.addFavorite(body)).data,
      onSuccess: invalidate,
    }),
    removeFavorite: useMutation({
      mutationFn: async (favoriteId: string) =>
        (await api.workspace.removeFavorite(favoriteId)).data,
      onSuccess: invalidate,
    }),
    reorderFavorites: useMutation({
      mutationFn: async (ids: string[]) => (await api.workspace.reorderFavorites(ids)).data,
      onSuccess: invalidate,
    }),
  };
}

export function useRecentPages() {
  const scope = useScopeKey();
  const api = getTenantApiClient();
  return useQuery({
    queryKey: ["workspace", "recent-pages", scope.tenantId, scope.companyId, scope.userId],
    enabled: scope.enabled,
    queryFn: async () => (await api.workspace.listRecentPages()).data,
  });
}

export function useWorkspaceNotifications(query?: {
  category?: "ALL" | WorkspaceNotificationCategory;
  readStatus?: "all" | "unread" | "read";
  page?: number;
  pageSize?: number;
}) {
  const scope = useScopeKey();
  const api = getTenantApiClient();
  return useQuery({
    queryKey: [
      "workspace",
      "notifications",
      scope.tenantId,
      scope.companyId,
      scope.userId,
      query ?? {},
    ],
    enabled: scope.enabled,
    queryFn: async () => (await api.workspace.listNotifications(query)).data,
  });
}

export function useUnreadNotificationCount() {
  const scope = useScopeKey();
  const api = getTenantApiClient();
  return useQuery({
    queryKey: ["workspace", "unread-count", scope.tenantId, scope.companyId, scope.userId],
    enabled: scope.enabled,
    queryFn: async () => (await api.workspace.getUnreadNotificationCount()).data,
    refetchInterval: 45_000,
  });
}

export function useNotificationMutations() {
  const queryClient = useQueryClient();
  const api = getTenantApiClient();
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["workspace", "notifications"] });
    void queryClient.invalidateQueries({ queryKey: ["workspace", "unread-count"] });
    void queryClient.invalidateQueries({ queryKey: ["workspace", "navigation"] });
    void queryClient.invalidateQueries({ queryKey: ["workspace", "dashboard-summary"] });
  };
  return {
    markRead: useMutation({
      mutationFn: async (notificationId: string) =>
        (await api.workspace.markNotificationRead(notificationId)).data,
      onSuccess: invalidate,
    }),
    markAllRead: useMutation({
      mutationFn: async () => (await api.workspace.markAllNotificationsRead()).data,
      onSuccess: invalidate,
    }),
  };
}

export function useWorkspaceSearch(q: string) {
  const scope = useScopeKey();
  const api = getTenantApiClient();
  return useQuery({
    queryKey: ["workspace", "search", scope.tenantId, scope.companyId, scope.userId, q],
    enabled: scope.enabled,
    queryFn: async () => (await api.workspace.search(q, 8)).data,
    staleTime: 10_000,
  });
}

export function useWorkspaceProfile() {
  const scope = useScopeKey();
  const api = getTenantApiClient();
  return useQuery({
    queryKey: ["workspace", "profile", scope.tenantId, scope.userId],
    enabled: scope.enabled,
    queryFn: async () => (await api.workspace.getProfile()).data,
  });
}

export function useProfileMutations() {
  const queryClient = useQueryClient();
  const api = getTenantApiClient();
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["workspace", "profile"] });
    void queryClient.invalidateQueries({ queryKey: ["tenant-auth", "me"] });
  };
  return {
    updateProfile: useMutation({
      mutationFn: async (body: { preferredDisplayName: string | null }) =>
        (await api.workspace.updateProfile(body)).data,
      onSuccess: invalidate,
    }),
    uploadPhoto: useMutation({
      mutationFn: async (body: Parameters<typeof api.workspace.uploadProfilePhoto>[0]) =>
        (await api.workspace.uploadProfilePhoto(body)).data,
      onSuccess: invalidate,
    }),
    deletePhoto: useMutation({
      mutationFn: async () => (await api.workspace.deleteProfilePhoto()).data,
      onSuccess: invalidate,
    }),
  };
}

export function useWorkspacePreferences() {
  const scope = useScopeKey();
  const api = getTenantApiClient();
  return useQuery({
    queryKey: ["workspace", "preferences", scope.tenantId, scope.userId],
    enabled: scope.enabled,
    queryFn: async () => (await api.workspace.getPreferences()).data,
  });
}

export function usePreferencesMutations() {
  const queryClient = useQueryClient();
  const api = getTenantApiClient();
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["workspace", "preferences"] });
  };
  return {
    updatePreferences: useMutation({
      mutationFn: async (body: Partial<WorkspacePreferencesDto> & { expectedVersion?: number }) =>
        (await api.workspace.updatePreferences(body)).data,
      onSuccess: invalidate,
    }),
    resetPreferences: useMutation({
      mutationFn: async () => (await api.workspace.resetPreferences()).data,
      onSuccess: invalidate,
    }),
  };
}

export function useWorkspaceActivity(query?: {
  type?: "ALL" | "AUTH" | "TASK" | "CALENDAR" | "NOTES" | "PROFILE" | "CONTEXT";
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}) {
  const scope = useScopeKey();
  const api = getTenantApiClient();
  return useQuery({
    queryKey: ["workspace", "activity", scope.tenantId, scope.companyId, scope.userId, query ?? {}],
    enabled: scope.enabled,
    queryFn: async () => (await api.workspace.listActivity(query)).data,
  });
}
