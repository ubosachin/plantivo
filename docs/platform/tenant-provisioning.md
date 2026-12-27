# Tenant Provisioning Workflow

New customer workspaces are created at `/organizations/new` through a 5-step wizard backed by `ProvisioningService` ([provisioning.service.ts](file:///Users/sachin/Desktop/Plantivo/apps/api/src/modules/platform/provisioning/provisioning.service.ts)) and `platform.provision_tenant_workspace(...)` ([0010](file:///Users/sachin/Desktop/Plantivo/packages/database/drizzle/0010_phase3_platform_procedures_rls_grants.sql)).

## 5-Step Wizard & Atomicity

1. **Organization Details:** Identity, industry vertical, locale/currency, and official contact email/phone.
2. **Workspace Configuration:** Live subdomain availability check (`GET /api/v1/platform/tenants/check-availability`), initial company name/code, and initial status (`TRIAL` or `ACTIVE`).
3. **Subscription Configuration:** Versioned plan assignment (`platform.plan_versions`), effective/trial period dates, and live preview of plan modules and limits.
4. **Initial Administrator:** Client administrator details, company-scoped Employee ID, role (`ADMIN` or `OWNER`), and `TENANT_INVITATION` outbox generation (no preset permanent passwords).
5. **Review & Confirm:** Displays all sections with `Edit` jump links, idempotency key protection (`platform.provisioning_operations`), and recent password reauthentication enforcement.

## Diagram 4 — Organization Creation Transaction

```mermaid
flowchart TD
    Start["Submit 5-Step Wizard (With Idempotency Key)"] --> Reauth{"Reauth & Permission Valid?"}
    Reauth -->|No| ReauthDlg["403 REAUTHENTICATION_REQUIRED -> ReauthModal"]
    Reauth -->|Yes| CheckKey{"Existing Idempotency Key?"}
    CheckKey -->|"Matched Completed"| ReturnCached["Return Existing Provisioned Tenant Summary"]
    CheckKey -->|"New Key"| Tx["BEGIN TRANSACTION: platform.provision_tenant_workspace()"]
    Tx --> Inserts["Insert Tenant, Company, Domain, Branding, Subscription, Limits, Admin & Invite"]
    Inserts --> Audit["Insert tenant_status_history + platform_audit_logs + COMMIT"]
    Audit -->|Failure| Rollback["ROLLBACK (Zero Partial Tenants Created)"]
    Audit -->|Success| Mail["Post-Commit Enqueue TENANT_INVITATION Email"]
```
