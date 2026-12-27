# Asynchronous Authentication Email Dispatch (Worker & SMTP / Local Mailbox)

Plantivo dispatches authentication emails (`PLATFORM_INVITATION`, `TENANT_INVITATION`, `ACCOUNT_ACTIVATED`, `PASSWORD_RESET`, `PASSWORD_CHANGED`, `NEW_DEVICE_SIGNIN`, `MFA_ENABLED`) asynchronously so HTTP endpoints remain fast and immune to SMTP network hiccups, while protecting sensitive one-time links in transit and at rest.

## Delivery Drivers & Configuration

| Driver               | Environment Usage                                 | Mechanism & Artifacts                                                                                                            |
| -------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `EMAIL_DRIVER=local` | Host local development & Playwright E2E           | Writes structured JSON files (mode `0600`) inside `LOCAL_MAILBOX_PATH` (`./storage/mailbox`, gitignored except `.gitkeep`)       |
| `EMAIL_DRIVER=smtp`  | Docker Compose (with `Mailpit`) & Production SMTP | Uses `nodemailer` (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM_ADDRESS`, `SMTP_FROM_NAME`) |

## Encrypted Outbox Hygiene

- When queueing a notification inside a database transaction (`queueAuthEmailNotification`), `apps/api` encrypts recipient and rendered body/action URLs using AES-256-GCM (`MFA_ENCRYPTION_KEY`) before writing to `jobs.email_deliveries` and masks `recipient_hint` (`op***@domain.com`).
- `apps/worker` dequeues from the `pg-boss` queue `send-auth-email` (migration `0006`: `retryLimit: 3`, `retryDelay: 5`), decrypts the payload, delivers via Nodemailer or Local Mailbox, marks `status = 'sent'`, and clears `encrypted_payload = NULL` so sensitive activation/reset links are never permanently retained in `jobs.email_deliveries`.
- Inside `docker-compose.yml`, the `mailpit` service (`axllent/mailpit:v1.24`) exposes SMTP on port `1025` inside `plantivo_internal` and the web inspection UI / HTTP API on `127.0.0.1:8025`.

## Diagram 14 — Asynchronous Email Dispatch Architecture

```mermaid
flowchart LR
    ApiTx["apps/api Service Transaction"] -->|"Encrypt Payload (AES-256-GCM)"| Outbox["jobs.email_deliveries (status = 'queued')"]
    ApiTx -->|"boss.send('send-auth-email')"| PgBoss["pgboss Schema (send-auth-email Queue)"]
    Worker["apps/worker (apps/worker/src/mailer.ts)"] -->|"Dequeue Job"| PgBoss
    Worker -->|"Decrypt Payload"| Outbox
    Worker -->|"EMAIL_DRIVER = smtp"| SMTP["Nodemailer -> Mailpit (:1025) / Production SMTP"]
    Worker -->|"EMAIL_DRIVER = local"| Mailbox["Local JSON Mailbox (storage/mailbox/*.json)"]
    Worker -->|"Clear encrypted_payload = NULL + status = 'sent'"| Outbox
```
