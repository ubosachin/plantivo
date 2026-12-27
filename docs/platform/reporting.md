# Operational Reporting & Audit Exports

Plantivo Console provides 10 sanitized operational reports under `/reports` and immutable administrative audit trails under `/audit-logs`.

## Security & Sanitization Controls

- **Permission-Matched Catalog:** Reports (`ORGANIZATION_DIRECTORY`, `ACTIVE_SUSPENDED`, `SUBSCRIPTIONS_RENEWALS`, `TRIAL_EXPIRY`, `MODULE_ADOPTION`, `USAGE_UTILIZATION`, `PENDING_ADMIN_INVITES`, `AUDIT_SUMMARY`, `SECURITY_SUMMARY`, `BACKGROUND_JOBS`) are gated per caller permissions; unauthorized users never receive previews or downloads.
- **Spreadsheet Formula Neutralization:** CSV and `.xlsx` export generators (`spreadsheet-writer.ts`) neutralize leading `=`, `+`, `-`, `@`, `\t`, and `\r` characters to prevent CSV/Excel injection.
- **Scoped Storage & Retention:** Generated `.csv` / `.xlsx` files are stored privately via `@plantivo/tenancy` (`buildPlatformExportObjectKey`) and tracked in `platform.platform_exports`.
- **Append-Only Audit Trail (`/audit-logs`):** `audit.platform_audit_logs` denies runtime `UPDATE`/`DELETE` and applies `sanitizeAuditMetadata()` so credentials, reset tokens, TOTP seeds, and recovery codes are never surfaced.

## Diagram 11 — Immutable Platform Audit Logging

```mermaid
flowchart LR
    Action["Console API Mutation"] --> DeriveActor["Derive actor_user_id from Validated Session"]
    DeriveActor --> Sanitize["sanitizeAuditMetadata() (Redact Secrets/Tokens)"]
    Sanitize --> Append["INSERT INTO audit.platform_audit_logs (Append-Only)"]
    Append --> Viewer["/audit-logs Filtered Table, Before/After Drawer & Safe CSV Export"]
```

## Diagram 12 — Operational Report Generation & Export

```mermaid
flowchart TD
    Req["POST /api/v1/platform/reports/:reportCode/export (csv | xlsx)"] --> Auth{"platform.reports.export Granted?"}
    Auth -->|No| R403["403 FORBIDDEN"]
    Auth -->|Yes| Query["Run Sanitized Aggregate Query & Formula Escape"]
    Query --> Write["Save CSV or OpenXML XLSX via @plantivo/tenancy Storage"]
    Write --> Meta["Insert platform.platform_exports + Record PLATFORM_REPORT_EXPORTED Audit"]
    Meta --> Down["Return Signed Download URL (/exports/:exportId/download)"]
```
