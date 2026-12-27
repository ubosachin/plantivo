# Personal Notification Centre & Reminder Delivery

Routes & UI:

- Header Notification Bell & Quick Popover (`apps/web/src/components/layout/notification-dropdown.tsx`)
- Full Notification Inbox `/notifications` (`apps/web/src/features/notifications/notifications-view.tsx`)

## Notification Categories

- **Implemented Operational Categories:** `TASK_DUE`, `TASK_OVERDUE`, `EVENT_REMINDER`, `ACCOUNT_SECURITY`, `MEMBERSHIP_UPDATE`, `COMPANY_ACCESS_CHANGE`, `MODULE_ACCESS_CHANGE`, `SUBSCRIPTION_NOTICE`.
- **Idempotency & Deduplication:** `workspace.reminders` stores unique `deduplication_key` values and `workspace.notifications` enforces a unique index per `(tenant_id, user_id, deduplication_key)`. Worker restarts or concurrent reminder sweeps never emit duplicate alerts.
- **Permission-Safe Navigation:** Destination routes resolve against the recipient's active workspace rights and are never pre-populated with unowned or unauthorized record previews.

## Diagram 11 — Personal Notification Delivery Flow

```mermaid
flowchart TD
    Sweep["Worker Queue: workspace-reminders"] --> Fn["SECURITY DEFINER: process_due_workspace_reminders_sweep()"]
    Fn --> Check{"Source Task/Event Active & Non-Archived?"}
    Check -->|No| Suppress["Mark Reminder CANCELLED"]
    Check -->|Yes| Pref{"Check user_preferences (taskRemindersEnabled / calendarRemindersEnabled / appNotificationsEnabled)"}
    Pref -->|Disabled| Skip["Skip Optional Non-Security Alert"]
    Pref -->|Enabled| Dedup["Insert workspace.notifications ON CONFLICT (tenant_id, user_id, deduplication_key) DO NOTHING"]
    Dedup --> UI["Employee Views Unread Badge & Marks Read / Mark All Read"]
```
