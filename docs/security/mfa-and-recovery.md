# Multi-Factor Authentication (TOTP) & Recovery Codes

Plantivo uses standards-based Time-Based One-Time Passwords (`TOTP` via `otpauth`) with local QR code rendering (`qrcode`) and single-use high-entropy recovery codes.

## Policy Enforcement & Cryptographic Protection

| Control                       | Implementation Details                                                                                                                                                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Algorithm & Parameters**    | `SHA1`, `6` digits, `30`s period, `window: 1` (`+/- 30s` clock drift tolerance)                                                                                                             |
| **QR Generation**             | Generated locally inside `apps/api` as SVG/DataURI PNG (`QRCode.toDataURL`); never transmitted to third-party QR services                                                                   |
| **Secret Encryption at Rest** | AES-256-GCM envelope in `identity.mfa_factors` (`MFA_ENCRYPTION_KEY`, `MFA_ENCRYPTION_KEY_VERSION`, `MFA_PREVIOUS_ENCRYPTION_KEYS`) with AAD `${realm}:${userId}`                           |
| **Replay Protection**         | `last_accepted_time_step` column prevents reuse of an already accepted TOTP window                                                                                                          |
| **Post-Enrollment Redaction** | Active TOTP secrets and `otpauth://` payloads are never returned after confirmation and never logged                                                                                        |
| **Recovery Codes**            | `10` single-use codes formatted `XXXXX-XXXXX` from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, SHA-256 hashed in `identity.mfa_recovery_codes`, atomically consumed via `WHERE consumed_at IS NULL` |
| **Platform Console Mandate**  | Mandatory for every platform operator; `POST /api/v1/platform/auth/mfa/disable` is intentionally omitted                                                                                    |
| **Reauthentication Gate**     | `POST /mfa/replace`, `POST /mfa/recovery/regenerate`, and tenant `POST /mfa/disable` require recent authentication (`REAUTHENTICATED`)                                                      |

## Recovery Policy

- Completing `POST /reset-password` revokes sessions in the target realm while strictly preserving enrolled MFA factors.
- Lost MFA devices cannot be reset through any unauthenticated route or universal recovery password; recovery requires an out-of-band identity-verified administrative recovery workflow (consuming remaining recovery codes or revoking/re-enrolling under verified governance).

## Diagram 9 — TOTP MFA Enrollment & Single-Use Recovery Code Flow

```mermaid
flowchart TD
    Trigger["Enroll Required / User Initiated Setup"] --> SetupApi["POST /mfa/setup (Generates 20-byte CSPRNG TOTP Secret)"]
    SetupApi --> EncryptSecret["Encrypt Secret (AES-256-GCM) -> Store PENDING Row"]
    SetupApi --> LocalQR["Render Local QR DataURI + Manual Key (One-Time Return)"]
    LocalQR --> UserScan["User Scans in Authenticator App & Submits 6-Digit Code"]
    UserScan --> ConfirmApi["POST /mfa/confirm"]
    ConfirmApi --> ReplayCheck{"Valid Code & Time Step > last_accepted_time_step?"}
    ReplayCheck -->|No| Err400["400 MFA_INVALID_CODE + Increment Restriction Counter"]
    ReplayCheck -->|Yes| Activate["Promote Factor -> ACTIVE & Record Verified Time Step"]
    Activate --> GenRec["Generate 10 Single-Use Recovery Codes -> Store SHA-256 Digests"]
    GenRec --> RotateSess["Rotate / Issue MFA_VERIFIED Session + Queue MFA_ENABLED Email"]
    RotateSess --> ShowOnce["Display Recovery Codes Once (Copy / .txt Download / Acknowledgement Gate)"]
```
