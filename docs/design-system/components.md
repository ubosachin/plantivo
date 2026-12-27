# Plantivo Shared Enterprise Component Library (`@plantivo/ui`)

All shared primitives live in `packages/ui/src/` and are consumed independently by both `apps/web` (Customer ERP) and `apps/admin` (Plantivo Console) without sharing runtime data or permissions.

## Design System Tokens (`packages/ui/src/styles/tokens.css`)

- **Light Mode:** Sidebar `#0C302C`, Sidebar Active `#185348`, Primary `#123B36`, Accent `#14B88A`, Workspace Background `#F5F7F9`, Surface `#FFFFFF`, Text `#172B2A` / `#64748B`, Border `#E2E8F0`, Semantic `#15803D` / `#B45309` / `#B91C1C` / `#2563EB`.
- **Dark Mode (`.dark`):** Background `#0B1518`, Surface `#132126`, Elevated `#192B30`, Border `#2B4046`, Text `#F1F5F9` / `#A6B4C1`, Accent `#20C69A`.
- **Display Density & Reduced Motion:** `[data-density="compact"]` tightens table cell & control density; `[data-reduced-motion="true"]` disables non-essential UI animations.
- **Contrast Safety:** `resolveSafeTenantCssVariables` in [workspace-theme.ts](../../apps/web/src/lib/workspace-theme.ts) automatically rejects tenant brand color overrides whose WCAG luminance contrast ratio falls below safe legibility thresholds.

## Core Component Inventory

- **Layout & Chrome:** `AppShell`, `PageHeader`, `SectionHeader`, `FormDrawer` (`DetailPanel`), `NotificationBell`, `Avatar`, `OrganizationLogo`.
- **KPI & Data Visualization:** `StatCard` (`MetricCard`), `TrendIndicator`, `ChartCard` (`ChartContainer`), `ProgressBar` (`ProgressIndicator`), `Timeline`, `ActivityFeed`.
- **Badges & Guards:** `StatusBadge`, `PriorityBadge`, `StatusIndicator`, `PermissionGuard`, `ModuleGuard`, `SubscriptionGuard`.
- **Interaction & Feedback:** `FilterBar`, `DateRangePicker` (`DateRangeFilter`), `SearchInput` (`SearchBar`), `Pagination`, `ConfirmDialog` (`ConfirmationDialog` / `ReasonDialog`), `UnsavedChangesDialog`, `EmptyState`, `ErrorState`, `LoadingSkeleton`, `LoadingIndicator`.
