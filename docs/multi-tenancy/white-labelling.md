# White-Label Branding Architecture

`resolvePublicBranding` resolves tenant-specific visual identity (`display_name`, hex colors, tenant-scoped `logo_object_key`, `favicon_object_key`, `login_image_object_key`, support contact) strictly for validated, active/trial tenant domains.

## Security Guarantees

1. **RLS Isolation:** `platform.tenant_branding` is protected by `FORCE ROW LEVEL SECURITY` (`tenant_id = core.current_tenant_id()`).
2. **XSS & Injection Prevention:**
   - Hex colors are validated against `^#[0-9A-Fa-f]{6}$`.
   - Object keys are validated to start with `tenants/{tenantId}/branding/` and exclude `..`, `http(s):`, `javascript:`, `data:`, and `<script>`.
   - Display names reject `<` / `>` and `javascript:`.
3. **Default Plantivo Fallback:** Platform hosts, unknown hosts, unverified domains, and suspended/archived tenants safely receive `DEFAULT_PLANTIVO_BRANDING` (`#123B36`, `#0C302C`, `#14B88A`).
