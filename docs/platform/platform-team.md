# Platform Team Management & Security Governance

Internal Console staff are governed under `/team`, `/team/invitations`, and `/team/[membershipId]` via `team.service.ts` and `SECURITY DEFINER` procedures in migration `0010`.

## Governance & Escalation Protections

- **Owner-Only Staff Provisioning (`platform.team.manage`):** Only `PLATFORM_OWNER` can invite internal operators, adjust roles, change membership statuses, or revoke invitations.
- **Invitation Onboarding (`PLATFORM_INVITATION`):** Invited staff receive an encrypted development mailbox token to set a >=15-character passphrase and complete mandatory TOTP enrollment (`/activate-account` -> `/auth/mfa/setup`) before accessing `/dashboard`.
- **Self-Lock & Last-Owner Safety:** Backend API middleware and PostgreSQL procedures reject self-demotion, self-suspension, or modifying/suspending the last active `PLATFORM_OWNER`.
- **Remote Session Revocation (`platform.sessions.revoke`):** `POST /api/v1/platform/team/:membershipId/revoke-sessions` terminates all active Console sessions for a target staff member via `identity.revoke_sessions_in_realm('PLATFORM', ...)`.

See [rbac-matrix.md](file:///Users/sachin/Desktop/Plantivo/docs/platform/rbac-matrix.md) for the complete 5-role/34-permission matrix.
