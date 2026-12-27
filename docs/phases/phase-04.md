# Phase 4 Implementation Tracker — Customer ERP Workspace, Dynamic Dashboard, Navigation & Enterprise Design System

> **Status:** In Progress  
> **Runtime Baseline:** Node.js `v22.22.0` LTS  
> **Starting Git Baseline:** `main` @ `98bf15c` (clean working tree)

## Baseline Inspection Findings (Checkpoint 4.1)

- **Workspace & Stack:** 4 independent applications (`apps/web`, `apps/admin`, `apps/api`, `apps/worker`), 11 shared `@plantivo/*` packages, Next.js `16.5.3` + React `19.3.1` + Tailwind v4 + Express 5 + PostgreSQL 15 + Drizzle ORM + `pg-boss`.
- **Database Status:** `14` applied Drizzle migrations (`0000`–`0013`, `0` pending) on `plantivo` and `plantivo_test`. Legacy `vats_*` databases untouched.
- **Verified Pre-Phase-4 `pnpm verify` Suite (under Node `v22.22.0`):**
  - `pnpm format:check`: Passed
  - `pnpm lint`: Passed (0 warnings, 0 errors)
  - `pnpm typecheck`: Passed across all workspaces
  - `pnpm test:unit`: `5` files, `24` tests passed
  - `pnpm test:integration`: `5` files, `33` tests passed
  - `pnpm test:e2e`: `17` Playwright scenarios verified on Phase 1 (`5`), Phase 2 (`8`), and Phase 3 (`4`)
  - `pnpm build`: Passed across all packages and apps
- **Documentation Header Corrected:** Updated stale Phase 2/Phase 3 header in [PROJECT_STATUS.md](../../PROJECT_STATUS.md).
- **Observation for Shared UI / Charts:** `apps/admin` already includes `recharts@^3.11.3` and `react-is@^19.3.1`, whereas `apps/web` needs `recharts` + `react-is` added for Task Analytics charts. `@plantivo/ui` theme tokens cleanly align with light (`#0C302C` / `#14B88A` / `#F5F7F9`) and dark (`#0B1518` / `#20C69A` / `#132126`) enterprise tokens, needing dark + compact density CSS variables promoted into shared `@plantivo/ui` tokens plus reusable enterprise form/table enhancements.

## Checkpoint Plan (`4.1`–`4.10`)

- [x] **4.1:** Repository inspection, baseline verification (`pnpm verify` under Node `22.22.0`), `PROJECT_STATUS.md` header correction, and Phase 4 shared `@plantivo/ui` token/component foundation design.
- [x] **4.2:** Database schema extensions (`workspace.*`, `identity.sessions.active_plant_id`), additive Drizzle migrations (`0014`–`0015`), RLS policies, `pg-boss` `workspace-reminders` queue, and seed enhancements.
- [x] **4.3:** Shared contracts, typed Navigation Registry (`HOME`–`SETTINGS`), Dashboard Widget Registry, Quick Actions Registry, Zod validation, `@plantivo/tenancy` private avatar storage support, and `@plantivo/api-client`.
- [x] **4.4:** Tenant backend modules (`workspace`, `navigation`, `dashboard`, `tasks`, `calendar`, `notes`, `favorites`, `notifications`, `preferences`, `profile`, `search`, `activity`), plant selection API, `apps/worker` reminder processor, and OpenAPI docs.
- [x] **4.5:** Upgrade `@plantivo/ui` enterprise DataTable, enterprise Form fields (`DecimalInput`, `CurrencyInput`, `SearchableSelect`, `ImageUpload`, `DateRangePicker`, `UnsavedChangesDialog`, etc.), and shared primitives without regressing `apps/admin`.
- [x] **4.6:** Build Customer ERP Shell (`apps/web`): collapsible 250px/68px sidebar, 64px sticky topbar, breadcrumbs, Company Switcher, Plant Selector, `Cmd/Ctrl+K` Command Palette, Quick Actions menu, Notification Bell, Light/Dark & Comfortable/Compact themes, Mobile Drawer.
- [ ] **4.7:** Implement Personalized Dashboard (`/dashboard`), My Workspace (`/workspace`), Module Launcher (`/workspace/modules`), and Role/Capability Widget customization framework with Recharts task analytics.
- [ ] **4.8:** Implement Personal Tasks (`/tasks`, `/tasks/new`, `/tasks/[taskId]`, List + Kanban + Calendar view), Personal Calendar (`/calendar`, Month/Week/Day/Agenda), Notifications (`/notifications`), Personal Notes (`/workspace/notes`), Favorites (`/favorites`), and Activity (`/activity`).
- [ ] **4.9:** Implement User Profile + private photo storage (`/profile`), User Preferences (`/settings/preferences`), and Customer Help Centre (`/help`).
- [ ] **4.10:** Author comprehensive documentation + 14 Mermaid diagrams + ADRs, add Phase 4 unit/integration (Groups A–K)/Playwright E2E (Group L Scenarios 1–10 across `360px`–`1920px` + 35 screenshots), verify Docker Compose + `db:restore:test` + full `pnpm` suite, and compile Final Report.

## Phase 4 Acceptance Checklist (Section 43)

- [ ] Existing authentication remains operational.
- [ ] Existing Platform Console remains operational.
- [ ] Customer ERP application shell is complete.
- [ ] Dynamic sidebar works.
- [ ] Sticky header works.
- [ ] Breadcrumb navigation works.
- [ ] Permission-based navigation works.
- [ ] Subscription-aware navigation works.
- [ ] Module availability is enforced.
- [ ] Company switching works.
- [ ] Authorized plant switching works.
- [ ] White-label branding works.
- [ ] Personalized dashboard uses actual data.
- [ ] Dashboard customization persists.
- [ ] Module launcher works.
- [ ] Quick actions work.
- [ ] Global search works.
- [ ] Personal task management works.
- [ ] Kanban board works.
- [ ] Calendar works.
- [ ] Reminders work.
- [ ] Personal notes work.
- [ ] Favorites work.
- [ ] Recent activity works.
- [ ] Notifications work.
- [ ] Profile management works.
- [ ] Profile photograph management works.
- [ ] Preferences persist.
- [ ] Light and dark themes work.
- [ ] Compact layout works.
- [ ] Shared enterprise tables are reusable.
- [ ] Shared enterprise forms are reusable.
- [ ] Customer help centre works.
- [ ] Mobile and tablet layouts work.
- [ ] Personal workspace isolation is enforced.
- [ ] Worker reminder processing is verified.
- [ ] Existing valid tests remain operational.
- [ ] New automated tests pass.
- [ ] Database migrations are verified.
- [ ] Production builds succeed.
- [ ] Database restoration succeeds.
- [ ] Docker runtime succeeds.
- [ ] API documentation is updated.
- [ ] Project documentation is updated.
