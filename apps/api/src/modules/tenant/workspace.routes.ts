import type { ServerConfig } from "@plantivo/config/server";
import {
  WORKSPACE_QUICK_ACTIONS_REGISTRY,
  type QuickActionRegistryEntry,
} from "@plantivo/contracts";
import {
  addFavoriteSchema,
  calendarQuerySchema,
  createCalendarEventSchema,
  createNoteSchema,
  createTaskSchema,
  dashboardLayoutUpdateSchema,
  noteQuerySchema,
  notificationsQuerySchema,
  reorderFavoritesSchema,
  selectPlantSchema,
  taskActionSchema,
  taskQuerySchema,
  trackRecentPageSchema,
  updateCalendarEventSchema,
  updateNoteSchema,
  updatePreferencesSchema,
  updateProfileSchema,
  updateTaskSchema,
  uploadProfilePhotoSchema,
  uuidParamSchema,
  workspaceActivityQuerySchema,
  workspaceDashboardQuerySchema,
  workspaceSearchQuerySchema,
} from "@plantivo/validation";
import { Router } from "express";
import type { Pool } from "pg";

import { okEnvelope } from "../../common/errors.js";

import { listPersonalWorkspaceActivity } from "./activity/activity.service.js";
import {
  cancelWorkspaceCalendarEvent,
  createWorkspaceCalendarEvent,
  getWorkspaceCalendarEventById,
  listWorkspaceCalendarEvents,
  updateWorkspaceCalendarEvent,
} from "./calendar/calendar.service.js";
import {
  getAuthorizedWidgetDefinitions,
  getMyWorkspaceOverview,
  getWorkspaceDashboardLayout,
  getWorkspaceDashboardSummary,
  getWorkspaceTaskAnalytics,
  resetWorkspaceDashboardLayout,
  saveWorkspaceDashboardLayout,
} from "./dashboard/dashboard.service.js";
import {
  resolveDynamicWorkspaceNavigation,
  resolveWorkspaceModules,
} from "./navigation/navigation.service.js";
import {
  archiveWorkspaceNote,
  createWorkspaceNote,
  getWorkspaceNoteById,
  listWorkspaceNotes,
  updateWorkspaceNote,
} from "./notes/notes.service.js";
import {
  getWorkspaceUnreadNotificationCount,
  listWorkspaceNotifications,
  markAllWorkspaceNotificationsRead,
  markWorkspaceNotificationRead,
} from "./notifications/notifications.service.js";
import {
  getUserPreferences,
  resetUserPreferences,
  updateUserPreferences,
} from "./preferences/preferences.service.js";
import {
  deleteWorkspaceProfilePhoto,
  getWorkspaceProfile,
  readOwnWorkspaceProfilePhoto,
  updateWorkspaceProfile,
  uploadWorkspaceProfilePhoto,
} from "./profile/profile.service.js";
import {
  attachTenantWorkspaceGuard,
  getWorkspaceContext,
  hasAllPermissions,
} from "./shared/workspace-guard.js";
import {
  createWorkspaceTask,
  getWorkspaceTaskById,
  getWorkspaceTaskHistory,
  listWorkspaceTasks,
  transitionWorkspaceTaskAction,
  updateWorkspaceTask,
} from "./tasks/tasks.service.js";
import {
  addWorkspaceFavorite,
  clearRecentWorkspacePages,
  getWorkspacePlantContext,
  listRecentWorkspacePages,
  listWorkspaceFavorites,
  removeWorkspaceFavorite,
  reorderWorkspaceFavorites,
  searchWorkspaceResources,
  selectWorkspacePlant,
  trackRecentWorkspacePage,
} from "./workspace/workspace.service.js";

export function createTenantWorkspaceRouter(params: {
  tenantPool: Pool;
  config: ServerConfig;
}): Router {
  const router = Router();
  const guard = attachTenantWorkspaceGuard(params);

  // ---------------------------------------------------------------------------
  // Workspace, Navigation, Modules & Plant Context
  // ---------------------------------------------------------------------------
  router.get("/tenant/workspace", guard(), async (req, res, next) => {
    try {
      const data = await getMyWorkspaceOverview(params.tenantPool, getWorkspaceContext(req));
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.get("/tenant/workspace/navigation", guard(), async (req, res, next) => {
    try {
      const data = await resolveDynamicWorkspaceNavigation(
        params.tenantPool,
        getWorkspaceContext(req),
      );
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.get("/tenant/workspace/modules", guard(), async (req, res, next) => {
    try {
      const data = await resolveWorkspaceModules(params.tenantPool, getWorkspaceContext(req));
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.get("/tenant/workspace/quick-actions", guard(), (req, res, next) => {
    try {
      const ctx = getWorkspaceContext(req);
      const actions: QuickActionRegistryEntry[] = WORKSPACE_QUICK_ACTIONS_REGISTRY.filter(
        (qa) =>
          qa.implementationStatus === "AVAILABLE" &&
          Boolean(ctx.entitlements.modules[qa.moduleCode]?.allowed) &&
          hasAllPermissions(ctx.session.principal, qa.requiredPermissions) &&
          (qa.key !== "quick.switch_company" ||
            ctx.session.principal.membership.companyMemberships.length > 1),
      );
      res.json(okEnvelope(req.requestId, actions));
    } catch (err) {
      next(err);
    }
  });

  router.get("/tenant/workspace/plants", guard(), (req, res, next) => {
    try {
      const data = getWorkspacePlantContext(getWorkspaceContext(req));
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/tenant/workspace/select-plant",
    guard({ requireCompany: true }),
    async (req, res, next) => {
      try {
        const input = selectPlantSchema.parse(req.body ?? {});
        const data = await selectWorkspacePlant(
          params.tenantPool,
          getWorkspaceContext(req),
          input,
          req.requestId,
        );
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Dashboard & Analytics
  // ---------------------------------------------------------------------------
  router.get("/tenant/dashboard/summary", guard(), async (req, res, next) => {
    try {
      const query = workspaceDashboardQuerySchema.parse(req.query);
      const data = await getWorkspaceDashboardSummary(
        params.tenantPool,
        getWorkspaceContext(req),
        query,
      );
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.get("/tenant/dashboard/widgets", guard(), (req, res, next) => {
    try {
      const widgets = getAuthorizedWidgetDefinitions(getWorkspaceContext(req));
      res.json(okEnvelope(req.requestId, widgets));
    } catch (err) {
      next(err);
    }
  });

  router.get("/tenant/dashboard/layout", guard(), async (req, res, next) => {
    try {
      const data = await getWorkspaceDashboardLayout(params.tenantPool, getWorkspaceContext(req));
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.put(
    "/tenant/dashboard/layout",
    guard({ requireWritable: true }),
    async (req, res, next) => {
      try {
        const input = dashboardLayoutUpdateSchema.parse(req.body);
        const data = await saveWorkspaceDashboardLayout(
          params.tenantPool,
          getWorkspaceContext(req),
          input,
          req.requestId,
        );
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/tenant/dashboard/layout/reset",
    guard({ requireWritable: true }),
    async (req, res, next) => {
      try {
        const data = await resetWorkspaceDashboardLayout(
          params.tenantPool,
          getWorkspaceContext(req),
          req.requestId,
        );
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get("/tenant/dashboard/task-analytics", guard(), async (req, res, next) => {
    try {
      const query = workspaceDashboardQuerySchema.parse(req.query);
      const data = await getWorkspaceTaskAnalytics(
        params.tenantPool,
        getWorkspaceContext(req),
        query,
      );
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  // ---------------------------------------------------------------------------
  // Personal Task Management
  // ---------------------------------------------------------------------------
  router.get("/tenant/tasks", guard({ requireCompany: true }), async (req, res, next) => {
    try {
      const query = taskQuerySchema.parse(req.query);
      const data = await listWorkspaceTasks(params.tenantPool, getWorkspaceContext(req), query);
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/tenant/tasks",
    guard({ requireCompany: true, requireWritable: true }),
    async (req, res, next) => {
      try {
        const input = createTaskSchema.parse(req.body);
        const data = await createWorkspaceTask(
          params.tenantPool,
          getWorkspaceContext(req),
          input,
          req.requestId,
        );
        res.status(201).json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get("/tenant/tasks/:taskId", guard({ requireCompany: true }), async (req, res, next) => {
    try {
      const taskId = uuidParamSchema.parse(req.params["taskId"]);
      const data = await getWorkspaceTaskById(params.tenantPool, getWorkspaceContext(req), taskId);
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    "/tenant/tasks/:taskId",
    guard({ requireCompany: true, requireWritable: true }),
    async (req, res, next) => {
      try {
        const taskId = uuidParamSchema.parse(req.params["taskId"]);
        const input = updateTaskSchema.parse(req.body);
        const data = await updateWorkspaceTask(
          params.tenantPool,
          getWorkspaceContext(req),
          taskId,
          input,
          req.requestId,
        );
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  for (const action of ["complete", "reopen", "cancel", "archive"] as const) {
    router.post(
      `/tenant/tasks/:taskId/${action}`,
      guard({ requireCompany: true, requireWritable: true }),
      async (req, res, next) => {
        try {
          const taskId = uuidParamSchema.parse(req.params["taskId"]);
          const parsed = taskActionSchema.parse(req.body ?? {});
          const data = await transitionWorkspaceTaskAction(
            params.tenantPool,
            getWorkspaceContext(req),
            taskId,
            action,
            parsed.expectedVersion,
            req.requestId,
          );
          res.json(okEnvelope(req.requestId, data));
        } catch (err) {
          next(err);
        }
      },
    );
  }

  router.get(
    "/tenant/tasks/:taskId/history",
    guard({ requireCompany: true }),
    async (req, res, next) => {
      try {
        const taskId = uuidParamSchema.parse(req.params["taskId"]);
        const data = await getWorkspaceTaskHistory(
          params.tenantPool,
          getWorkspaceContext(req),
          taskId,
        );
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Personal Calendar
  // ---------------------------------------------------------------------------
  router.get("/tenant/calendar/events", guard({ requireCompany: true }), async (req, res, next) => {
    try {
      const query = calendarQuerySchema.parse(req.query);
      const data = await listWorkspaceCalendarEvents(
        params.tenantPool,
        getWorkspaceContext(req),
        query,
      );
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/tenant/calendar/events",
    guard({ requireCompany: true, requireWritable: true }),
    async (req, res, next) => {
      try {
        const input = createCalendarEventSchema.parse(req.body);
        const data = await createWorkspaceCalendarEvent(
          params.tenantPool,
          getWorkspaceContext(req),
          input,
          req.requestId,
        );
        res.status(201).json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    "/tenant/calendar/events/:eventId",
    guard({ requireCompany: true }),
    async (req, res, next) => {
      try {
        const eventId = uuidParamSchema.parse(req.params["eventId"]);
        const data = await getWorkspaceCalendarEventById(
          params.tenantPool,
          getWorkspaceContext(req),
          eventId,
        );
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    "/tenant/calendar/events/:eventId",
    guard({ requireCompany: true, requireWritable: true }),
    async (req, res, next) => {
      try {
        const eventId = uuidParamSchema.parse(req.params["eventId"]);
        const input = updateCalendarEventSchema.parse(req.body);
        const data = await updateWorkspaceCalendarEvent(
          params.tenantPool,
          getWorkspaceContext(req),
          eventId,
          input,
          req.requestId,
        );
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/tenant/calendar/events/:eventId/cancel",
    guard({ requireCompany: true, requireWritable: true }),
    async (req, res, next) => {
      try {
        const eventId = uuidParamSchema.parse(req.params["eventId"]);
        const parsed = taskActionSchema.parse(req.body ?? {});
        const data = await cancelWorkspaceCalendarEvent(
          params.tenantPool,
          getWorkspaceContext(req),
          eventId,
          parsed.expectedVersion,
          req.requestId,
        );
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Personal Notes
  // ---------------------------------------------------------------------------
  router.get("/tenant/workspace/notes", guard({ requireCompany: true }), async (req, res, next) => {
    try {
      const query = noteQuerySchema.parse(req.query);
      const data = await listWorkspaceNotes(params.tenantPool, getWorkspaceContext(req), query);
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/tenant/workspace/notes",
    guard({ requireCompany: true, requireWritable: true }),
    async (req, res, next) => {
      try {
        const input = createNoteSchema.parse(req.body);
        const data = await createWorkspaceNote(
          params.tenantPool,
          getWorkspaceContext(req),
          input,
          req.requestId,
        );
        res.status(201).json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get(
    "/tenant/workspace/notes/:noteId",
    guard({ requireCompany: true }),
    async (req, res, next) => {
      try {
        const noteId = uuidParamSchema.parse(req.params["noteId"]);
        const data = await getWorkspaceNoteById(
          params.tenantPool,
          getWorkspaceContext(req),
          noteId,
        );
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.patch(
    "/tenant/workspace/notes/:noteId",
    guard({ requireCompany: true, requireWritable: true }),
    async (req, res, next) => {
      try {
        const noteId = uuidParamSchema.parse(req.params["noteId"]);
        const input = updateNoteSchema.parse(req.body);
        const data = await updateWorkspaceNote(
          params.tenantPool,
          getWorkspaceContext(req),
          noteId,
          input,
          req.requestId,
        );
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.post(
    "/tenant/workspace/notes/:noteId/archive",
    guard({ requireCompany: true, requireWritable: true }),
    async (req, res, next) => {
      try {
        const noteId = uuidParamSchema.parse(req.params["noteId"]);
        const parsed = taskActionSchema.parse(req.body ?? {});
        const data = await archiveWorkspaceNote(
          params.tenantPool,
          getWorkspaceContext(req),
          noteId,
          parsed.expectedVersion,
          req.requestId,
        );
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Favorites, Recent Pages & Search
  // ---------------------------------------------------------------------------
  router.get("/tenant/workspace/favorites", guard(), async (req, res, next) => {
    try {
      const data = await listWorkspaceFavorites(params.tenantPool, getWorkspaceContext(req));
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/tenant/workspace/favorites",
    guard({ requireWritable: true }),
    async (req, res, next) => {
      try {
        const input = addFavoriteSchema.parse(req.body);
        const data = await addWorkspaceFavorite(
          params.tenantPool,
          getWorkspaceContext(req),
          input,
          req.requestId,
        );
        res.status(201).json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.put(
    "/tenant/workspace/favorites/order",
    guard({ requireWritable: true }),
    async (req, res, next) => {
      try {
        const input = reorderFavoritesSchema.parse(req.body);
        const data = await reorderWorkspaceFavorites(
          params.tenantPool,
          getWorkspaceContext(req),
          input.orderedFavoriteIds,
          req.requestId,
        );
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    "/tenant/workspace/favorites/:favoriteId",
    guard({ requireWritable: true }),
    async (req, res, next) => {
      try {
        const favoriteId = uuidParamSchema.parse(req.params["favoriteId"]);
        const data = await removeWorkspaceFavorite(
          params.tenantPool,
          getWorkspaceContext(req),
          favoriteId,
          req.requestId,
        );
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get("/tenant/workspace/recent-pages", guard(), async (req, res, next) => {
    try {
      const data = await listRecentWorkspacePages(params.tenantPool, getWorkspaceContext(req));
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.post("/tenant/workspace/recent-pages", guard(), async (req, res, next) => {
    try {
      const input = trackRecentPageSchema.parse(req.body);
      const data = await trackRecentWorkspacePage(
        params.tenantPool,
        getWorkspaceContext(req),
        input.navigationKey,
      );
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.delete("/tenant/workspace/recent-pages", guard(), async (req, res, next) => {
    try {
      const data = await clearRecentWorkspacePages(params.tenantPool, getWorkspaceContext(req));
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.get("/tenant/workspace/search", guard(), async (req, res, next) => {
    try {
      const query = workspaceSearchQuerySchema.parse(req.query);
      const data = await searchWorkspaceResources(
        params.tenantPool,
        getWorkspaceContext(req),
        query,
      );
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  // ---------------------------------------------------------------------------
  // Notifications
  // ---------------------------------------------------------------------------
  router.get("/tenant/notifications", guard(), async (req, res, next) => {
    try {
      const query = notificationsQuerySchema.parse(req.query);
      const data = await listWorkspaceNotifications(
        params.tenantPool,
        getWorkspaceContext(req),
        query,
      );
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.get("/tenant/notifications/unread-count", guard(), async (req, res, next) => {
    try {
      const data = await getWorkspaceUnreadNotificationCount(
        params.tenantPool,
        getWorkspaceContext(req),
      );
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.patch("/tenant/notifications/:notificationId/read", guard(), async (req, res, next) => {
    try {
      const notificationId = uuidParamSchema.parse(req.params["notificationId"]);
      const data = await markWorkspaceNotificationRead(
        params.tenantPool,
        getWorkspaceContext(req),
        notificationId,
      );
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.post("/tenant/notifications/read-all", guard(), async (req, res, next) => {
    try {
      const data = await markAllWorkspaceNotificationsRead(
        params.tenantPool,
        getWorkspaceContext(req),
      );
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  // ---------------------------------------------------------------------------
  // Profile, Photo Storage, Preferences & Activity
  // ---------------------------------------------------------------------------
  router.get("/tenant/profile", guard(), async (req, res, next) => {
    try {
      const data = await getWorkspaceProfile(params.tenantPool, getWorkspaceContext(req));
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.patch("/tenant/profile", guard({ requireWritable: true }), async (req, res, next) => {
    try {
      const input = updateProfileSchema.parse(req.body);
      const data = await updateWorkspaceProfile(
        params.tenantPool,
        getWorkspaceContext(req),
        input,
        req.requestId,
      );
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.post("/tenant/profile/photo", guard({ requireWritable: true }), async (req, res, next) => {
    try {
      const input = uploadProfilePhotoSchema.parse(req.body);
      const data = await uploadWorkspaceProfilePhoto(
        params.tenantPool,
        params.config,
        getWorkspaceContext(req),
        input,
        req.requestId,
      );
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.delete(
    "/tenant/profile/photo",
    guard({ requireWritable: true }),
    async (req, res, next) => {
      try {
        const data = await deleteWorkspaceProfilePhoto(
          params.tenantPool,
          params.config,
          getWorkspaceContext(req),
          req.requestId,
        );
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get("/tenant/profile/photo/image", guard(), async (req, res, next) => {
    try {
      const img = await readOwnWorkspaceProfilePhoto(
        params.tenantPool,
        params.config,
        getWorkspaceContext(req),
      );
      res.setHeader("Content-Type", img.contentType);
      res.setHeader("Cache-Control", "private, max-age=300");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.send(img.body);
    } catch (err) {
      next(err);
    }
  });

  router.get("/tenant/preferences", guard(), async (req, res, next) => {
    try {
      const data = await getUserPreferences(params.tenantPool, getWorkspaceContext(req));
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.put("/tenant/preferences", guard({ requireWritable: true }), async (req, res, next) => {
    try {
      const input = updatePreferencesSchema.parse(req.body);
      const data = await updateUserPreferences(
        params.tenantPool,
        getWorkspaceContext(req),
        input,
        req.requestId,
      );
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  router.post(
    "/tenant/preferences/reset",
    guard({ requireWritable: true }),
    async (req, res, next) => {
      try {
        const data = await resetUserPreferences(
          params.tenantPool,
          getWorkspaceContext(req),
          req.requestId,
        );
        res.json(okEnvelope(req.requestId, data));
      } catch (err) {
        next(err);
      }
    },
  );

  router.get("/tenant/activity", guard(), async (req, res, next) => {
    try {
      const query = workspaceActivityQuerySchema.parse(req.query);
      const data = await listPersonalWorkspaceActivity(
        params.tenantPool,
        getWorkspaceContext(req),
        query,
      );
      res.json(okEnvelope(req.requestId, data));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
