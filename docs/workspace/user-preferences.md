# User Preferences, Appearance, Localization & Accessibility

Route: `/settings/preferences` (`GET /api/v1/tenant/preferences`, `PUT /api/v1/tenant/preferences`, `POST /api/v1/tenant/preferences/reset`). Stored per `(tenant_id, user_id)` in `workspace.user_preferences`.

## Supported Categories

- **Appearance:** Light theme (`#0C302C` sidebar / `#14B88A` accent / `#F5F7F9` background), Dark theme (`#0B1518` background / `#132126` surface / `#20C69A` accent), System theme, Comfortable vs Compact density (`[data-density="compact"]`), Default sidebar collapse state, Reduced motion (`[data-reduced-motion="true"]`).
- **Regional & Number Formatting:** Supported IANA timezone selection, Date format (`DD MMM YYYY`, `YYYY-MM-DD`, `DD/MM/YYYY`, `MM/DD/YYYY`), 12h/24h time format, Number formatting (`en-IN`, `en-US`), English (`en`) interface language with localization architecture readiness.
- **Workspace Defaults:** Validated `defaultCompanyId`, `defaultPlantId`, `defaultLandingPage`, `defaultTaskView` (`list`/`kanban`/`calendar`), `defaultCalendarView` (`month`/`week`/`day`/`agenda`), `tablePageSize`, `workspaceSectionOrder`, and `tablePreferences`.
- **Notifications:** Opt-out toggles for task reminders, calendar reminders, in-app notifications, and email digests. Mandatory account security notifications remain permanently enabled regardless of user preferences.

## Anti-Flash Startup Synchronization

Display appearance (`theme`, `density`, `reducedMotion`, `sidebarCollapsed`) mirrors to a clean non-sensitive browser key (`plantivo_erp_ui_prefs_v1`) synced with PostgreSQL preferences so refreshes preserve visual mode immediately without credential storage or privilege overrides.
