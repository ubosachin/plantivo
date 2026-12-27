# Global Search & Command Palette

UI: `Cmd/Ctrl+K` Global Search Command Palette (`apps/web/src/components/layout/command-palette.tsx`) backed by `GET /api/v1/tenant/workspace/search`.

## Security & Isolation Guarantees

1. **Multi-Group Scoped Results:** Groups matching hits across Authorized Navigation, Active Modules, Personal Tasks, Personal Calendar Events, Personal Notes, Pinned Favorites, and Help Articles.
2. **PostgreSQL Indexed Lookup:** Queries execute inside `withTenantTransaction` under PostgreSQL `FORCE ROW LEVEL SECURITY` scoped simultaneously to `tenant_id`, active `company_id`, `plant_id`, and `owner_user_id = current_user_id()`.
3. **Cache Purge on Switch:** Recent search history is stored under a tenant+company+user composite `sessionStorage` key (`plantivo_erp_recent_search_{tenantId}_{companyId}_{userId}`) and cleared cleanly whenever company context switches or session logs out.
4. **Future Provider Extensibility:** Search contracts keep result groups typed cleanly so Phase 5+ ERP providers (Customers, Vendors, Projects, Quotations, Purchase Orders) plug in strictly behind RBAC & Module Entitlement checks without client shell changes.
