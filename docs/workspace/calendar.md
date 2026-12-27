# Personal Calendar & Reminder Scheduling

Route: `/calendar` (`apps/web/src/features/calendar/calendar-view.tsx`) backed by `workspace.calendar_events` and `workspace.reminders`.

## Date & Timezone Semantics

- **Timed Events (`all_day = false`):** Persist explicit UTC instants (`starts_at`, `ends_at`) alongside source IANA `timezone`, rendered across views using the employee's preferred formatting rules.
- **All-Day Events (`all_day = true`):** Persist pure calendar dates (`start_date`, `end_date`, ISO `YYYY-MM-DD`) so changing user timezone never shifts single-day or multi-day all-day events off by one calendar day.
- **Views:** Month grid, Week grid, Day timeline, and Chronological Agenda — each overlaying open personal task deadlines linked directly to `/tasks/[taskId]`.

## Diagram 10 — Calendar and Reminder Processing

```mermaid
sequenceDiagram
    participant U as Employee
    participant API as Express API
    participant DB as PostgreSQL (workspace.*)
    participant W as pg-boss Worker (workspace-reminders)

    U->>API: POST /tenant/calendar/events (startsAt, reminderAt)
    API->>DB: Insert workspace.calendar_events + pending workspace.reminders row
    W->>DB: SELECT workspace.process_due_workspace_reminders_sweep()
    DB->>DB: Lock & evaluate due pending reminders (suppress cancelled/completed items)
    DB->>DB: Insert deduplicated workspace.notifications via deduplication_key
    DB-->>W: Count of processed reminders & notifications created
```
