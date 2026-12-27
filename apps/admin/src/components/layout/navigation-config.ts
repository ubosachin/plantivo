import type { PlatformPermissionCode } from "@plantivo/contracts";
import {
  Activity,
  BarChart3,
  Bell,
  Boxes,
  Building2,
  CreditCard,
  FileSpreadsheet,
  Gauge,
  Globe,
  KeyRound,
  LayoutDashboard,
  Palette,
  ScrollText,
  ServerCog,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
  UserCog,
  Users,
  type LucideIcon,
} from "lucide-react";

export interface ConsoleNavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  requiredPermission?: PlatformPermissionCode | undefined;
  matchPrefixes?: string[] | undefined;
}

export interface ConsoleNavSection {
  sectionLabel: string;
  items: ConsoleNavItem[];
}

export const CONSOLE_NAV_SECTIONS: readonly ConsoleNavSection[] = [
  {
    sectionLabel: "Overview",
    items: [
      {
        label: "Dashboard",
        href: "/dashboard",
        icon: LayoutDashboard,
        requiredPermission: "platform.dashboard.read",
      },
      {
        label: "Analytics",
        href: "/analytics",
        icon: BarChart3,
        requiredPermission: "platform.dashboard.read",
      },
    ],
  },
  {
    sectionLabel: "Customer Management",
    items: [
      {
        label: "Organizations",
        href: "/organizations",
        icon: Building2,
        requiredPermission: "platform.tenants.read",
        matchPrefixes: ["/organizations"],
      },
      {
        label: "Client Administrators",
        href: "/client-administrators",
        icon: UserCheck,
        requiredPermission: "platform.tenant_admins.read",
      },
      {
        label: "Domains",
        href: "/domains",
        icon: Globe,
        requiredPermission: "platform.domains.read",
      },
      {
        label: "Branding",
        href: "/branding",
        icon: Palette,
        requiredPermission: "platform.branding.read",
      },
    ],
  },
  {
    sectionLabel: "Commercial",
    items: [
      {
        label: "Subscriptions",
        href: "/subscriptions",
        icon: CreditCard,
        requiredPermission: "platform.subscriptions.read",
      },
      {
        label: "Modules",
        href: "/modules",
        icon: Boxes,
        requiredPermission: "platform.modules.read",
        matchPrefixes: ["/modules"],
      },
      {
        label: "Entitlements",
        href: "/entitlements",
        icon: SlidersHorizontal,
        requiredPermission: "platform.modules.read",
      },
      {
        label: "Usage & Limits",
        href: "/usage",
        icon: Gauge,
        requiredPermission: "platform.usage.read",
      },
    ],
  },
  {
    sectionLabel: "Platform Operations",
    items: [
      {
        label: "Platform Team",
        href: "/team",
        icon: Users,
        requiredPermission: "platform.team.read",
        matchPrefixes: ["/team"],
      },
      {
        label: "Notifications",
        href: "/notifications",
        icon: Bell,
        requiredPermission: "platform.notifications.read",
      },
      {
        label: "Reports",
        href: "/reports",
        icon: FileSpreadsheet,
        requiredPermission: "platform.reports.read",
      },
    ],
  },
  {
    sectionLabel: "Security",
    items: [
      {
        label: "Security Centre",
        href: "/security",
        icon: ShieldCheck,
        requiredPermission: "platform.security.read",
      },
      {
        label: "Active Sessions",
        href: "/settings/sessions",
        icon: KeyRound,
        matchPrefixes: ["/settings/sessions", "/settings/login-history"],
      },
      {
        label: "Audit Logs",
        href: "/audit-logs",
        icon: ScrollText,
        requiredPermission: "platform.audit.read",
      },
    ],
  },
  {
    sectionLabel: "System",
    items: [
      {
        label: "System Health",
        href: "/system/health",
        icon: Activity,
        requiredPermission: "platform.system.read",
      },
      {
        label: "Background Jobs",
        href: "/system/jobs",
        icon: ServerCog,
        requiredPermission: "platform.system.read",
      },
      {
        label: "Platform Settings",
        href: "/settings/platform",
        icon: Settings,
        requiredPermission: "platform.settings.read",
      },
    ],
  },
  {
    sectionLabel: "Account",
    items: [
      {
        label: "My Profile",
        href: "/profile",
        icon: UserCog,
      },
      {
        label: "Account Security",
        href: "/settings/security",
        icon: ShieldCheck,
      },
    ],
  },
];

export interface BreadcrumbSegment {
  label: string;
  href?: string | undefined;
}

const PATH_LABELS: Record<string, string> = {
  dashboard: "Dashboard",
  analytics: "Analytics",
  organizations: "Organizations",
  new: "Provision Organization",
  edit: "Edit Metadata",
  "client-administrators": "Client Administrators",
  domains: "Domain Registry",
  branding: "Branding Overview",
  subscriptions: "Subscriptions",
  modules: "Module Registry",
  entitlements: "Tenant Entitlements",
  usage: "Usage & Quota Limits",
  team: "Platform Team",
  invitations: "Staff Invitations",
  notifications: "Notifications",
  reports: "Operational Reports",
  security: "Security Centre",
  "audit-logs": "Audit Logs",
  system: "System",
  health: "System Health",
  jobs: "Background Jobs",
  settings: "Settings",
  platform: "Platform Settings",
  sessions: "Active Sessions",
  "login-history": "Login History",
  profile: "My Profile",
};

export function resolveBreadcrumbs(pathname: string): BreadcrumbSegment[] {
  const parts = pathname.split("/").filter(Boolean);
  const crumbs: BreadcrumbSegment[] = [{ label: "Console", href: "/dashboard" }];
  const nonRoutablePrefixes = new Set(["system", "settings"]);

  let cumulative = "";
  parts.forEach((seg, idx) => {
    cumulative += `/${seg}`;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(seg);
    const label = isUuid ? "Details" : (PATH_LABELS[seg] ?? seg.replace(/-/g, " "));
    const isLast = idx === parts.length - 1;
    crumbs.push(isLast || nonRoutablePrefixes.has(seg) ? { label } : { label, href: cumulative });
  });

  return crumbs;
}
