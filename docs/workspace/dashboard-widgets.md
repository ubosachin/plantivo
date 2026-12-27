# Personalized Dashboard & Capability-Based Widget Framework

Route: `/dashboard` (`apps/web/src/features/dashboard/dashboard-view.tsx`) backed by `/api/v1/tenant/dashboard/*`.

## Live Data Sources (Zero Simulated Metrics)

- **6 Primary KPI Cards (`GET /api/v1/tenant/dashboard/summary`):**
  1. Open Personal Tasks (`workspace.tasks` in active company + plant filter)
  2. Tasks Due Today (matching user timezone date)
  3. Overdue Tasks (`due_date < today` on `TODO`/`IN_PROGRESS`)
  4. Completed Tasks (within selected date preset)
  5. Upcoming Calendar Events (next 7 days, non-cancelled)
  6. Unread Notifications (`workspace.notifications WHERE read_at IS NULL`)
- **Real Task Analytics (`GET /api/v1/tenant/dashboard/task-analytics`):**
  - Rendered with Recharts responsive bar/line/pie visualizations in `task-analytics-charts.tsx`:
    - Task Status Breakdown (`TODO`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`)
    - Task Priority Distribution (`LOW`, `MEDIUM`, `HIGH`, `URGENT`)
    - Task Completion Trend aggregated from `workspace.tasks` + `workspace.task_history`

## Capability-Based Customization & Safe Layout Validation

Layouts persist per tenant/company/user in `workspace.dashboard_layouts`. Updates pass `dashboardLayoutUpdateSchema` (verifying `VALID_DASHBOARD_WIDGET_IDS`, uniqueness, `availabilityStatus === "AVAILABLE"`, allowed sizes, and `expectedVersion`). Arbitrary client widget code or scripts are rejected at runtime.

## Diagram 6 — Dashboard Widget Resolution Flow

```mermaid
flowchart TD
    Req["GET /api/v1/tenant/dashboard/layout"] --> Roles["Inspect Effective User Scopes & Role Capabilities"]
    Roles --> Template["Select Default Template (DIRECTOR / DEPARTMENT / FACTORY / GENERAL)"]
    Template --> Saved{"Custom Layout Saved in workspace.dashboard_layouts?"}
    Saved -->|Yes| Merge["Intersect Saved Order/Sizes with Currently Permitted & AVAILABLE Widgets"]
    Saved -->|No| Default["Generate Default Widget Grid Matching Capabilities"]
    Merge --> Render["Render Capability Grid + Recharts Analytics in Active Density"]
    Default --> Render
```
