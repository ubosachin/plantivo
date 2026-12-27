# Global Platform Settings

Global Plantivo defaults and read-only platform security policy summaries are managed at `/settings/platform` (`GET /api/v1/platform/settings`, `PATCH /api/v1/platform/settings`, `GET /api/v1/platform/settings/history`).

## Configurable vs Deployment-Enforced Controls

- **Mutable Typed Settings (`platform.platform_settings` JSONB with `version` lock):**
  - `general`: Product display name, support email, support phone, default timezone, default language, default currency, date display preference.
  - `organization_defaults`: Default trial plan code (`STARTER` / `PROFESSIONAL` / `ENTERPRISE` / `CUSTOM`), trial duration days, usage warning threshold %, default locale/timezone.
  - `notifications`: Trial reminder lead days, subscription expiry reminder lead days, usage warning threshold %, job failure & security alert toggles.
- **Read-Only Minimum Security Baseline:**
  - Mandatory platform MFA enforcement, idle/absolute Console & ERP session timeouts, sensitive reauthentication windows, and minimum passphrase policy lengths (15+ chars) remain read-only reflections of `identity.authentication_policies` / environment configuration so settings edits cannot weaken cryptographic or session security minimums, nor expose DB/SMTP/encryption secrets.
- **Settings History & Reauthentication:** Every `PATCH /api/v1/platform/settings` requires `platform.settings.update` (`PLATFORM_OWNER`), recent password reauthentication (`REAUTHENTICATION_REQUIRED`), a mandatory reason, and appends a full before/after JSON diff into `platform.platform_setting_history`.
