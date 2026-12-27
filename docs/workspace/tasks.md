# Personal Task Management & Kanban Workflow

Routes:

- `/tasks` — List (TanStack Table with server pagination/sorting/filtering), Kanban Board (keyboard-accessible transition controls), and Monthly Calendar views (`defaultTaskView` persisted in preferences).
- `/tasks/new` — Create Personal Task with optional start date, due date/time, plant scope, labels, and reminder schedule.
- `/tasks/[taskId]` — Task detail editor with optimistic concurrency (`expectedVersion`), quick lifecycle transitions, and immutable `workspace.task_history` timeline.

## Concurrency & Audit Guarantees

- **No Destructive Hard Deletes:** Tasks transition between `TODO`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`, and soft-archived states (`archived_at`). Every transition records a row in `workspace.task_history`.
- **Optimistic Version Check:** Updates and state transitions require matching `version` or return `409 CONFLICT` so parallel tabs never overwrite changes silently.
- **Automatic Reminder Suppression:** Completing, cancelling, or archiving a task immediately marks its pending `workspace.reminders` rows as `CANCELLED`.

## Diagram 9 — Personal Task Lifecycle

```mermaid
stateDiagram-v2
    [*] --> TODO : Create Task (version=1)
    TODO --> IN_PROGRESS : Start Work (version++)
    TODO --> COMPLETED : Complete Task (Suppress Reminder)
    IN_PROGRESS --> COMPLETED : Complete Task (Suppress Reminder)
    IN_PROGRESS --> TODO : Move Back
    TODO --> CANCELLED : Cancel Task (Suppress Reminder)
    IN_PROGRESS --> CANCELLED : Cancel Task (Suppress Reminder)
    COMPLETED --> TODO : Reopen Task (cleared completed_at)
    CANCELLED --> TODO : Reopen Task
    TODO --> ARCHIVED : Archive (archived_at set)
    COMPLETED --> ARCHIVED : Archive
    CANCELLED --> ARCHIVED : Archive
```
