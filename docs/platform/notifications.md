# Operational Notification Centre & Worker Sweep

In-app platform alerts keep Console operators informed of trial expirations, upcoming subscription renewals, high quota utilization, security events, and job failures without external WebSocket services.

## Architecture (`apps/worker` + TanStack Query Polling)

- **Automated Worker Sweep (`0011`):** `apps/worker` runs `runPlatformNotificationSweep()` on the `pgboss` `platform-notifications` queue, executing `platform.generate_platform_notifications_sweep()`.
- **Deduplication (`uq_platform_notifications_dedup`):** Periodic sweeps compute deterministic deduplication keys per event and period so repeated worker runs never flood operator inboxes.
- **Per-Operator Read State (`platform.platform_notification_recipients`):** Each eligible Console member holds independent read timestamps (`markNotificationRead`, `markAllNotificationsRead`), polled lightly at `30s` intervals in the sticky header bell dropdown.

## Diagram 10 — Automated Notification Processing

```mermaid
flowchart LR
    Worker["apps/worker (platform-notifications Queue)"] --> Sweep["platform.generate_platform_notifications_sweep()"]
    Sweep --> Check["Inspect Trial Expiries, Subscriptions & Quota Thresholds"]
    Check --> Dedup["INSERT ... ON CONFLICT DO NOTHING (deduplication_key)"]
    Dedup --> Recipients["Fan Out platform_notification_recipients By Target Roles"]
    Recipients --> Bell["Console NotificationDropdown + /notifications Page"]
```
