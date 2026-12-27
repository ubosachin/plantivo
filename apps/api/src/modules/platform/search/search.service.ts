import { PLATFORM_ROLE_PERMISSIONS } from "@plantivo/authorization";
import type {
  DomainVerificationStatus,
  GlobalSearchResult,
  ModuleCode,
  PlatformPermissionCode,
  PlatformRole,
  SubscriptionStatus,
  TenantStatus,
} from "@plantivo/contracts";
import { withUserTransaction } from "@plantivo/database";
import type { Pool } from "pg";

interface ConsoleNavTarget {
  title: string;
  section: string;
  href: string;
  requiredPermission: PlatformPermissionCode;
  keywords: string;
}

const CONSOLE_NAV_SEARCH_TARGETS: ConsoleNavTarget[] = [
  {
    title: "Dashboard",
    section: "Overview",
    href: "/dashboard",
    requiredPermission: "platform.dashboard.read",
    keywords: "dashboard kpis overview metrics",
  },
  {
    title: "Analytics",
    section: "Overview",
    href: "/analytics",
    requiredPermission: "platform.dashboard.read",
    keywords: "analytics trends charts distribution",
  },
  {
    title: "Organizations",
    section: "Customer Management",
    href: "/organizations",
    requiredPermission: "platform.tenants.read",
    keywords: "organizations tenants companies directory",
  },
  {
    title: "Create Organization",
    section: "Customer Management",
    href: "/organizations/new",
    requiredPermission: "platform.tenants.create",
    keywords: "create provision onboard new tenant organization",
  },
  {
    title: "Client Administrators",
    section: "Customer Management",
    href: "/client-administrators",
    requiredPermission: "platform.tenant_admins.read",
    keywords: "administrators client admins invitations",
  },
  {
    title: "Domains",
    section: "Customer Management",
    href: "/domains",
    requiredPermission: "platform.domains.read",
    keywords: "domains custom domain subdomain host",
  },
  {
    title: "Branding",
    section: "Customer Management",
    href: "/branding",
    requiredPermission: "platform.branding.read",
    keywords: "branding white label colors logo",
  },
  {
    title: "Subscriptions",
    section: "Commercial",
    href: "/subscriptions",
    requiredPermission: "platform.subscriptions.read",
    keywords: "subscriptions plans renewals expiry",
  },
  {
    title: "Modules",
    section: "Commercial",
    href: "/modules",
    requiredPermission: "platform.modules.read",
    keywords: "modules erp registry dependencies",
  },
  {
    title: "Entitlements",
    section: "Commercial",
    href: "/entitlements",
    requiredPermission: "platform.modules.read",
    keywords: "entitlements overrides add-ons enable disable",
  },
  {
    title: "Usage & Limits",
    section: "Commercial",
    href: "/usage",
    requiredPermission: "platform.usage.read",
    keywords: "usage quotas limits storage seats",
  },
  {
    title: "Platform Team",
    section: "Platform Operations",
    href: "/team",
    requiredPermission: "platform.team.read",
    keywords: "team staff platform members owners admins",
  },
  {
    title: "Notifications",
    section: "Platform Operations",
    href: "/notifications",
    requiredPermission: "platform.notifications.read",
    keywords: "notifications alerts inbox",
  },
  {
    title: "Reports",
    section: "Platform Operations",
    href: "/reports",
    requiredPermission: "platform.reports.read",
    keywords: "reports exports csv xlsx compliance",
  },
  {
    title: "Security Centre",
    section: "Security",
    href: "/security",
    requiredPermission: "platform.security.read",
    keywords: "security events mfa sessions",
  },
  {
    title: "Active Sessions",
    section: "Security",
    href: "/settings/sessions",
    requiredPermission: "platform.dashboard.read",
    keywords: "active devices sessions revoke",
  },
  {
    title: "Audit Logs",
    section: "Security",
    href: "/audit-logs",
    requiredPermission: "platform.audit.read",
    keywords: "audit logs history immutable",
  },
  {
    title: "System Health",
    section: "System",
    href: "/system/health",
    requiredPermission: "platform.system.read",
    keywords: "system health postgres migrations worker",
  },
  {
    title: "Background Jobs",
    section: "System",
    href: "/system/jobs",
    requiredPermission: "platform.system.read",
    keywords: "jobs pgboss worker retry queues",
  },
  {
    title: "Platform Settings",
    section: "System",
    href: "/settings/platform",
    requiredPermission: "platform.settings.read",
    keywords: "platform settings config defaults",
  },
  {
    title: "Account Security",
    section: "Account",
    href: "/settings/security",
    requiredPermission: "platform.dashboard.read",
    keywords: "account security mfa passphrase recovery codes",
  },
];

export async function executeGlobalSearch(params: {
  platformPool: Pool;
  actorUserId: string;
  actorRole: PlatformRole;
  query: string;
}): Promise<GlobalSearchResult> {
  const q = params.query.trim();
  const perms = new Set(PLATFORM_ROLE_PERMISSIONS[params.actorRole]);

  const navigation = CONSOLE_NAV_SEARCH_TARGETS.filter(
    (item) =>
      perms.has(item.requiredPermission) &&
      (item.title.toLowerCase().includes(q.toLowerCase()) ||
        item.section.toLowerCase().includes(q.toLowerCase()) ||
        item.keywords.includes(q.toLowerCase())),
  )
    .slice(0, 6)
    .map((n) => ({ title: n.title, section: n.section, href: n.href }));

  if (q.length < 2) {
    return {
      query: q,
      groups: {
        organizations: [],
        administrators: [],
        domains: [],
        subscriptions: [],
        modules: [],
        navigation,
      },
    };
  }

  const pattern = `%${q.toLowerCase()}%`;

  return withUserTransaction(params.platformPool, params.actorUserId, async ({ client }) => {
    const [orgsRes, adminsRes, domainsRes, subsRes, modsRes] = await Promise.all([
      perms.has("platform.tenants.read")
        ? client.query<{
            id: string;
            tenant_code: string;
            display_name: string;
            status: TenantStatus;
          }>(
            `SELECT id, tenant_code, display_name, status
             FROM platform.tenants
             WHERE lower(display_name) LIKE $1 OR lower(tenant_code) LIKE $1 OR lower(slug) LIKE $1
             ORDER BY display_name ASC LIMIT 6`,
            [pattern],
          )
        : Promise.resolve({ rows: [] }),
      perms.has("platform.tenant_admins.read")
        ? client.query<{
            user_id: string;
            display_name: string;
            normalized_email: string;
            tenant_id: string;
            tenant_name: string;
          }>(`SELECT * FROM platform.list_tenant_admin_directory(NULL)`)
        : Promise.resolve({ rows: [] }),
      perms.has("platform.domains.read")
        ? client.query<{
            id: string;
            hostname: string;
            tenant_id: string;
            tenant_name: string;
            verification_status: DomainVerificationStatus;
          }>(
            `SELECT td.id, td.hostname, td.tenant_id, t.display_name AS tenant_name, td.verification_status
             FROM platform.tenant_domains td
             INNER JOIN platform.tenants t ON t.id = td.tenant_id
             WHERE lower(td.hostname) LIKE $1
             ORDER BY td.hostname ASC LIMIT 6`,
            [pattern],
          )
        : Promise.resolve({ rows: [] }),
      perms.has("platform.subscriptions.read")
        ? client.query<{
            id: string;
            tenant_id: string;
            tenant_name: string;
            plan_name: string;
            subscription_status: SubscriptionStatus;
          }>(
            `SELECT s.id, s.tenant_id, t.display_name AS tenant_name, p.name AS plan_name, s.subscription_status
             FROM platform.subscriptions s
             INNER JOIN platform.tenants t ON t.id = s.tenant_id
             INNER JOIN platform.plan_versions pv ON pv.id = s.plan_version_id
             INNER JOIN platform.plans p ON p.id = pv.plan_id
             WHERE lower(t.display_name) LIKE $1 OR lower(p.name) LIKE $1 OR lower(p.plan_code) LIKE $1
             ORDER BY s.created_at DESC LIMIT 6`,
            [pattern],
          )
        : Promise.resolve({ rows: [] }),
      perms.has("platform.modules.read")
        ? client.query<{ id: string; module_code: ModuleCode; name: string; category: string }>(
            `SELECT id, module_code, name, category
             FROM platform.modules
             WHERE lower(module_code) LIKE $1 OR lower(name) LIKE $1 OR lower(category) LIKE $1
             ORDER BY name ASC LIMIT 6`,
            [pattern],
          )
        : Promise.resolve({ rows: [] }),
    ]);

    const lowerQ = q.toLowerCase();
    const matchedAdmins = adminsRes.rows
      .filter(
        (a) =>
          a.display_name.toLowerCase().includes(lowerQ) ||
          a.normalized_email.toLowerCase().includes(lowerQ) ||
          a.tenant_name.toLowerCase().includes(lowerQ),
      )
      .slice(0, 6);

    return {
      query: q,
      groups: {
        organizations: orgsRes.rows.map((o) => ({
          tenantId: o.id,
          tenantCode: o.tenant_code,
          displayName: o.display_name,
          status: o.status,
          href: `/organizations/${o.id}`,
        })),
        administrators: matchedAdmins.map((a) => ({
          userId: a.user_id,
          displayName: a.display_name,
          email: a.normalized_email,
          tenantId: a.tenant_id,
          tenantName: a.tenant_name,
          href: `/organizations/${a.tenant_id}?tab=administrators`,
        })),
        domains: domainsRes.rows.map((d) => ({
          domainId: d.id,
          hostname: d.hostname,
          tenantId: d.tenant_id,
          tenantName: d.tenant_name,
          verificationStatus: d.verification_status,
          href: `/domains`,
        })),
        subscriptions: subsRes.rows.map((s) => ({
          subscriptionId: s.id,
          tenantId: s.tenant_id,
          tenantName: s.tenant_name,
          planName: s.plan_name,
          subscriptionStatus: s.subscription_status,
          href: `/subscriptions`,
        })),
        modules: modsRes.rows.map((m) => ({
          moduleId: m.id,
          moduleCode: m.module_code,
          name: m.name,
          category: m.category,
          href: `/modules/${m.id}`,
        })),
        navigation,
      },
    };
  });
}
