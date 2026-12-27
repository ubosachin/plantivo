# Testing Strategy & Suites

Plantivo tests run against Vitest (unit + real PostgreSQL integration with least-privilege runtime roles) and Playwright (Chromium E2E across live Next.js `apps/web`, `apps/admin`, Express `apps/api`, and `pg-boss` `apps/worker` / local mailbox).

## Test Suites

- `pnpm test:unit` (`tests/unit/`): Pure unit tests covering Phase 1 domain normalization, reserved subdomains, authorization scope evaluation, entitlement/access-mode rules, branding sanitization, storage token signatures, and audit redaction, plus Phase 2 suites (`tests/unit/phase2-auth-security.test.ts`) verifying Argon2id verification & rehashing, 15+ char passphrase & compromised list policy, AES-256-GCM key rotation decryption envelopes, TOTP time-step verification & normalization, and recovery code normalization.
- `pnpm test:integration` (`tests/integration/`): Real PostgreSQL integration tests running against `plantivo_test` on restricted runtime roles (`plantivo_api`, `plantivo_worker`, `plantivo_platform_api`):
  - Phase 1 Groups A–K (`rls-isolation.test.ts`, `auth-entitlements-quotas.test.ts`, `worker-api-migration.test.ts`): Tenant/Company/Plant RLS isolation, pool context safety, white-label branding isolation, subscription entitlements, atomic concurrent quotas, storage adapters, `pg-boss` worker isolation/retries, protected API fail-closed routes, and legacy migration clone verification.
  - Phase 2 Integration Suites (`tests/integration/phase2-auth-security.test.ts`):
    - Realm credential & membership isolation (Console rejects tenant-only users; Tenant API rejects platform-only users)
    - Platform mandatory MFA login, TOTP secret encryption/replay guard, recovery code consumption & no-disable policy
    - Subdomain login, collapsing/disambiguating company Employee IDs, central multi-tenant login -> organization selection -> cross-host handoff -> session-rotating company switching
    - Persistent account/network failed login restrictions (`429`), anti-enumeration responses, CSRF token/origin enforcement
    - Password reset GET non-consumption, single-use reset consumption, session revocation, MFA preservation, invitation expiry/acceptance, and least-privilege DB role negative privilege checks
    - Encrypted email outbox queueing + worker dispatch via Nodemailer/Local Mailbox + payload clearing (`encrypted_payload IS NULL`)
- `pnpm test:e2e` (`tests/e2e/`):
  - `phase1.spec.ts` (5 tests): Customer ERP live system/DB/worker status, Tenant A & B hostname branding, Plantivo Console restricted state, unauthenticated API denial & mobile viewport.
  - `phase2.spec.ts` (7 Playwright multi-scenario specs covering Scenarios 1–8): Platform Console login + mandatory TOTP enrollment & Security separation, White-label Tenant A/B login (desktop + mobile zero overflow) + Employee ID login, Central multi-tenant selection -> cross-host handoff -> company switch, Active Devices remote revocation across independent browser contexts & Login History pagination, Forgot/Reset Password via real local mailbox without GET consumption, Real CLI `provision-tenant-admin` invitation + activation + MFA enrollment, Simultaneous isolated Platform Console + Customer ERP sessions in the same browser & TOTP login verification.
