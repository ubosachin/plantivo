# Secure Administrator Bootstrap & Development Fixture Guide

Plantivo prohibits insecure public admin registration endpoints, default hardcoded passwords, and passing plaintext secrets via visible CLI arguments.

## CLI Provisioning Commands

### 1. Bootstrap Initial Platform Owner (`PLATFORM` Realm)

```bash
pnpm auth:bootstrap-platform-owner -- --name="Platform Owner" --email="owner@plantivo-domain.com"
```

- Enforces single initial `PLATFORM_OWNER` guarantee (fails cleanly if an owner already exists).
- Rejects `--password` / `-p` flags to keep credentials out of process tables and shell history.
- Creates a `PLATFORM` invitation (`24h` TTL) requiring activation via `/activate-account` and mandatory TOTP MFA enrollment before entering `/dashboard`.
- Records `PLATFORM_OWNER_BOOTSTRAPPED` audit events.

### 2. Provision Tenant Administrator (`TENANT` Realm)

```bash
pnpm auth:provision-tenant-admin -- --tenant="demo-manufacturing" --company="SYN-CO-A1" --name="Admin Name" --email="admin@example.com" --employee-id="EMP-001" [--role="ADMIN"]
```

- Validates that `tenant` exists and is not `ARCHIVED`, and that `company` belongs strictly to that `tenant`.
- Supports only tenant `ADMIN` or `OWNER` roles (cannot provision any `platform_role`).
- Issues a `TENANT_INVITATION` (`24h` TTL) with an employee identifier scoped to the validated legal company.

### 3. Synthetic Development Authentication Fixtures (Non-Production Only)

```bash
pnpm auth:seed:dev
```

- Aborts immediately if `NODE_ENV=production` or `APP_ENV=production`.
- Seeds 7 synthetic development identities across both realms:
  - `platform.owner@plantivo-dev.test` (`PLATFORM_OWNER`)
  - `platform.support@plantivo-dev.test` (`PLATFORM_SUPPORT`)
  - `tenant.admin.a@plantivo-dev.test` (`Tenant A Admin`, `EMP-A1-ADMIN`)
  - `operator.a1@plantivo-dev.test` (`Tenant A Operator`, `EMP-A1-001`)
  - `tenant.admin.b@plantivo-dev.test` (`Tenant B Admin`, `EMP-B1-ADMIN`)
  - `operator.b1@plantivo-dev.test` (`Tenant B Operator`, `EMP-SHARED-01`)
  - `multi.tenant@plantivo-dev.test` (`Multi-Tenant Employee`, `EMP-MT-A1` / `EMP-MT-B1`)
- Generates an ephemeral CSPRNG passphrase per execution unless `DEV_FIXTURE_PASSWORD` is supplied by the developer or test harness, and writes a gitignored masked fixture index (`storage/mailbox/dev-auth-fixtures.json`, mode `0600`) without storing plaintext passphrases or secrets on disk.
