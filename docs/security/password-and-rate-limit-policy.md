# Password Hashing, Passphrase Policy & Persistent Rate Limiting

## Argon2id Hashing Configuration

All credential hashing across `PLATFORM` and `TENANT` realms runs through `argon2` (`argon2id`) inside `apps/api/src/modules/auth/shared/passwords/password.service.ts`:

| Parameter                  | Configurable Env Var        | Enforced Minimum / Default     |
| -------------------------- | --------------------------- | ------------------------------ |
| **Variant**                | Fixed                       | `argon2id`                     |
| **Memory Cost**            | `PASSWORD_HASH_MEMORY_KIB`  | Minimum `19456` KiB (`19 MiB`) |
| **Time Cost (Iterations)** | `PASSWORD_HASH_ITERATIONS`  | Minimum `2`                    |
| **Parallelism**            | `PASSWORD_HASH_PARALLELISM` | Minimum `1`                    |

`needsPasswordRehash()` enables seamless hash parameter upgrades on subsequent successful logins.

## Passphrase Policy (`packages/validation/src/auth.ts`)

- **Length:** Minimum `15` characters (`PASSWORD_MIN_LENGTH = 15`), maximum `128` characters (`PASSWORD_MAX_LENGTH = 128`).
- **Passphrases Supported:** Spaces and Unicode characters are explicitly supported without silent truncation; only NUL (`\u0000`) control characters are rejected. Password managers and clipboard paste are unrestricted.
- **Compromised Passphrase Filtering:** `isCommonCompromisedPassword()` rejects known weak/compromised passphrases locally (zero external transmission of candidate passwords) alongside email/employee-ID equality checks and low-uniqueness repeated character strings.

## Persistent Rate Limiting & Anti-Enumeration

Auth failures persist inside PostgreSQL (`identity.login_restrictions`), ensuring limits hold across container restarts and parallel requests:

- **Tracked Scopes:** `ACCOUNT`, `MFA`, `PASSWORD_RESET`, `INVITATION`, `REAUTHENTICATION`, `NETWORK`
- **Default Threshold & Duration:** `5` failures (`LOGIN_FAILURE_THRESHOLD`) triggers a temporary `15`-minute restriction (`LOGIN_RESTRICTION_MINUTES`), returning `429 AUTH_TEMPORARILY_RESTRICTED` with `retryAt` metadata.
- **Atomic Updates:** Handled via `identity.check_login_restriction`, `identity.record_login_failure`, and `identity.clear_login_restriction` (`SECURITY DEFINER` with safe explicit `search_path`).
- **Anti-Enumeration:** Login, forgot-password, and unknown identifier checks always return generic responses without disclosing email registration, employee ID existence, or admin identities.
