import type { AuthorizedPlantOption } from "./auth.js";
import type { ModuleCode, SubscriptionAccessMode, SubscriptionStatus } from "./entitlements.js";

export type NavigationSectionId =
  | "HOME"
  | "ADMINISTRATION"
  | "MASTERS"
  | "CRM_SALES"
  | "PROJECTS"
  | "ENGINEERING"
  | "PURCHASE"
  | "INVENTORY"
  | "PRODUCTION"
  | "QUALITY"
  | "SCRAP_MAINTENANCE"
  | "DISPATCH"
  | "SITE_ERECTION"
  | "FINANCE"
  | "HRMS"
  | "DOCUMENTS"
  | "REPORTS"
  | "SETTINGS";

export type NavigationImplementationStatus = "AVAILABLE" | "PLANNED" | "DISABLED";

export interface NavigationRegistryEntry {
  key: string;
  label: string;
  section: NavigationSectionId;
  sectionLabel: string;
  route: string;
  iconName: string;
  parentKey: string | null;
  sortOrder: number;
  moduleCode: ModuleCode;
  requiredPermissions: readonly string[];
  requiredFeatureFlags: readonly string[];
  implementationStatus: NavigationImplementationStatus;
  badgeSource: "OPEN_TASKS" | "UNREAD_NOTIFICATIONS" | "UPCOMING_EVENTS" | null;
  keywords: readonly string[];
  favoriteEligible: boolean;
  matchPrefixes?: readonly string[] | undefined;
}

const planned = (
  key: string,
  label: string,
  section: NavigationSectionId,
  sectionLabel: string,
  route: string,
  iconName: string,
  sortOrder: number,
  moduleCode: ModuleCode,
  requiredPermissions: readonly string[],
  keywords: readonly string[],
): NavigationRegistryEntry => ({
  key,
  label,
  section,
  sectionLabel,
  route,
  iconName,
  parentKey: null,
  sortOrder,
  moduleCode,
  requiredPermissions,
  requiredFeatureFlags: [],
  implementationStatus: "PLANNED",
  badgeSource: null,
  keywords,
  favoriteEligible: false,
});

export const WORKSPACE_NAVIGATION_REGISTRY: readonly NavigationRegistryEntry[] = [
  // ---------------------------------------------------------------------------
  // HOME (Phase 4 Active Destinations)
  // ---------------------------------------------------------------------------
  {
    key: "home.dashboard",
    label: "Dashboard",
    section: "HOME",
    sectionLabel: "Home",
    route: "/dashboard",
    iconName: "LayoutDashboard",
    parentKey: null,
    sortOrder: 10,
    moduleCode: "CORE",
    requiredPermissions: ["core.tenant.read"],
    requiredFeatureFlags: [],
    implementationStatus: "AVAILABLE",
    badgeSource: null,
    keywords: ["dashboard", "overview", "home", "kpi", "analytics"],
    favoriteEligible: true,
  },
  {
    key: "home.workspace",
    label: "My Workspace",
    section: "HOME",
    sectionLabel: "Home",
    route: "/workspace",
    iconName: "Briefcase",
    parentKey: null,
    sortOrder: 20,
    moduleCode: "CORE",
    requiredPermissions: ["core.tenant.read"],
    requiredFeatureFlags: [],
    implementationStatus: "AVAILABLE",
    badgeSource: null,
    keywords: ["workspace", "productivity", "today", "hub"],
    favoriteEligible: true,
  },
  {
    key: "home.modules",
    label: "Modules Launcher",
    section: "HOME",
    sectionLabel: "Home",
    route: "/workspace/modules",
    iconName: "Grid2x2",
    parentKey: null,
    sortOrder: 25,
    moduleCode: "CORE",
    requiredPermissions: ["core.tenant.read"],
    requiredFeatureFlags: [],
    implementationStatus: "AVAILABLE",
    badgeSource: null,
    keywords: ["modules", "apps", "launcher", "applications"],
    favoriteEligible: true,
  },
  {
    key: "home.tasks",
    label: "My Tasks",
    section: "HOME",
    sectionLabel: "Home",
    route: "/tasks",
    iconName: "CheckSquare",
    parentKey: null,
    sortOrder: 30,
    moduleCode: "CORE",
    requiredPermissions: ["core.tenant.read"],
    requiredFeatureFlags: [],
    implementationStatus: "AVAILABLE",
    badgeSource: "OPEN_TASKS",
    keywords: ["tasks", "todo", "kanban", "deadlines", "checklist"],
    favoriteEligible: true,
    matchPrefixes: ["/tasks"],
  },
  {
    key: "home.calendar",
    label: "Calendar",
    section: "HOME",
    sectionLabel: "Home",
    route: "/calendar",
    iconName: "Calendar",
    parentKey: null,
    sortOrder: 40,
    moduleCode: "CORE",
    requiredPermissions: ["core.tenant.read"],
    requiredFeatureFlags: [],
    implementationStatus: "AVAILABLE",
    badgeSource: "UPCOMING_EVENTS",
    keywords: ["calendar", "schedule", "events", "meetings", "deadlines"],
    favoriteEligible: true,
  },
  {
    key: "home.notes",
    label: "Personal Notes",
    section: "HOME",
    sectionLabel: "Home",
    route: "/workspace/notes",
    iconName: "StickyNote",
    parentKey: null,
    sortOrder: 45,
    moduleCode: "CORE",
    requiredPermissions: ["core.tenant.read"],
    requiredFeatureFlags: [],
    implementationStatus: "AVAILABLE",
    badgeSource: null,
    keywords: ["notes", "scratchpad", "memo", "reminders"],
    favoriteEligible: true,
  },
  {
    key: "home.notifications",
    label: "Notifications",
    section: "HOME",
    sectionLabel: "Home",
    route: "/notifications",
    iconName: "Bell",
    parentKey: null,
    sortOrder: 50,
    moduleCode: "CORE",
    requiredPermissions: ["core.tenant.read"],
    requiredFeatureFlags: [],
    implementationStatus: "AVAILABLE",
    badgeSource: "UNREAD_NOTIFICATIONS",
    keywords: ["notifications", "alerts", "inbox", "unread"],
    favoriteEligible: true,
  },
  {
    key: "home.favorites",
    label: "Favorites",
    section: "HOME",
    sectionLabel: "Home",
    route: "/favorites",
    iconName: "Star",
    parentKey: null,
    sortOrder: 60,
    moduleCode: "CORE",
    requiredPermissions: ["core.tenant.read"],
    requiredFeatureFlags: [],
    implementationStatus: "AVAILABLE",
    badgeSource: null,
    keywords: ["favorites", "bookmarks", "pinned", "shortcuts"],
    favoriteEligible: false,
  },
  {
    key: "home.activity",
    label: "Recent Activity",
    section: "HOME",
    sectionLabel: "Home",
    route: "/activity",
    iconName: "Activity",
    parentKey: null,
    sortOrder: 70,
    moduleCode: "CORE",
    requiredPermissions: ["core.tenant.read"],
    requiredFeatureFlags: [],
    implementationStatus: "AVAILABLE",
    badgeSource: null,
    keywords: ["activity", "timeline", "history", "events"],
    favoriteEligible: true,
  },

  // ---------------------------------------------------------------------------
  // ADMINISTRATION (Registered Extensible Metadata — Phase 5+)
  // ---------------------------------------------------------------------------
  planned(
    "admin.org",
    "Organization Profile",
    "ADMINISTRATION",
    "Administration",
    "/admin/organization",
    "Building2",
    10,
    "CORE",
    ["core.tenant.update"],
    ["organization"],
  ),
  planned(
    "admin.companies",
    "Companies",
    "ADMINISTRATION",
    "Administration",
    "/admin/companies",
    "Building",
    20,
    "CORE",
    ["core.company.read"],
    ["companies"],
  ),
  planned(
    "admin.branches",
    "Branches",
    "ADMINISTRATION",
    "Administration",
    "/admin/branches",
    "GitBranch",
    30,
    "CORE",
    ["core.company.read"],
    ["branches"],
  ),
  planned(
    "admin.factories",
    "Factories",
    "ADMINISTRATION",
    "Administration",
    "/admin/factories",
    "Factory",
    40,
    "CORE",
    ["core.plant.read"],
    ["factories", "plants"],
  ),
  planned(
    "admin.warehouses",
    "Warehouses",
    "ADMINISTRATION",
    "Administration",
    "/admin/warehouses",
    "Warehouse",
    50,
    "INVENTORY",
    ["inventory.stock.read"],
    ["warehouses"],
  ),
  planned(
    "admin.departments",
    "Departments",
    "ADMINISTRATION",
    "Administration",
    "/admin/departments",
    "Network",
    60,
    "CORE",
    ["core.company.read"],
    ["departments"],
  ),
  planned(
    "admin.designations",
    "Designations",
    "ADMINISTRATION",
    "Administration",
    "/admin/designations",
    "Award",
    70,
    "HRMS",
    ["hrms.employee.read"],
    ["designations"],
  ),
  planned(
    "admin.employees",
    "Employees",
    "ADMINISTRATION",
    "Administration",
    "/admin/employees",
    "Users",
    80,
    "HRMS",
    ["hrms.employee.read"],
    ["employees"],
  ),
  planned(
    "admin.roles",
    "Roles and Permissions",
    "ADMINISTRATION",
    "Administration",
    "/admin/roles",
    "Shield",
    90,
    "CORE",
    ["core.role.manage"],
    ["roles", "permissions"],
  ),
  planned(
    "admin.approvals",
    "Approval Workflows",
    "ADMINISTRATION",
    "Administration",
    "/admin/approvals",
    "GitPullRequest",
    100,
    "AUTOMATION",
    ["automation.workflow.read"],
    ["approvals"],
  ),
  planned(
    "admin.fiscal_years",
    "Financial Years",
    "ADMINISTRATION",
    "Administration",
    "/admin/financial-years",
    "CalendarRange",
    110,
    "FINANCE",
    ["finance.ledger.read"],
    ["financial years"],
  ),
  planned(
    "admin.numbering",
    "Document Numbering",
    "ADMINISTRATION",
    "Administration",
    "/admin/numbering",
    "Hash",
    120,
    "CORE",
    ["core.tenant.update"],
    ["numbering"],
  ),
  planned(
    "admin.audit",
    "Audit History",
    "ADMINISTRATION",
    "Administration",
    "/admin/audit",
    "ScrollText",
    130,
    "CORE",
    ["core.audit.read"],
    ["audit"],
  ),

  // ---------------------------------------------------------------------------
  // MASTERS (Registered Extensible Metadata — Phase 5+)
  // ---------------------------------------------------------------------------
  planned(
    "masters.materials",
    "Material Master",
    "MASTERS",
    "Masters",
    "/masters/materials",
    "Layers",
    10,
    "INVENTORY",
    ["inventory.stock.read"],
    ["materials"],
  ),
  planned(
    "masters.products",
    "Product Master",
    "MASTERS",
    "Masters",
    "/masters/products",
    "Package",
    20,
    "PRODUCTION",
    ["production.work_order.read"],
    ["products"],
  ),
  planned(
    "masters.categories",
    "Item Categories",
    "MASTERS",
    "Masters",
    "/masters/item-categories",
    "Tags",
    30,
    "INVENTORY",
    ["inventory.stock.read"],
    ["categories"],
  ),
  planned(
    "masters.steel_grades",
    "Steel Grades",
    "MASTERS",
    "Masters",
    "/masters/steel-grades",
    "ShieldCheck",
    40,
    "ENGINEERING",
    ["engineering.bom.read"],
    ["steel grades"],
  ),
  planned(
    "masters.uom",
    "Measurement Units",
    "MASTERS",
    "Masters",
    "/masters/units",
    "Ruler",
    50,
    "INVENTORY",
    ["inventory.stock.read"],
    ["units", "uom"],
  ),
  planned(
    "masters.conversions",
    "Unit Conversions",
    "MASTERS",
    "Masters",
    "/masters/unit-conversions",
    "ArrowLeftRight",
    60,
    "INVENTORY",
    ["inventory.stock.read"],
    ["conversions"],
  ),
  planned(
    "masters.machines",
    "Machine Master",
    "MASTERS",
    "Masters",
    "/masters/machines",
    "Cog",
    70,
    "MAINTENANCE",
    ["maintenance.machine.read"],
    ["machines"],
  ),
  planned(
    "masters.supplier_cats",
    "Supplier Categories",
    "MASTERS",
    "Masters",
    "/masters/supplier-categories",
    "Truck",
    80,
    "PROCUREMENT",
    ["procurement.vendor.read"],
    ["suppliers"],
  ),
  planned(
    "masters.customer_cats",
    "Customer Categories",
    "MASTERS",
    "Masters",
    "/masters/customer-categories",
    "UserCheck",
    90,
    "CRM",
    ["crm.lead.read"],
    ["customers"],
  ),
  planned(
    "masters.taxes",
    "Tax Categories",
    "MASTERS",
    "Masters",
    "/masters/taxes",
    "Percent",
    100,
    "FINANCE",
    ["finance.ledger.read"],
    ["tax", "gst"],
  ),
  planned(
    "masters.payment_terms",
    "Payment Terms",
    "MASTERS",
    "Masters",
    "/masters/payment-terms",
    "Wallet",
    110,
    "FINANCE",
    ["finance.ledger.read"],
    ["payment terms"],
  ),
  planned(
    "masters.delivery_terms",
    "Delivery Terms",
    "MASTERS",
    "Masters",
    "/masters/delivery-terms",
    "Ship",
    120,
    "SALES",
    ["sales.order.read"],
    ["delivery terms"],
  ),
  planned(
    "masters.currencies",
    "Currency Master",
    "MASTERS",
    "Masters",
    "/masters/currencies",
    "Coins",
    130,
    "FINANCE",
    ["finance.ledger.read"],
    ["currencies"],
  ),
  planned(
    "masters.cost_centres",
    "Cost Centres",
    "MASTERS",
    "Masters",
    "/masters/cost-centres",
    "Landmark",
    140,
    "FINANCE",
    ["finance.ledger.read"],
    ["cost centres"],
  ),

  // ---------------------------------------------------------------------------
  // CRM AND SALES (Registered Extensible Metadata)
  // ---------------------------------------------------------------------------
  planned(
    "crm.dashboard",
    "Sales Dashboard",
    "CRM_SALES",
    "CRM & Sales",
    "/crm/dashboard",
    "BarChart2",
    10,
    "CRM",
    ["crm.lead.read"],
    ["sales dashboard"],
  ),
  planned(
    "crm.leads",
    "Leads",
    "CRM_SALES",
    "CRM & Sales",
    "/crm/leads",
    "Target",
    20,
    "CRM",
    ["crm.lead.read"],
    ["leads"],
  ),
  planned(
    "crm.enquiries",
    "Enquiries",
    "CRM_SALES",
    "CRM & Sales",
    "/crm/enquiries",
    "MessageSquare",
    30,
    "CRM",
    ["crm.lead.read"],
    ["enquiries"],
  ),
  planned(
    "crm.customers",
    "Customers",
    "CRM_SALES",
    "CRM & Sales",
    "/crm/customers",
    "Building2",
    40,
    "CRM",
    ["crm.lead.read"],
    ["customers"],
  ),
  planned(
    "crm.contacts",
    "Contacts",
    "CRM_SALES",
    "CRM & Sales",
    "/crm/contacts",
    "Contact",
    50,
    "CRM",
    ["crm.lead.read"],
    ["contacts"],
  ),
  planned(
    "crm.followups",
    "Follow-ups",
    "CRM_SALES",
    "CRM & Sales",
    "/crm/follow-ups",
    "PhoneCall",
    60,
    "CRM",
    ["crm.lead.read"],
    ["followups"],
  ),
  planned(
    "crm.meetings",
    "Meetings",
    "CRM_SALES",
    "CRM & Sales",
    "/crm/meetings",
    "Video",
    70,
    "CRM",
    ["crm.lead.read"],
    ["meetings"],
  ),
  planned(
    "crm.surveys",
    "Site Surveys",
    "CRM_SALES",
    "CRM & Sales",
    "/crm/site-surveys",
    "MapPin",
    80,
    "CRM",
    ["crm.lead.read"],
    ["site surveys"],
  ),
  planned(
    "crm.estimations",
    "Estimations",
    "CRM_SALES",
    "CRM & Sales",
    "/crm/estimations",
    "Calculator",
    90,
    "ESTIMATION",
    ["estimation.estimate.read"],
    ["estimations"],
  ),
  planned(
    "crm.quotations",
    "Quotations",
    "CRM_SALES",
    "CRM & Sales",
    "/crm/quotations",
    "FileText",
    100,
    "QUOTATIONS",
    ["quotations.quote.read"],
    ["quotations"],
  ),
  planned(
    "crm.orders",
    "Sales Orders",
    "CRM_SALES",
    "CRM & Sales",
    "/crm/sales-orders",
    "ShoppingBag",
    110,
    "SALES",
    ["sales.order.read"],
    ["sales orders"],
  ),
  planned(
    "crm.contracts",
    "Contracts",
    "CRM_SALES",
    "CRM & Sales",
    "/crm/contracts",
    "FileSignature",
    120,
    "SALES",
    ["sales.order.read"],
    ["contracts"],
  ),
  planned(
    "crm.targets",
    "Sales Targets",
    "CRM_SALES",
    "CRM & Sales",
    "/crm/sales-targets",
    "TrendingUp",
    130,
    "SALES",
    ["sales.order.read"],
    ["targets"],
  ),

  // ---------------------------------------------------------------------------
  // PROJECTS (Registered Extensible Metadata)
  // ---------------------------------------------------------------------------
  planned(
    "projects.dashboard",
    "Project Dashboard",
    "PROJECTS",
    "Projects",
    "/projects/dashboard",
    "FolderKanban",
    10,
    "PROJECTS",
    ["projects.project.read"],
    ["project dashboard"],
  ),
  planned(
    "projects.all",
    "All Projects",
    "PROJECTS",
    "Projects",
    "/projects/list",
    "Folder",
    20,
    "PROJECTS",
    ["projects.project.read"],
    ["projects"],
  ),
  planned(
    "projects.planning",
    "Project Planning",
    "PROJECTS",
    "Projects",
    "/projects/planning",
    "CalendarClock",
    30,
    "PROJECTS",
    ["projects.project.read"],
    ["planning"],
  ),
  planned(
    "projects.milestones",
    "Project Milestones",
    "PROJECTS",
    "Projects",
    "/projects/milestones",
    "Flag",
    40,
    "PROJECTS",
    ["projects.project.read"],
    ["milestones"],
  ),
  planned(
    "projects.tasks",
    "Project Tasks",
    "PROJECTS",
    "Projects",
    "/projects/tasks",
    "ListTodo",
    50,
    "PROJECTS",
    ["projects.project.read"],
    ["project tasks"],
  ),
  planned(
    "projects.budget",
    "Project Budget",
    "PROJECTS",
    "Projects",
    "/projects/budget",
    "PiggyBank",
    60,
    "PROJECTS",
    ["projects.project.read"],
    ["budget"],
  ),
  planned(
    "projects.resources",
    "Resource Allocation",
    "PROJECTS",
    "Projects",
    "/projects/resources",
    "Users2",
    70,
    "PROJECTS",
    ["projects.project.read"],
    ["resource allocation"],
  ),
  planned(
    "projects.documents",
    "Project Documents",
    "PROJECTS",
    "Projects",
    "/projects/documents",
    "Files",
    80,
    "PROJECTS",
    ["projects.project.read"],
    ["project documents"],
  ),
  planned(
    "projects.changes",
    "Change Requests",
    "PROJECTS",
    "Projects",
    "/projects/change-requests",
    "FileDiff",
    90,
    "PROJECTS",
    ["projects.project.read"],
    ["change requests"],
  ),
  planned(
    "projects.progress",
    "Project Progress",
    "PROJECTS",
    "Projects",
    "/projects/progress",
    "Gauge",
    100,
    "PROJECTS",
    ["projects.project.read"],
    ["progress"],
  ),
  planned(
    "projects.closure",
    "Project Closure",
    "PROJECTS",
    "Projects",
    "/projects/closure",
    "CheckCircle2",
    110,
    "PROJECTS",
    ["projects.project.read"],
    ["closure"],
  ),

  // ---------------------------------------------------------------------------
  // ENGINEERING (Registered Extensible Metadata)
  // ---------------------------------------------------------------------------
  planned(
    "eng.dashboard",
    "Engineering Dashboard",
    "ENGINEERING",
    "Engineering",
    "/engineering/dashboard",
    "Compass",
    10,
    "ENGINEERING",
    ["engineering.drawing.read"],
    ["engineering"],
  ),
  planned(
    "eng.design_requests",
    "Design Requests",
    "ENGINEERING",
    "Engineering",
    "/engineering/design-requests",
    "PencilRuler",
    20,
    "ENGINEERING",
    ["engineering.drawing.read"],
    ["design requests"],
  ),
  planned(
    "eng.drawings",
    "Drawing Register",
    "ENGINEERING",
    "Engineering",
    "/engineering/drawings",
    "FileCode",
    30,
    "ENGINEERING",
    ["engineering.drawing.read"],
    ["drawings"],
  ),
  planned(
    "eng.revisions",
    "Drawing Revisions",
    "ENGINEERING",
    "Engineering",
    "/engineering/revisions",
    "GitCommit",
    40,
    "ENGINEERING",
    ["engineering.drawing.read"],
    ["revisions"],
  ),
  planned(
    "eng.approvals",
    "Drawing Approvals",
    "ENGINEERING",
    "Engineering",
    "/engineering/approvals",
    "CheckCheck",
    50,
    "ENGINEERING",
    ["engineering.drawing.read"],
    ["approvals"],
  ),
  planned(
    "eng.bom",
    "BOM",
    "ENGINEERING",
    "Engineering",
    "/engineering/bom",
    "ListTree",
    60,
    "BOM",
    ["bom.bom.read"],
    ["bom"],
  ),
  planned(
    "eng.boq",
    "BOQ",
    "ENGINEERING",
    "Engineering",
    "/engineering/boq",
    "TableProperties",
    70,
    "BOQ",
    ["boq.boq.read"],
    ["boq"],
  ),
  planned(
    "eng.mrp",
    "Material Planning",
    "ENGINEERING",
    "Engineering",
    "/engineering/material-planning",
    "Boxes",
    80,
    "MRP",
    ["mrp.plan.read"],
    ["mrp"],
  ),
  planned(
    "eng.tekla",
    "Tekla Imports",
    "ENGINEERING",
    "Engineering",
    "/engineering/tekla-imports",
    "UploadCloud",
    90,
    "ENGINEERING",
    ["engineering.drawing.read"],
    ["tekla"],
  ),
  planned(
    "eng.docs",
    "Engineering Documents",
    "ENGINEERING",
    "Engineering",
    "/engineering/documents",
    "FolderArchive",
    100,
    "ENGINEERING",
    ["engineering.drawing.read"],
    ["engineering documents"],
  ),

  // ---------------------------------------------------------------------------
  // PURCHASE (Registered Extensible Metadata)
  // ---------------------------------------------------------------------------
  planned(
    "purchase.dashboard",
    "Purchase Dashboard",
    "PURCHASE",
    "Purchase",
    "/purchase/dashboard",
    "ShoppingCart",
    10,
    "PROCUREMENT",
    ["procurement.po.read"],
    ["purchase dashboard"],
  ),
  planned(
    "purchase.requisitions",
    "Purchase Requisitions",
    "PURCHASE",
    "Purchase",
    "/purchase/requisitions",
    "ClipboardList",
    20,
    "PROCUREMENT",
    ["procurement.po.read"],
    ["requisitions"],
  ),
  planned(
    "purchase.vendors",
    "Vendors",
    "PURCHASE",
    "Purchase",
    "/purchase/vendors",
    "Store",
    30,
    "PROCUREMENT",
    ["procurement.po.read"],
    ["vendors"],
  ),
  planned(
    "purchase.rfq",
    "Request for Quotation",
    "PURCHASE",
    "Purchase",
    "/purchase/rfq",
    "FileQuestion",
    40,
    "PROCUREMENT",
    ["procurement.po.read"],
    ["rfq"],
  ),
  planned(
    "purchase.quotes",
    "Vendor Quotations",
    "PURCHASE",
    "Purchase",
    "/purchase/vendor-quotations",
    "FileSpreadsheet",
    50,
    "PROCUREMENT",
    ["procurement.po.read"],
    ["vendor quotations"],
  ),
  planned(
    "purchase.comparison",
    "Price Comparison",
    "PURCHASE",
    "Purchase",
    "/purchase/price-comparison",
    "Scale",
    60,
    "PROCUREMENT",
    ["procurement.po.read"],
    ["price comparison"],
  ),
  planned(
    "purchase.orders",
    "Purchase Orders",
    "PURCHASE",
    "Purchase",
    "/purchase/orders",
    "Receipt",
    70,
    "PROCUREMENT",
    ["procurement.po.read"],
    ["purchase orders"],
  ),
  planned(
    "purchase.returns",
    "Purchase Returns",
    "PURCHASE",
    "Purchase",
    "/purchase/returns",
    "Undo2",
    80,
    "PROCUREMENT",
    ["procurement.po.read"],
    ["purchase returns"],
  ),
  planned(
    "purchase.performance",
    "Vendor Performance",
    "PURCHASE",
    "Purchase",
    "/purchase/vendor-performance",
    "Award",
    90,
    "PROCUREMENT",
    ["procurement.po.read"],
    ["vendor performance"],
  ),

  // ---------------------------------------------------------------------------
  // INVENTORY AND STORES (Registered Extensible Metadata)
  // ---------------------------------------------------------------------------
  planned(
    "inv.dashboard",
    "Inventory Dashboard",
    "INVENTORY",
    "Inventory & Stores",
    "/inventory/dashboard",
    "Warehouse",
    10,
    "INVENTORY",
    ["inventory.stock.read"],
    ["inventory"],
  ),
  planned(
    "inv.gate_entry",
    "Gate Entry",
    "INVENTORY",
    "Inventory & Stores",
    "/inventory/gate-entry",
    "DoorOpen",
    20,
    "INVENTORY",
    ["inventory.stock.read"],
    ["gate entry"],
  ),
  planned(
    "inv.grn",
    "Goods Receipt Notes",
    "INVENTORY",
    "Inventory & Stores",
    "/inventory/grn",
    "PackageCheck",
    30,
    "INVENTORY",
    ["inventory.stock.read"],
    ["grn"],
  ),
  planned(
    "inv.inspection",
    "Material Inspection",
    "INVENTORY",
    "Inventory & Stores",
    "/inventory/inspection",
    "SearchCheck",
    40,
    "INVENTORY",
    ["inventory.stock.read"],
    ["inspection"],
  ),
  planned(
    "inv.stock",
    "Stock Overview",
    "INVENTORY",
    "Inventory & Stores",
    "/inventory/stock",
    "Boxes",
    50,
    "INVENTORY",
    ["inventory.stock.read"],
    ["stock"],
  ),
  planned(
    "inv.ledger",
    "Stock Ledger",
    "INVENTORY",
    "Inventory & Stores",
    "/inventory/ledger",
    "BookOpen",
    60,
    "INVENTORY",
    ["inventory.stock.read"],
    ["stock ledger"],
  ),
  planned(
    "inv.issue",
    "Material Issue",
    "INVENTORY",
    "Inventory & Stores",
    "/inventory/issue",
    "ArrowUpRight",
    70,
    "INVENTORY",
    ["inventory.stock.read"],
    ["material issue"],
  ),
  planned(
    "inv.return",
    "Material Return",
    "INVENTORY",
    "Inventory & Stores",
    "/inventory/return",
    "ArrowDownLeft",
    80,
    "INVENTORY",
    ["inventory.stock.read"],
    ["material return"],
  ),
  planned(
    "inv.transfer",
    "Stock Transfer",
    "INVENTORY",
    "Inventory & Stores",
    "/inventory/transfer",
    "ArrowLeftRight",
    90,
    "INVENTORY",
    ["inventory.stock.read"],
    ["stock transfer"],
  ),
  planned(
    "inv.adjustment",
    "Stock Adjustment",
    "INVENTORY",
    "Inventory & Stores",
    "/inventory/adjustment",
    "Sliders",
    100,
    "INVENTORY",
    ["inventory.stock.read"],
    ["stock adjustment"],
  ),
  planned(
    "inv.physical",
    "Physical Verification",
    "INVENTORY",
    "Inventory & Stores",
    "/inventory/verification",
    "ClipboardCheck",
    110,
    "INVENTORY",
    ["inventory.stock.read"],
    ["physical verification"],
  ),
  planned(
    "inv.reservations",
    "Material Reservations",
    "INVENTORY",
    "Inventory & Stores",
    "/inventory/reservations",
    "BookmarkCheck",
    120,
    "INVENTORY",
    ["inventory.stock.read"],
    ["reservations"],
  ),
  planned(
    "inv.heat_batch",
    "Heat and Batch Tracking",
    "INVENTORY",
    "Inventory & Stores",
    "/inventory/batches",
    "Flame",
    130,
    "INVENTORY",
    ["inventory.stock.read"],
    ["heat", "batch"],
  ),
  planned(
    "inv.barcode",
    "Barcode and QR Management",
    "INVENTORY",
    "Inventory & Stores",
    "/inventory/barcodes",
    "QrCode",
    140,
    "INVENTORY",
    ["inventory.stock.read"],
    ["barcode", "qr"],
  ),

  // ---------------------------------------------------------------------------
  // PRODUCTION (Registered Extensible Metadata)
  // ---------------------------------------------------------------------------
  planned(
    "prod.dashboard",
    "Production Dashboard",
    "PRODUCTION",
    "Production",
    "/production/dashboard",
    "Factory",
    10,
    "PRODUCTION",
    ["production.work_order.read"],
    ["production dashboard"],
  ),
  planned(
    "prod.planning",
    "Production Planning",
    "PRODUCTION",
    "Production",
    "/production/planning",
    "CalendarRange",
    20,
    "PRODUCTION",
    ["production.work_order.read"],
    ["production planning"],
  ),
  planned(
    "prod.work_orders",
    "Work Orders",
    "PRODUCTION",
    "Production",
    "/production/work-orders",
    "ClipboardCheck",
    30,
    "PRODUCTION",
    ["production.work_order.read"],
    ["work orders"],
  ),
  planned(
    "prod.job_cards",
    "Job Cards",
    "PRODUCTION",
    "Production",
    "/production/job-cards",
    "CreditCard",
    40,
    "PRODUCTION",
    ["production.work_order.read"],
    ["job cards"],
  ),
  planned(
    "prod.machines",
    "Machine Allocation",
    "PRODUCTION",
    "Production",
    "/production/machines",
    "Cpu",
    50,
    "PRODUCTION",
    ["production.work_order.read"],
    ["machines"],
  ),
  planned(
    "prod.operators",
    "Operator Allocation",
    "PRODUCTION",
    "Production",
    "/production/operators",
    "HardHat",
    60,
    "PRODUCTION",
    ["production.work_order.read"],
    ["operators"],
  ),
  planned(
    "prod.shifts",
    "Shift Planning",
    "PRODUCTION",
    "Production",
    "/production/shifts",
    "Clock",
    70,
    "PRODUCTION",
    ["production.work_order.read"],
    ["shifts"],
  ),
  planned(
    "prod.steel_fab",
    "Steel Fabrication",
    "PRODUCTION",
    "Production",
    "/production/steel-fabrication",
    "Hammer",
    80,
    "PRODUCTION",
    ["production.work_order.read"],
    ["steel fabrication"],
  ),
  planned(
    "prod.sandwich",
    "Sandwich Panels",
    "PRODUCTION",
    "Production",
    "/production/sandwich-panels",
    "Layers",
    90,
    "PRODUCTION",
    ["production.work_order.read"],
    ["sandwich panels"],
  ),
  planned(
    "prod.lgsf",
    "LGSF Manufacturing",
    "PRODUCTION",
    "Production",
    "/production/lgsf",
    "Building",
    100,
    "PRODUCTION",
    ["production.work_order.read"],
    ["lgsf"],
  ),
  planned(
    "prod.wip",
    "Work in Progress",
    "PRODUCTION",
    "Production",
    "/production/wip",
    "Loader",
    110,
    "PRODUCTION",
    ["production.work_order.read"],
    ["wip"],
  ),
  planned(
    "prod.finished",
    "Finished Goods",
    "PRODUCTION",
    "Production",
    "/production/finished-goods",
    "PackageCheck",
    120,
    "PRODUCTION",
    ["production.work_order.read"],
    ["finished goods"],
  ),
  planned(
    "prod.reports",
    "Production Reports",
    "PRODUCTION",
    "Production",
    "/production/reports",
    "BarChart3",
    130,
    "PRODUCTION",
    ["production.work_order.read"],
    ["production reports"],
  ),

  // ---------------------------------------------------------------------------
  // QUALITY (Registered Extensible Metadata)
  // ---------------------------------------------------------------------------
  planned(
    "qa.dashboard",
    "Quality Dashboard",
    "QUALITY",
    "Quality",
    "/quality/dashboard",
    "BadgeCheck",
    10,
    "QUALITY",
    ["quality.inspection.read"],
    ["quality"],
  ),
  planned(
    "qa.incoming",
    "Incoming Inspection",
    "QUALITY",
    "Quality",
    "/quality/incoming",
    "LogIn",
    20,
    "QUALITY",
    ["quality.inspection.read"],
    ["incoming inspection"],
  ),
  planned(
    "qa.in_process",
    "In-Process Inspection",
    "QUALITY",
    "Quality",
    "/quality/in-process",
    "Microscope",
    30,
    "QUALITY",
    ["quality.inspection.read"],
    ["in-process inspection"],
  ),
  planned(
    "qa.final",
    "Final Inspection",
    "QUALITY",
    "Quality",
    "/quality/final",
    "CheckCircle",
    40,
    "QUALITY",
    ["quality.inspection.read"],
    ["final inspection"],
  ),
  planned(
    "qa.checklists",
    "Quality Checklists",
    "QUALITY",
    "Quality",
    "/quality/checklists",
    "ListChecks",
    50,
    "QUALITY",
    ["quality.inspection.read"],
    ["checklists"],
  ),
  planned(
    "qa.ncr",
    "Non-Conformance Reports",
    "QUALITY",
    "Quality",
    "/quality/ncr",
    "AlertOctagon",
    60,
    "QUALITY",
    ["quality.inspection.read"],
    ["ncr"],
  ),
  planned(
    "qa.rework",
    "Rework",
    "QUALITY",
    "Quality",
    "/quality/rework",
    "RotateCcw",
    70,
    "QUALITY",
    ["quality.inspection.read"],
    ["rework"],
  ),
  planned(
    "qa.rejection",
    "Rejection Management",
    "QUALITY",
    "Quality",
    "/quality/rejection",
    "Ban",
    80,
    "QUALITY",
    ["quality.inspection.read"],
    ["rejection"],
  ),
  planned(
    "qa.certificates",
    "Quality Certificates",
    "QUALITY",
    "Quality",
    "/quality/certificates",
    "Award",
    90,
    "QUALITY",
    ["quality.inspection.read"],
    ["certificates"],
  ),

  // ---------------------------------------------------------------------------
  // SCRAP AND MAINTENANCE (Registered Extensible Metadata)
  // ---------------------------------------------------------------------------
  planned(
    "maint.scrap_register",
    "Scrap Register",
    "SCRAP_MAINTENANCE",
    "Scrap & Maintenance",
    "/maintenance/scrap",
    "Recycle",
    10,
    "MAINTENANCE",
    ["maintenance.machine.read"],
    ["scrap"],
  ),
  planned(
    "maint.offcuts",
    "Reusable Offcuts",
    "SCRAP_MAINTENANCE",
    "Scrap & Maintenance",
    "/maintenance/offcuts",
    "Scissors",
    20,
    "MAINTENANCE",
    ["maintenance.machine.read"],
    ["offcuts"],
  ),
  planned(
    "maint.scrap_sales",
    "Scrap Sales",
    "SCRAP_MAINTENANCE",
    "Scrap & Maintenance",
    "/maintenance/scrap-sales",
    "CircleDollarSign",
    30,
    "MAINTENANCE",
    ["maintenance.machine.read"],
    ["scrap sales"],
  ),
  planned(
    "maint.reconcile",
    "Material Reconciliation",
    "SCRAP_MAINTENANCE",
    "Scrap & Maintenance",
    "/maintenance/reconciliation",
    "Scale",
    40,
    "MAINTENANCE",
    ["maintenance.machine.read"],
    ["reconciliation"],
  ),
  planned(
    "maint.machines",
    "Machine Register",
    "SCRAP_MAINTENANCE",
    "Scrap & Maintenance",
    "/maintenance/machines",
    "Wrench",
    50,
    "MAINTENANCE",
    ["maintenance.machine.read"],
    ["machine register"],
  ),
  planned(
    "maint.schedule",
    "Maintenance Schedule",
    "SCRAP_MAINTENANCE",
    "Scrap & Maintenance",
    "/maintenance/schedule",
    "Calendar",
    60,
    "MAINTENANCE",
    ["maintenance.machine.read"],
    ["maintenance schedule"],
  ),
  planned(
    "maint.breakdowns",
    "Breakdown Tickets",
    "SCRAP_MAINTENANCE",
    "Scrap & Maintenance",
    "/maintenance/breakdowns",
    "AlertTriangle",
    70,
    "MAINTENANCE",
    ["maintenance.machine.read"],
    ["breakdowns"],
  ),
  planned(
    "maint.spares",
    "Spare Parts",
    "SCRAP_MAINTENANCE",
    "Scrap & Maintenance",
    "/maintenance/spares",
    "Nut",
    80,
    "MAINTENANCE",
    ["maintenance.machine.read"],
    ["spare parts"],
  ),
  planned(
    "maint.downtime",
    "Machine Downtime",
    "SCRAP_MAINTENANCE",
    "Scrap & Maintenance",
    "/maintenance/downtime",
    "TimerOff",
    90,
    "MAINTENANCE",
    ["maintenance.machine.read"],
    ["downtime"],
  ),

  // ---------------------------------------------------------------------------
  // DISPATCH AND LOGISTICS (Registered Extensible Metadata)
  // ---------------------------------------------------------------------------
  planned(
    "disp.dashboard",
    "Dispatch Dashboard",
    "DISPATCH",
    "Dispatch & Logistics",
    "/dispatch/dashboard",
    "Truck",
    10,
    "DISPATCH",
    ["dispatch.shipment.read"],
    ["dispatch"],
  ),
  planned(
    "disp.planning",
    "Dispatch Planning",
    "DISPATCH",
    "Dispatch & Logistics",
    "/dispatch/planning",
    "Route",
    20,
    "DISPATCH",
    ["dispatch.shipment.read"],
    ["dispatch planning"],
  ),
  planned(
    "disp.advice",
    "Dispatch Advice",
    "DISPATCH",
    "Dispatch & Logistics",
    "/dispatch/advice",
    "Send",
    30,
    "DISPATCH",
    ["dispatch.shipment.read"],
    ["dispatch advice"],
  ),
  planned(
    "disp.packing",
    "Packing Lists",
    "DISPATCH",
    "Dispatch & Logistics",
    "/dispatch/packing-lists",
    "PackageOpen",
    40,
    "DISPATCH",
    ["dispatch.shipment.read"],
    ["packing lists"],
  ),
  planned(
    "disp.vehicles",
    "Vehicle Management",
    "DISPATCH",
    "Dispatch & Logistics",
    "/dispatch/vehicles",
    "Car",
    50,
    "DISPATCH",
    ["dispatch.shipment.read"],
    ["vehicles"],
  ),
  planned(
    "disp.transporters",
    "Transporters",
    "DISPATCH",
    "Dispatch & Logistics",
    "/dispatch/transporters",
    "Container",
    60,
    "DISPATCH",
    ["dispatch.shipment.read"],
    ["transporters"],
  ),
  planned(
    "disp.loading",
    "Loading Verification",
    "DISPATCH",
    "Dispatch & Logistics",
    "/dispatch/loading",
    "ShieldCheck",
    70,
    "DISPATCH",
    ["dispatch.shipment.read"],
    ["loading"],
  ),
  planned(
    "disp.gate_pass",
    "Gate Pass",
    "DISPATCH",
    "Dispatch & Logistics",
    "/dispatch/gate-pass",
    "Ticket",
    80,
    "DISPATCH",
    ["dispatch.shipment.read"],
    ["gate pass"],
  ),
  planned(
    "disp.challans",
    "Delivery Challans",
    "DISPATCH",
    "Dispatch & Logistics",
    "/dispatch/challans",
    "FileText",
    90,
    "DISPATCH",
    ["dispatch.shipment.read"],
    ["challans"],
  ),
  planned(
    "disp.tracking",
    "Shipment Tracking",
    "DISPATCH",
    "Dispatch & Logistics",
    "/dispatch/tracking",
    "Navigation",
    100,
    "DISPATCH",
    ["dispatch.shipment.read"],
    ["tracking"],
  ),
  planned(
    "disp.pod",
    "Proof of Delivery",
    "DISPATCH",
    "Dispatch & Logistics",
    "/dispatch/pod",
    "CheckSquare",
    110,
    "DISPATCH",
    ["dispatch.shipment.read"],
    ["pod"],
  ),

  // ---------------------------------------------------------------------------
  // SITE AND ERECTION (Registered Extensible Metadata)
  // ---------------------------------------------------------------------------
  planned(
    "site.dashboard",
    "Site Dashboard",
    "SITE_ERECTION",
    "Site & Erection",
    "/site/dashboard",
    "HardHat",
    10,
    "ERECTION",
    ["erection.site.read"],
    ["site"],
  ),
  planned(
    "site.allocation",
    "Site Allocation",
    "SITE_ERECTION",
    "Site & Erection",
    "/site/allocation",
    "MapPin",
    20,
    "ERECTION",
    ["erection.site.read"],
    ["site allocation"],
  ),
  planned(
    "site.receipts",
    "Material Receipts",
    "SITE_ERECTION",
    "Site & Erection",
    "/site/receipts",
    "PackageCheck",
    30,
    "ERECTION",
    ["erection.site.read"],
    ["site receipts"],
  ),
  planned(
    "site.dpr",
    "Daily Progress Reports",
    "SITE_ERECTION",
    "Site & Erection",
    "/site/dpr",
    "Clipboard",
    40,
    "ERECTION",
    ["erection.site.read"],
    ["dpr"],
  ),
  planned(
    "site.erection",
    "Erection Tracking",
    "SITE_ERECTION",
    "Site & Erection",
    "/site/erection",
    "Construction",
    50,
    "ERECTION",
    ["erection.site.read"],
    ["erection"],
  ),
  planned(
    "site.installation",
    "Installation Tracking",
    "SITE_ERECTION",
    "Site & Erection",
    "/site/installation",
    "Wrench",
    60,
    "ERECTION",
    ["erection.site.read"],
    ["installation"],
  ),
  planned(
    "site.attendance",
    "Site Attendance",
    "SITE_ERECTION",
    "Site & Erection",
    "/site/attendance",
    "UserCheck",
    70,
    "ERECTION",
    ["erection.site.read"],
    ["site attendance"],
  ),
  planned(
    "site.contractors",
    "Contractor Management",
    "SITE_ERECTION",
    "Site & Erection",
    "/site/contractors",
    "Briefcase",
    80,
    "CONTRACTORS",
    ["contractors.bill.read"],
    ["contractors"],
  ),
  planned(
    "site.measurement",
    "Work Measurement",
    "SITE_ERECTION",
    "Site & Erection",
    "/site/measurement",
    "Ruler",
    90,
    "CONTRACTORS",
    ["contractors.bill.read"],
    ["measurement"],
  ),
  planned(
    "site.bills",
    "Contractor Bills",
    "SITE_ERECTION",
    "Site & Erection",
    "/site/contractor-bills",
    "Receipt",
    100,
    "CONTRACTORS",
    ["contractors.bill.read"],
    ["contractor bills"],
  ),
  planned(
    "site.expenses",
    "Site Expenses",
    "SITE_ERECTION",
    "Site & Erection",
    "/site/expenses",
    "Wallet",
    110,
    "ERECTION",
    ["erection.site.read"],
    ["site expenses"],
  ),
  planned(
    "site.handover",
    "Handover",
    "SITE_ERECTION",
    "Site & Erection",
    "/site/handover",
    "Handshake",
    120,
    "ERECTION",
    ["erection.site.read"],
    ["handover"],
  ),
  planned(
    "site.warranty",
    "Warranty",
    "SITE_ERECTION",
    "Site & Erection",
    "/site/warranty",
    "Shield",
    130,
    "ERECTION",
    ["erection.site.read"],
    ["warranty"],
  ),

  // ---------------------------------------------------------------------------
  // FINANCE AND ACCOUNTS (Registered Extensible Metadata)
  // ---------------------------------------------------------------------------
  planned(
    "fin.dashboard",
    "Finance Dashboard",
    "FINANCE",
    "Finance & Accounts",
    "/finance/dashboard",
    "Landmark",
    10,
    "FINANCE",
    ["finance.ledger.read"],
    ["finance"],
  ),
  planned(
    "fin.coa",
    "Chart of Accounts",
    "FINANCE",
    "Finance & Accounts",
    "/finance/chart-of-accounts",
    "ListTree",
    20,
    "FINANCE",
    ["finance.ledger.read"],
    ["coa"],
  ),
  planned(
    "fin.gl",
    "General Ledger",
    "FINANCE",
    "Finance & Accounts",
    "/finance/general-ledger",
    "BookOpen",
    30,
    "FINANCE",
    ["finance.ledger.read"],
    ["general ledger"],
  ),
  planned(
    "fin.journals",
    "Journal Entries",
    "FINANCE",
    "Finance & Accounts",
    "/finance/journals",
    "FileEdit",
    40,
    "FINANCE",
    ["finance.ledger.read"],
    ["journals"],
  ),
  planned(
    "fin.sales_inv",
    "Sales Invoices",
    "FINANCE",
    "Finance & Accounts",
    "/finance/sales-invoices",
    "Receipt",
    50,
    "FINANCE",
    ["finance.ledger.read"],
    ["sales invoices"],
  ),
  planned(
    "fin.purchase_inv",
    "Purchase Invoices",
    "FINANCE",
    "Finance & Accounts",
    "/finance/purchase-invoices",
    "FileSpreadsheet",
    60,
    "FINANCE",
    ["finance.ledger.read"],
    ["purchase invoices"],
  ),
  planned(
    "fin.payments",
    "Payments",
    "FINANCE",
    "Finance & Accounts",
    "/finance/payments",
    "ArrowUpRight",
    70,
    "FINANCE",
    ["finance.ledger.read"],
    ["payments"],
  ),
  planned(
    "fin.receipts",
    "Receipts",
    "FINANCE",
    "Finance & Accounts",
    "/finance/receipts",
    "ArrowDownLeft",
    80,
    "FINANCE",
    ["finance.ledger.read"],
    ["receipts"],
  ),
  planned(
    "fin.credit_notes",
    "Credit Notes",
    "FINANCE",
    "Finance & Accounts",
    "/finance/credit-notes",
    "FilePlus",
    90,
    "FINANCE",
    ["finance.ledger.read"],
    ["credit notes"],
  ),
  planned(
    "fin.debit_notes",
    "Debit Notes",
    "FINANCE",
    "Finance & Accounts",
    "/finance/debit-notes",
    "FileMinus",
    100,
    "FINANCE",
    ["finance.ledger.read"],
    ["debit notes"],
  ),
  planned(
    "fin.ar",
    "Customer Outstanding",
    "FINANCE",
    "Finance & Accounts",
    "/finance/customer-outstanding",
    "Users",
    110,
    "FINANCE",
    ["finance.ledger.read"],
    ["receivables"],
  ),
  planned(
    "fin.ap",
    "Vendor Outstanding",
    "FINANCE",
    "Finance & Accounts",
    "/finance/vendor-outstanding",
    "Store",
    120,
    "FINANCE",
    ["finance.ledger.read"],
    ["payables"],
  ),
  planned(
    "fin.bank",
    "Bank Reconciliation",
    "FINANCE",
    "Finance & Accounts",
    "/finance/bank-reconciliation",
    "RefreshCw",
    130,
    "FINANCE",
    ["finance.ledger.read"],
    ["bank recon"],
  ),
  planned(
    "fin.gst",
    "GST",
    "FINANCE",
    "Finance & Accounts",
    "/finance/gst",
    "Percent",
    140,
    "FINANCE",
    ["finance.ledger.read"],
    ["gst"],
  ),
  planned(
    "fin.tds",
    "TDS",
    "FINANCE",
    "Finance & Accounts",
    "/finance/tds",
    "FileCheck",
    150,
    "FINANCE",
    ["finance.ledger.read"],
    ["tds"],
  ),
  planned(
    "fin.pnl",
    "Profit and Loss",
    "FINANCE",
    "Finance & Accounts",
    "/finance/profit-loss",
    "TrendingUp",
    160,
    "FINANCE",
    ["finance.ledger.read"],
    ["profit loss"],
  ),
  planned(
    "fin.bs",
    "Balance Sheet",
    "FINANCE",
    "Finance & Accounts",
    "/finance/balance-sheet",
    "Scale",
    170,
    "FINANCE",
    ["finance.ledger.read"],
    ["balance sheet"],
  ),
  planned(
    "fin.cf",
    "Cash Flow",
    "FINANCE",
    "Finance & Accounts",
    "/finance/cash-flow",
    "Activity",
    180,
    "FINANCE",
    ["finance.ledger.read"],
    ["cash flow"],
  ),

  // ---------------------------------------------------------------------------
  // HRMS (Registered Extensible Metadata)
  // ---------------------------------------------------------------------------
  planned(
    "hrms.dashboard",
    "HR Dashboard",
    "HRMS",
    "HRMS",
    "/hrms/dashboard",
    "Users",
    10,
    "HRMS",
    ["hrms.employee.read"],
    ["hr"],
  ),
  planned(
    "hrms.directory",
    "Employee Directory",
    "HRMS",
    "HRMS",
    "/hrms/employees",
    "Contact2",
    20,
    "HRMS",
    ["hrms.employee.read"],
    ["directory"],
  ),
  planned(
    "hrms.attendance",
    "Attendance",
    "HRMS",
    "HRMS",
    "/hrms/attendance",
    "UserCheck",
    30,
    "HRMS",
    ["hrms.employee.read"],
    ["attendance"],
  ),
  planned(
    "hrms.shifts",
    "Shift Management",
    "HRMS",
    "HRMS",
    "/hrms/shifts",
    "Clock",
    40,
    "HRMS",
    ["hrms.employee.read"],
    ["shifts"],
  ),
  planned(
    "hrms.leave",
    "Leave Management",
    "HRMS",
    "HRMS",
    "/hrms/leave",
    "CalendarOff",
    50,
    "HRMS",
    ["hrms.employee.read"],
    ["leave"],
  ),
  planned(
    "hrms.overtime",
    "Overtime",
    "HRMS",
    "HRMS",
    "/hrms/overtime",
    "Timer",
    60,
    "HRMS",
    ["hrms.employee.read"],
    ["overtime"],
  ),
  planned(
    "hrms.travel",
    "Travel Requests",
    "HRMS",
    "HRMS",
    "/hrms/travel",
    "Plane",
    70,
    "HRMS",
    ["hrms.employee.read"],
    ["travel"],
  ),
  planned(
    "hrms.expenses",
    "Expense Claims",
    "HRMS",
    "HRMS",
    "/hrms/expenses",
    "Receipt",
    80,
    "HRMS",
    ["hrms.employee.read"],
    ["expenses"],
  ),
  planned(
    "hrms.payroll",
    "Payroll",
    "HRMS",
    "HRMS",
    "/hrms/payroll",
    "Banknote",
    90,
    "PAYROLL",
    ["payroll.run.read"],
    ["payroll"],
  ),
  planned(
    "hrms.payslips",
    "Payslips",
    "HRMS",
    "HRMS",
    "/hrms/payslips",
    "FileText",
    100,
    "PAYROLL",
    ["payroll.run.read"],
    ["payslips"],
  ),
  planned(
    "hrms.performance",
    "Performance",
    "HRMS",
    "HRMS",
    "/hrms/performance",
    "Award",
    110,
    "HRMS",
    ["hrms.employee.read"],
    ["performance"],
  ),
  planned(
    "hrms.exit",
    "Employee Exit",
    "HRMS",
    "HRMS",
    "/hrms/exit",
    "DoorOpen",
    120,
    "HRMS",
    ["hrms.employee.read"],
    ["exit"],
  ),

  // ---------------------------------------------------------------------------
  // DOCUMENTS & REPORTS (Registered Extensible Metadata)
  // ---------------------------------------------------------------------------
  planned(
    "docs.library",
    "Document Library",
    "DOCUMENTS",
    "Documents",
    "/documents/library",
    "Library",
    10,
    "DOCUMENTS",
    ["documents.file.read"],
    ["documents"],
  ),
  planned(
    "docs.shared",
    "Shared Documents",
    "DOCUMENTS",
    "Documents",
    "/documents/shared",
    "FolderOpen",
    20,
    "DOCUMENTS",
    ["documents.file.read"],
    ["shared documents"],
  ),
  planned(
    "docs.projects",
    "Project Documents",
    "DOCUMENTS",
    "Documents",
    "/documents/projects",
    "FolderKanban",
    30,
    "DOCUMENTS",
    ["documents.file.read"],
    ["project docs"],
  ),
  planned(
    "docs.drawings",
    "Drawing Files",
    "DOCUMENTS",
    "Documents",
    "/documents/drawings",
    "FileCode",
    40,
    "DOCUMENTS",
    ["documents.file.read"],
    ["drawing files"],
  ),
  planned(
    "docs.approvals",
    "Document Approvals",
    "DOCUMENTS",
    "Documents",
    "/documents/approvals",
    "FileCheck",
    50,
    "DOCUMENTS",
    ["documents.file.read"],
    ["doc approvals"],
  ),
  planned(
    "docs.archived",
    "Archived Documents",
    "DOCUMENTS",
    "Documents",
    "/documents/archived",
    "Archive",
    60,
    "DOCUMENTS",
    ["documents.file.read"],
    ["archived docs"],
  ),

  planned(
    "rep.mis",
    "MIS Reports",
    "REPORTS",
    "Reports",
    "/reports/mis",
    "PieChart",
    10,
    "REPORTS",
    ["reports.mis.read"],
    ["mis"],
  ),
  planned(
    "rep.sales",
    "Sales Reports",
    "REPORTS",
    "Reports",
    "/reports/sales",
    "TrendingUp",
    20,
    "REPORTS",
    ["reports.sales.read"],
    ["sales reports"],
  ),
  planned(
    "rep.purchase",
    "Purchase Reports",
    "REPORTS",
    "Reports",
    "/reports/purchase",
    "ShoppingCart",
    30,
    "REPORTS",
    ["reports.purchase.read"],
    ["purchase reports"],
  ),
  planned(
    "rep.inventory",
    "Inventory Reports",
    "REPORTS",
    "Reports",
    "/reports/inventory",
    "Warehouse",
    40,
    "REPORTS",
    ["reports.inventory.read"],
    ["inventory reports"],
  ),
  planned(
    "rep.production",
    "Production Reports",
    "REPORTS",
    "Reports",
    "/reports/production",
    "Factory",
    50,
    "REPORTS",
    ["reports.production.read"],
    ["production reports"],
  ),
  planned(
    "rep.project",
    "Project Reports",
    "REPORTS",
    "Reports",
    "/reports/projects",
    "FolderKanban",
    60,
    "REPORTS",
    ["reports.project.read"],
    ["project reports"],
  ),
  planned(
    "rep.quality",
    "Quality Reports",
    "REPORTS",
    "Reports",
    "/reports/quality",
    "BadgeCheck",
    70,
    "REPORTS",
    ["reports.quality.read"],
    ["quality reports"],
  ),
  planned(
    "rep.financial",
    "Financial Reports",
    "REPORTS",
    "Reports",
    "/reports/financial",
    "Landmark",
    80,
    "REPORTS",
    ["reports.finance.read"],
    ["financial reports"],
  ),
  planned(
    "rep.hr",
    "HR Reports",
    "REPORTS",
    "Reports",
    "/reports/hr",
    "Users",
    90,
    "REPORTS",
    ["reports.hr.read"],
    ["hr reports"],
  ),

  // ---------------------------------------------------------------------------
  // SETTINGS (Phase 4 Active Account & Workspace Preferences)
  // ---------------------------------------------------------------------------
  {
    key: "settings.profile",
    label: "My Profile",
    section: "SETTINGS",
    sectionLabel: "Settings",
    route: "/profile",
    iconName: "User",
    parentKey: null,
    sortOrder: 10,
    moduleCode: "CORE",
    requiredPermissions: ["core.tenant.read"],
    requiredFeatureFlags: [],
    implementationStatus: "AVAILABLE",
    badgeSource: null,
    keywords: ["profile", "photo", "avatar", "account", "employee"],
    favoriteEligible: true,
  },
  {
    key: "settings.preferences",
    label: "Preferences & Appearance",
    section: "SETTINGS",
    sectionLabel: "Settings",
    route: "/settings/preferences",
    iconName: "SlidersHorizontal",
    parentKey: null,
    sortOrder: 20,
    moduleCode: "CORE",
    requiredPermissions: ["core.tenant.read"],
    requiredFeatureFlags: [],
    implementationStatus: "AVAILABLE",
    badgeSource: null,
    keywords: ["preferences", "theme", "dark", "light", "density", "compact", "timezone"],
    favoriteEligible: true,
  },
  {
    key: "settings.security",
    label: "Account Security",
    section: "SETTINGS",
    sectionLabel: "Settings",
    route: "/settings/security",
    iconName: "ShieldCheck",
    parentKey: null,
    sortOrder: 30,
    moduleCode: "CORE",
    requiredPermissions: ["core.tenant.read"],
    requiredFeatureFlags: [],
    implementationStatus: "AVAILABLE",
    badgeSource: null,
    keywords: ["security", "password", "mfa", "totp", "recovery codes"],
    favoriteEligible: true,
  },
  {
    key: "settings.sessions",
    label: "Active Sessions",
    section: "SETTINGS",
    sectionLabel: "Settings",
    route: "/settings/sessions",
    iconName: "MonitorSmartphone",
    parentKey: null,
    sortOrder: 40,
    moduleCode: "CORE",
    requiredPermissions: ["core.tenant.read"],
    requiredFeatureFlags: [],
    implementationStatus: "AVAILABLE",
    badgeSource: null,
    keywords: ["sessions", "devices", "logout", "active sessions"],
    favoriteEligible: false,
  },
  {
    key: "settings.login_history",
    label: "Login History",
    section: "SETTINGS",
    sectionLabel: "Settings",
    route: "/settings/login-history",
    iconName: "History",
    parentKey: null,
    sortOrder: 50,
    moduleCode: "CORE",
    requiredPermissions: ["core.tenant.read"],
    requiredFeatureFlags: [],
    implementationStatus: "AVAILABLE",
    badgeSource: null,
    keywords: ["login history", "audit", "sign in attempts"],
    favoriteEligible: false,
  },
  {
    key: "settings.help",
    label: "Help Centre",
    section: "SETTINGS",
    sectionLabel: "Settings",
    route: "/help",
    iconName: "HelpCircle",
    parentKey: null,
    sortOrder: 60,
    moduleCode: "CORE",
    requiredPermissions: ["core.tenant.read"],
    requiredFeatureFlags: [],
    implementationStatus: "AVAILABLE",
    badgeSource: null,
    keywords: ["help", "support", "guide", "documentation", "faq"],
    favoriteEligible: true,
  },
];

export const VALID_NAVIGATION_KEYS = new Set<string>(
  WORKSPACE_NAVIGATION_REGISTRY.map((entry) => entry.key),
);

// =============================================================================
// Quick Actions Registry
// =============================================================================

export interface QuickActionRegistryEntry {
  key: string;
  label: string;
  description: string;
  iconName: string;
  moduleCode: ModuleCode;
  requiredPermissions: readonly string[];
  destinationRoute: string;
  actionKind: "navigate" | "dialog";
  implementationStatus: "AVAILABLE" | "PLANNED";
}

export const WORKSPACE_QUICK_ACTIONS_REGISTRY: readonly QuickActionRegistryEntry[] = [
  {
    key: "quick.new_task",
    label: "New Personal Task",
    description: "Create a personal action item with due date and reminder",
    iconName: "PlusCircle",
    moduleCode: "CORE",
    requiredPermissions: ["core.tenant.read"],
    destinationRoute: "/tasks/new",
    actionKind: "navigate",
    implementationStatus: "AVAILABLE",
  },
  {
    key: "quick.new_event",
    label: "New Calendar Event",
    description: "Schedule a personal meeting, deadline, or reminder",
    iconName: "CalendarPlus",
    moduleCode: "CORE",
    requiredPermissions: ["core.tenant.read"],
    destinationRoute: "/calendar?new=1",
    actionKind: "navigate",
    implementationStatus: "AVAILABLE",
  },
  {
    key: "quick.new_note",
    label: "New Personal Note",
    description: "Capture a private workspace note",
    iconName: "FilePlus2",
    moduleCode: "CORE",
    requiredPermissions: ["core.tenant.read"],
    destinationRoute: "/workspace/notes?new=1",
    actionKind: "navigate",
    implementationStatus: "AVAILABLE",
  },
  {
    key: "quick.favorites",
    label: "Open Favorites",
    description: "Manage pinned workspace destinations",
    iconName: "Star",
    moduleCode: "CORE",
    requiredPermissions: ["core.tenant.read"],
    destinationRoute: "/favorites",
    actionKind: "navigate",
    implementationStatus: "AVAILABLE",
  },
  {
    key: "quick.notifications",
    label: "Open Notifications",
    description: "Review task due reminders and account alerts",
    iconName: "Bell",
    moduleCode: "CORE",
    requiredPermissions: ["core.tenant.read"],
    destinationRoute: "/notifications",
    actionKind: "navigate",
    implementationStatus: "AVAILABLE",
  },
  {
    key: "quick.switch_company",
    label: "Switch Company",
    description: "Move workspace context to another authorized legal entity",
    iconName: "Building2",
    moduleCode: "CORE",
    requiredPermissions: ["core.company.read"],
    destinationRoute: "/select-company",
    actionKind: "dialog",
    implementationStatus: "AVAILABLE",
  },
  // Extensible future quick actions (not rendered while PLANNED)
  {
    key: "quick.new_lead",
    label: "New Lead",
    description: "Create CRM lead",
    iconName: "Target",
    moduleCode: "CRM",
    requiredPermissions: ["crm.lead.create"],
    destinationRoute: "/crm/leads/new",
    actionKind: "navigate",
    implementationStatus: "PLANNED",
  },
  {
    key: "quick.new_quotation",
    label: "New Quotation",
    description: "Prepare commercial quotation",
    iconName: "FileText",
    moduleCode: "QUOTATIONS",
    requiredPermissions: ["quotations.quote.create"],
    destinationRoute: "/crm/quotations/new",
    actionKind: "navigate",
    implementationStatus: "PLANNED",
  },
  {
    key: "quick.new_pr",
    label: "New Purchase Requisition",
    description: "Raise material purchase requisition",
    iconName: "ShoppingCart",
    moduleCode: "PROCUREMENT",
    requiredPermissions: ["procurement.po.create"],
    destinationRoute: "/purchase/requisitions/new",
    actionKind: "navigate",
    implementationStatus: "PLANNED",
  },
  {
    key: "quick.new_issue",
    label: "New Material Issue",
    description: "Issue raw stock to shop floor",
    iconName: "Boxes",
    moduleCode: "INVENTORY",
    requiredPermissions: ["inventory.stock.issue"],
    destinationRoute: "/inventory/issue/new",
    actionKind: "navigate",
    implementationStatus: "PLANNED",
  },
  {
    key: "quick.new_job",
    label: "New Production Job",
    description: "Schedule shop-floor work order",
    iconName: "Factory",
    moduleCode: "PRODUCTION",
    requiredPermissions: ["production.work_order.create"],
    destinationRoute: "/production/work-orders/new",
    actionKind: "navigate",
    implementationStatus: "PLANNED",
  },
  {
    key: "quick.new_invoice",
    label: "New Invoice",
    description: "Create sales invoice",
    iconName: "Receipt",
    moduleCode: "FINANCE",
    requiredPermissions: ["finance.invoice.create"],
    destinationRoute: "/finance/sales-invoices/new",
    actionKind: "navigate",
    implementationStatus: "PLANNED",
  },
];

// =============================================================================
// Dashboard Widget Registry & Capability Templates
// =============================================================================

export type DashboardWidgetSize = "compact" | "standard" | "wide" | "full";
export type DashboardTemplateCategory =
  | "GENERAL"
  | "DIRECTOR"
  | "DEPARTMENT"
  | "FACTORY"
  | "ENGINEERING"
  | "INVENTORY"
  | "QUALITY"
  | "HR"
  | "FINANCE"
  | "SALES";

export interface DashboardWidgetDefinition {
  widgetId: string;
  displayName: string;
  description: string;
  category: DashboardTemplateCategory;
  requiredModule: ModuleCode;
  requiredPermissions: readonly string[];
  supportedScopes: readonly ("TENANT" | "COMPANY" | "PLANT")[];
  defaultPosition: number;
  defaultSize: DashboardWidgetSize;
  allowedSizes: readonly DashboardWidgetSize[];
  dataSourceId: string;
  refreshPolicySeconds: number;
  availabilityStatus: "AVAILABLE" | "PLANNED";
  emptyStateTitle: string;
  emptyStateDescription: string;
}

export interface DashboardWidgetLayoutItem {
  widgetId: string;
  order: number;
  size: DashboardWidgetSize;
  visible: boolean;
}

export const WORKSPACE_DASHBOARD_WIDGETS: readonly DashboardWidgetDefinition[] = [
  {
    widgetId: "my-tasks",
    displayName: "My Tasks",
    description: "Active personal action items with direct status updates and deadline indicators.",
    category: "GENERAL",
    requiredModule: "CORE",
    requiredPermissions: ["core.tenant.read"],
    supportedScopes: ["TENANT", "COMPANY", "PLANT"],
    defaultPosition: 1,
    defaultSize: "wide",
    allowedSizes: ["standard", "wide", "full"],
    dataSourceId: "workspace.tasks",
    refreshPolicySeconds: 60,
    availabilityStatus: "AVAILABLE",
    emptyStateTitle: "No active personal tasks",
    emptyStateDescription: "Create your first personal task to track daily actions and deadlines.",
  },
  {
    widgetId: "upcoming-schedule",
    displayName: "Upcoming Schedule",
    description: "Upcoming personal calendar events and due task deadlines.",
    category: "GENERAL",
    requiredModule: "CORE",
    requiredPermissions: ["core.tenant.read"],
    supportedScopes: ["TENANT", "COMPANY", "PLANT"],
    defaultPosition: 2,
    defaultSize: "standard",
    allowedSizes: ["compact", "standard", "wide"],
    dataSourceId: "workspace.calendar_events",
    refreshPolicySeconds: 120,
    availabilityStatus: "AVAILABLE",
    emptyStateTitle: "No upcoming schedule items",
    emptyStateDescription: "Schedule a personal calendar event or set a task due date.",
  },
  {
    widgetId: "quick-actions",
    displayName: "Quick Actions",
    description: "One-click workspace shortcuts aligned to your authorized permissions.",
    category: "GENERAL",
    requiredModule: "CORE",
    requiredPermissions: ["core.tenant.read"],
    supportedScopes: ["TENANT", "COMPANY", "PLANT"],
    defaultPosition: 3,
    defaultSize: "compact",
    allowedSizes: ["compact", "standard"],
    dataSourceId: "workspace.quick_actions",
    refreshPolicySeconds: 300,
    availabilityStatus: "AVAILABLE",
    emptyStateTitle: "No quick actions available",
    emptyStateDescription: "Quick actions appear automatically as modules and permissions expand.",
  },
  {
    widgetId: "task-analytics",
    displayName: "Task Analytics",
    description: "Open vs completed breakdown and real task completion trends.",
    category: "GENERAL",
    requiredModule: "CORE",
    requiredPermissions: ["core.tenant.read"],
    supportedScopes: ["TENANT", "COMPANY", "PLANT"],
    defaultPosition: 4,
    defaultSize: "wide",
    allowedSizes: ["standard", "wide", "full"],
    dataSourceId: "workspace.task_history",
    refreshPolicySeconds: 180,
    availabilityStatus: "AVAILABLE",
    emptyStateTitle: "No task trend records yet",
    emptyStateDescription: "Complete or schedule tasks to visualize personal productivity trends.",
  },
  {
    widgetId: "favorites",
    displayName: "Favorites",
    description: "Pinned authorized ERP destinations for rapid navigation.",
    category: "GENERAL",
    requiredModule: "CORE",
    requiredPermissions: ["core.tenant.read"],
    supportedScopes: ["TENANT", "COMPANY", "PLANT"],
    defaultPosition: 5,
    defaultSize: "compact",
    allowedSizes: ["compact", "standard"],
    dataSourceId: "workspace.favorites",
    refreshPolicySeconds: 300,
    availabilityStatus: "AVAILABLE",
    emptyStateTitle: "No pinned favorites yet",
    emptyStateDescription: "Bookmark frequently used pages from the sidebar or Favorites manager.",
  },
  {
    widgetId: "available-applications",
    displayName: "Available Applications",
    description: "Workspace apps and licensed ERP module launcher preview.",
    category: "DEPARTMENT",
    requiredModule: "CORE",
    requiredPermissions: ["core.tenant.read"],
    supportedScopes: ["TENANT", "COMPANY", "PLANT"],
    defaultPosition: 6,
    defaultSize: "standard",
    allowedSizes: ["standard", "wide"],
    dataSourceId: "workspace.modules",
    refreshPolicySeconds: 300,
    availabilityStatus: "AVAILABLE",
    emptyStateTitle: "No modules assigned",
    emptyStateDescription: "Contact your organization administrator to review module entitlements.",
  },
  {
    widgetId: "recent-activity",
    displayName: "Recent Activity",
    description:
      "Safe personal audit trail of logins, company switches, tasks, and preference updates.",
    category: "GENERAL",
    requiredModule: "CORE",
    requiredPermissions: ["core.tenant.read"],
    supportedScopes: ["TENANT", "COMPANY", "PLANT"],
    defaultPosition: 7,
    defaultSize: "standard",
    allowedSizes: ["standard", "wide"],
    dataSourceId: "workspace.activity",
    refreshPolicySeconds: 120,
    availabilityStatus: "AVAILABLE",
    emptyStateTitle: "No recent activity logged",
    emptyStateDescription: "Your recent workspace actions will appear chronologically here.",
  },
  {
    widgetId: "security-reminder",
    displayName: "Account Security Notice",
    description:
      "Highlights pending MFA enrollment or short-lived session reminders when applicable.",
    category: "GENERAL",
    requiredModule: "CORE",
    requiredPermissions: ["core.tenant.read"],
    supportedScopes: ["TENANT", "COMPANY", "PLANT"],
    defaultPosition: 8,
    defaultSize: "compact",
    allowedSizes: ["compact", "standard"],
    dataSourceId: "identity.security_summary",
    refreshPolicySeconds: 300,
    availabilityStatus: "AVAILABLE",
    emptyStateTitle: "Security posture verified",
    emptyStateDescription: "Multi-factor authentication and session protections are active.",
  },
  {
    widgetId: "subscription-notice",
    displayName: "Subscription Status",
    description:
      "Organization subscription mode and trial status for eligible company/tenant administrators.",
    category: "DIRECTOR",
    requiredModule: "CORE",
    requiredPermissions: ["core.company.read"],
    supportedScopes: ["TENANT", "COMPANY"],
    defaultPosition: 9,
    defaultSize: "compact",
    allowedSizes: ["compact", "standard"],
    dataSourceId: "platform.subscriptions",
    refreshPolicySeconds: 600,
    availabilityStatus: "AVAILABLE",
    emptyStateTitle: "Subscription active",
    emptyStateDescription: "Organization workspace license is currently active.",
  },
  // Extensible future template widgets (registered only, never displayed until data source implemented)
  {
    widgetId: "future-production-wip",
    displayName: "Shop-Floor Work Orders Summary",
    description: "Live manufacturing progress across authorized plants (Phase 8).",
    category: "FACTORY",
    requiredModule: "PRODUCTION",
    requiredPermissions: ["production.work_order.read"],
    supportedScopes: ["COMPANY", "PLANT"],
    defaultPosition: 100,
    defaultSize: "wide",
    allowedSizes: ["standard", "wide"],
    dataSourceId: "manufacturing.work_orders",
    refreshPolicySeconds: 60,
    availabilityStatus: "PLANNED",
    emptyStateTitle: "Manufacturing module upcoming",
    emptyStateDescription: "Shop-floor analytics activates in a future release.",
  },
  {
    widgetId: "future-inventory-stock",
    displayName: "Stock & Material Summary",
    description: "Warehouse stock balance alerts (Phase 7).",
    category: "INVENTORY",
    requiredModule: "INVENTORY",
    requiredPermissions: ["inventory.stock.read"],
    supportedScopes: ["COMPANY", "PLANT"],
    defaultPosition: 101,
    defaultSize: "standard",
    allowedSizes: ["standard", "wide"],
    dataSourceId: "inventory.stock_ledger",
    refreshPolicySeconds: 120,
    availabilityStatus: "PLANNED",
    emptyStateTitle: "Inventory module upcoming",
    emptyStateDescription: "Inventory stock tracking activates in a future release.",
  },
];

export const VALID_DASHBOARD_WIDGET_IDS = new Set<string>(
  WORKSPACE_DASHBOARD_WIDGETS.map((w) => w.widgetId),
);

// =============================================================================
// Help Centre Articles (Static Curated Internal Documentation — No Fake Numbers)
// =============================================================================

export interface HelpArticleDto {
  slug: string;
  category:
    "GETTING_STARTED" | "DASHBOARD" | "CONTEXT_SWITCHING" | "PRODUCTIVITY" | "SECURITY" | "SUPPORT";
  categoryLabel: string;
  title: string;
  summary: string;
  sections: Array<{ heading: string; body: string }>;
  relatedRoutes: Array<{ label: string; href: string }>;
}

export const WORKSPACE_HELP_ARTICLES: readonly HelpArticleDto[] = [
  {
    slug: "getting-started",
    category: "GETTING_STARTED",
    categoryLabel: "Getting Started",
    title: "Getting Started with Your Plantivo ERP Workspace",
    summary:
      "Navigate your personalized ERP workspace shell, shortcuts, and organization modules safely.",
    sections: [
      {
        heading: "Workspace Navigation & Layout",
        body: "Use the collapsible left sidebar (Ctrl/Cmd+K for quick jump) to switch between your Dashboard, My Workspace, Tasks, Calendar, Notes, Favorites, Notifications, and Account Settings. The sidebar dynamically reflects only the modules and capabilities licensed for your organization and authorized for your role.",
      },
      {
        heading: "Theme & Display Density",
        body: "Switch between Light, Dark, or System themes from the top header or Settings -> Preferences & Appearance. Choose Compact density for high-volume operational tables or Comfortable density for daily planning.",
      },
    ],
    relatedRoutes: [
      { label: "Open Dashboard", href: "/dashboard" },
      { label: "Preferences & Appearance", href: "/settings/preferences" },
    ],
  },
  {
    slug: "understanding-dashboard",
    category: "DASHBOARD",
    categoryLabel: "Understanding Your Dashboard",
    title: "Understanding Your Personalized Dashboard",
    summary:
      "Learn how KPI cards, real task completion charts, and customizable widget layouts work.",
    sections: [
      {
        heading: "Real-Time Workspace Metrics",
        body: "Dashboard cards display real counts from your open tasks, due-today deadlines, overdue items, completed items, upcoming calendar schedule, and unread notifications scoped to your active company and plant.",
      },
      {
        heading: "Customizing Your Widget Arrangement",
        body: "Click Customize Dashboard to toggle visible widgets, resize panels, reorder blocks via keyboard arrows, or reset to the capability-based default template. Preferences are persisted per company in PostgreSQL.",
      },
    ],
    relatedRoutes: [
      { label: "Dashboard", href: "/dashboard" },
      { label: "My Workspace", href: "/workspace" },
    ],
  },
  {
    slug: "switching-companies",
    category: "CONTEXT_SWITCHING",
    categoryLabel: "Switching Companies",
    title: "Switching Between Authorized Companies & Organizations",
    summary:
      "Move cleanly between legal entities or tenants with session rotation and cache isolation.",
    sections: [
      {
        heading: "Company Switcher",
        body: "Use the Company Switcher in the top header when you belong to multiple legal entities within your organization. Switching companies rotates your session context, clears previous company query caches, and refreshes active navigation and permissions.",
      },
      {
        heading: "Multi-Organization Handoff",
        body: "If your email identity holds memberships in multiple separate organizations, use Switch Organization from your profile menu to perform a verified cross-host workspace handoff.",
      },
    ],
    relatedRoutes: [{ label: "My Profile", href: "/profile" }],
  },
  {
    slug: "selecting-plant",
    category: "CONTEXT_SWITCHING",
    categoryLabel: "Selecting a Plant",
    title: "Working with Authorized Plant Context",
    summary:
      "Understand how single-plant auto-selection, consolidated views, and plant filters behave.",
    sections: [
      {
        heading: "Plant Selection Scope",
        body: "When your active company operates multiple manufacturing plants and your role permits cross-plant visibility, the header displays a Plant Selector. Selecting a specific plant narrows dashboard tasks and schedule items associated with that facility. Roles scoped strictly to one plant automatically lock to that authorized plant.",
      },
    ],
    relatedRoutes: [{ label: "Preferences", href: "/settings/preferences" }],
  },
  {
    slug: "managing-tasks",
    category: "PRODUCTIVITY",
    categoryLabel: "Managing Personal Tasks",
    title: "Managing Personal Tasks & Kanban Board",
    summary:
      "Create personal tasks, track due-date deadlines, switch between List/Kanban/Calendar views, and archive finished items.",
    sections: [
      {
        heading: "List, Kanban, and Calendar Views",
        body: "Create tasks from /tasks/new or the header Quick Actions (+) menu. Transition statuses cleanly via buttons, dropdowns, or keyboard-accessible column move controls in Kanban view without accidental permanent deletion.",
      },
    ],
    relatedRoutes: [
      { label: "My Tasks", href: "/tasks" },
      { label: "Create Task", href: "/tasks/new" },
    ],
  },
  {
    slug: "using-calendar",
    category: "PRODUCTIVITY",
    categoryLabel: "Using the Calendar",
    title: "Using the Personal Calendar & Reminders",
    summary: "Schedule timed or all-day events with accurate UTC storage and timezone display.",
    sections: [
      {
        heading: "All-Day vs Timed Events",
        body: "Timed events use your configured timezone to display exact start and end times while persisting UTC instants. All-day events store pure calendar dates so timezone changes never shift the intended calendar day.",
      },
    ],
    relatedRoutes: [{ label: "Calendar", href: "/calendar" }],
  },
  {
    slug: "managing-notifications",
    category: "PRODUCTIVITY",
    categoryLabel: "Managing Notifications",
    title: "Managing Notifications & Reminder Alerts",
    summary:
      "Review scheduled task reminders, event alerts, and unread indicators in the Notification Centre.",
    sections: [
      {
        heading: "Background Reminder Delivery",
        body: "Plantivo processes due task and calendar reminders through deduplicated background queues. Completing or cancelling an item automatically suppresses pending reminders.",
      },
    ],
    relatedRoutes: [{ label: "Notification Centre", href: "/notifications" }],
  },
  {
    slug: "changing-password",
    category: "SECURITY",
    categoryLabel: "Changing Your Password",
    title: "Updating Your Account Passphrase",
    summary: "Keep your customer workspace account protected with Plantivo's passphrase policy.",
    sections: [
      {
        heading: "Passphrase Requirements",
        body: "Navigate to Account Security to change your passphrase at any time. Plantivo requires at least 15 characters and rejects known compromised passphrases. Changing your passphrase increments credential versions across active sessions.",
      },
    ],
    relatedRoutes: [{ label: "Account Security", href: "/settings/security" }],
  },
  {
    slug: "setting-up-mfa",
    category: "SECURITY",
    categoryLabel: "Setting Up MFA",
    title: "Enrolling an Authenticator App (TOTP MFA) & Recovery Codes",
    summary: "Protect privileged company and employee operations with two-factor authentication.",
    sections: [
      {
        heading: "TOTP & Recovery Codes",
        body: "Scan the generated authenticator QR code under Account Security and store your single-use recovery codes offline. Tenant administrators may enforce mandatory MFA at the organization policy level.",
      },
    ],
    relatedRoutes: [{ label: "Account Security", href: "/settings/security" }],
  },
  {
    slug: "managing-devices",
    category: "SECURITY",
    categoryLabel: "Managing Active Devices",
    title: "Reviewing & Revoking Active Sessions",
    summary: "Inspect signed-in browsers, check login history, and sign out other devices.",
    sections: [
      {
        heading: "Session Control",
        body: "Under Active Sessions you can revoke an individual browser session or sign out all other active devices immediately. Login History provides a transparent record of recent authentication attempts.",
      },
    ],
    relatedRoutes: [
      { label: "Active Sessions", href: "/settings/sessions" },
      { label: "Login History", href: "/settings/login-history" },
    ],
  },
  {
    slug: "contacting-administrator",
    category: "SUPPORT",
    categoryLabel: "Contacting Your Administrator",
    title: "Requesting Module Access, Company Assignment, or Support",
    summary:
      "How to reach your organization's configured support contact or Plantivo administrator.",
    sections: [
      {
        heading: "Access & Role Changes",
        body: "Role permissions, company access, and licensed modules are governed centrally by your organization administrator. Use the verified organization support contact details shown below when configured.",
      },
    ],
    relatedRoutes: [
      { label: "Modules Launcher", href: "/workspace/modules" },
      { label: "My Profile", href: "/profile" },
    ],
  },
];

// =============================================================================
// Phase 4 Workspace DTO Contracts
// =============================================================================

export interface WorkspacePlantContextResponse {
  activeCompanyId: string | null;
  activePlant: AuthorizedPlantOption | null;
  availablePlants: AuthorizedPlantOption[];
  consolidatedAllowed: boolean;
  switcherVisible: boolean;
  contextModel: "PER_SESSION_VALIDATED";
}

export interface WorkspaceNavigationItemDto {
  key: string;
  label: string;
  section: NavigationSectionId;
  sectionLabel: string;
  route: string;
  iconName: string;
  sortOrder: number;
  moduleCode: ModuleCode;
  badgeCount: number | null;
  favoriteEligible: boolean;
  isFavorite: boolean;
  matchPrefixes?: readonly string[] | undefined;
}

export interface WorkspaceNavigationSectionDto {
  section: NavigationSectionId;
  sectionLabel: string;
  items: WorkspaceNavigationItemDto[];
}

export interface WorkspaceNavigationResponse {
  sections: WorkspaceNavigationSectionDto[];
  favorites: WorkspaceFavoriteItem[];
  recentPages: WorkspaceRecentPageItem[];
  quickActions: QuickActionRegistryEntry[];
  badges: {
    openTasks: number;
    unreadNotifications: number;
    upcomingEvents: number;
  };
}

export type WorkspaceModuleAvailabilityStatus =
  | "AVAILABLE_AUTHORIZED"
  | "LICENSED_UNIMPLEMENTED"
  | "DISABLED_BY_ADMIN"
  | "NOT_IN_PLAN"
  | "RESTRICTED_BY_PERMISSION";

export interface WorkspaceModuleItem {
  moduleCode: ModuleCode;
  name: string;
  description: string | null;
  category: string;
  availabilityStatus: WorkspaceModuleAvailabilityStatus;
  destinationRoute: string | null;
  isFavorite: boolean;
  navigationKey: string | null;
}

export interface WorkspaceModulesResponse {
  modules: WorkspaceModuleItem[];
  isTenantAdminOverviewEligible: boolean;
  adminAvailabilityOverview: WorkspaceModuleItem[] | null;
  subscriptionStatus: SubscriptionStatus | null;
  accessMode: SubscriptionAccessMode;
}

export type ThemeMode = "light" | "dark" | "system";
export type DensityMode = "comfortable" | "compact";
export type DateDisplayFormat = "DD MMM YYYY" | "YYYY-MM-DD" | "DD/MM/YYYY" | "MM/DD/YYYY";
export type TimeDisplayFormat = "12h" | "24h";
export type NumberDisplayFormat = "en-IN" | "en-US";
export type TaskViewMode = "list" | "kanban" | "calendar";
export type CalendarViewMode = "month" | "week" | "day" | "agenda";

export interface TablePreferenceState {
  columnVisibility?: Record<string, boolean> | undefined;
  columnOrder?: string[] | undefined;
  pageSize?: number | undefined;
}

export interface WorkspacePreferencesDto {
  tenantId: string;
  userId: string;
  defaultCompanyId: string | null;
  defaultPlantId: string | null;
  preferredDisplayName: string | null;
  avatarUrl: string | null;
  theme: ThemeMode;
  density: DensityMode;
  reducedMotion: boolean;
  sidebarCollapsed: boolean;
  timezone: string;
  dateFormat: DateDisplayFormat;
  timeFormat: TimeDisplayFormat;
  numberFormat: NumberDisplayFormat;
  language: "en";
  defaultLandingPage: string;
  defaultTaskView: TaskViewMode;
  defaultCalendarView: CalendarViewMode;
  tablePageSize: number;
  workspaceSectionOrder: string[];
  tablePreferences: Record<string, TablePreferenceState>;
  taskRemindersEnabled: boolean;
  calendarRemindersEnabled: boolean;
  appNotificationsEnabled: boolean;
  emailNotificationsEnabled: boolean;
  version: number;
  updatedAt: string;
}

export type WorkspaceTaskPriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
export type WorkspaceTaskStatus = "TODO" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";

export interface WorkspaceTaskItem {
  id: string;
  tenantId: string;
  companyId: string;
  plantId: string | null;
  plantName: string | null;
  ownerUserId: string;
  title: string;
  description: string | null;
  priority: WorkspaceTaskPriority;
  status: WorkspaceTaskStatus;
  category: string;
  labels: string[];
  startDate: string | null;
  dueDate: string | null;
  dueAt: string | null;
  reminderAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  archivedAt: string | null;
  isOverdue: boolean;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface WorkspaceTaskHistoryItem {
  id: string;
  taskId: string;
  actorUserId: string;
  actorName: string;
  action:
    "CREATED" | "UPDATED" | "STATUS_CHANGED" | "COMPLETED" | "REOPENED" | "CANCELLED" | "ARCHIVED";
  fromStatus: string | null;
  toStatus: string | null;
  safeChangeSummary: Record<string, unknown>;
  createdAt: string;
}

export type WorkspaceCalendarEventType = "PERSONAL" | "MEETING" | "REMINDER" | "DEADLINE";
export type WorkspaceCalendarEventStatus = "SCHEDULED" | "CANCELLED";

export interface WorkspaceCalendarEventItem {
  id: string;
  tenantId: string;
  companyId: string;
  plantId: string | null;
  plantName: string | null;
  ownerUserId: string;
  title: string;
  description: string | null;
  eventType: WorkspaceCalendarEventType;
  startsAt: string | null;
  endsAt: string | null;
  allDay: boolean;
  startDate: string | null;
  endDate: string | null;
  timezone: string;
  location: string | null;
  color: string;
  status: WorkspaceCalendarEventStatus;
  reminderAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export type WorkspaceNoteColor = "slate" | "emerald" | "amber" | "sky" | "rose";

export interface WorkspacePersonalNoteItem {
  id: string;
  tenantId: string;
  companyId: string;
  ownerUserId: string;
  title: string;
  content: string;
  colorLabel: WorkspaceNoteColor;
  pinned: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface WorkspaceFavoriteItem {
  id: string;
  navigationKey: string;
  label: string;
  route: string;
  iconName: string;
  sectionLabel: string;
  pinned: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface WorkspaceRecentPageItem {
  id: string;
  navigationKey: string;
  label: string;
  route: string;
  iconName: string;
  lastVisitedAt: string;
}

export type WorkspaceNotificationCategory =
  | "TASK_DUE"
  | "TASK_OVERDUE"
  | "EVENT_REMINDER"
  | "ACCOUNT_SECURITY"
  | "MEMBERSHIP_UPDATE"
  | "COMPANY_ACCESS_CHANGE"
  | "MODULE_ACCESS_CHANGE"
  | "SUBSCRIPTION_NOTICE";

export interface WorkspaceNotificationItem {
  id: string;
  category: WorkspaceNotificationCategory;
  severity: "info" | "warning" | "high" | "critical";
  title: string;
  safeMessage: string;
  destinationKey: string | null;
  destinationRoute: string | null;
  resourceReference: string | null;
  readAt: string | null;
  createdAt: string;
}

export type WorkspaceDashboardRangePreset = "today" | "week" | "month" | "custom";

export interface WorkspaceDashboardSummaryResponse {
  range: {
    preset: WorkspaceDashboardRangePreset;
    from: string;
    to: string;
  };
  kpis: {
    openTasks: number;
    tasksDueToday: number;
    overdueTasks: number;
    completedTasks: number;
    upcomingEvents: number;
    unreadNotifications: number;
  };
  recentTasks: WorkspaceTaskItem[];
  upcomingEvents: WorkspaceCalendarEventItem[];
  securityNotice: {
    showNotice: boolean;
    mfaRequiredPending: boolean;
    mfaRecommended: boolean;
    sessionExpiringSoon: boolean;
    message: string | null;
  };
  subscriptionNotice: {
    eligible: boolean;
    accessMode: SubscriptionAccessMode;
    subscriptionStatus: SubscriptionStatus | null;
    daysRemaining: number | null;
    message: string | null;
  };
}

export interface WorkspaceTaskAnalyticsResponse {
  statusBreakdown: Array<{ status: WorkspaceTaskStatus; label: string; count: number }>;
  priorityBreakdown: Array<{ priority: WorkspaceTaskPriority; label: string; count: number }>;
  completionTrend: Array<{ date: string; created: number; completed: number }>;
  overdueCount: number;
  hasHistoricalRecords: boolean;
}

export interface WorkspaceDashboardLayoutResponse {
  templateKey: DashboardTemplateCategory;
  layoutVersion: number;
  version: number;
  widgets: DashboardWidgetLayoutItem[];
  availableWidgets: DashboardWidgetDefinition[];
}

export interface WorkspaceActivityItem {
  id: string;
  source: "AUDIT" | "SECURITY";
  eventType: string;
  title: string;
  entityType: string;
  entityId: string;
  outcome: string;
  safeMetadata: Record<string, unknown>;
  createdAt: string;
}

export interface WorkspaceSearchResult {
  query: string;
  groups: {
    navigation: Array<{
      key: string;
      label: string;
      sectionLabel: string;
      route: string;
      iconName: string;
    }>;
    modules: Array<{ moduleCode: ModuleCode; name: string; category: string; route: string }>;
    tasks: Array<{
      id: string;
      title: string;
      status: WorkspaceTaskStatus;
      priority: WorkspaceTaskPriority;
      dueDate: string | null;
      route: string;
    }>;
    events: Array<{
      id: string;
      title: string;
      eventType: WorkspaceCalendarEventType;
      whenLabel: string;
      route: string;
    }>;
    notes: Array<{
      id: string;
      title: string;
      pinned: boolean;
      colorLabel: WorkspaceNoteColor;
      route: string;
    }>;
    favorites: WorkspaceFavoriteItem[];
    help: Array<{ slug: string; title: string; categoryLabel: string; route: string }>;
  };
}

export interface WorkspaceProfileResponse {
  userId: string;
  displayName: string;
  preferredDisplayName: string | null;
  effectiveDisplayName: string;
  normalizedEmail: string;
  employeeCode: string | null;
  membershipType: "MEMBER" | "ADMIN" | "OWNER";
  status: string;
  avatarUrl: string | null;
  avatarContentType: string | null;
  avatarSizeBytes: number | null;
  organization: {
    tenantId: string;
    tenantCode: string;
    displayName: string;
    industry: string;
    defaultTimezone: string;
    defaultCurrency: string;
  };
  activeCompany: {
    companyId: string;
    companyCode: string;
    legalName: string;
    displayName: string;
  } | null;
  authorizedCompaniesCount: number;
  activePlant: AuthorizedPlantOption | null;
  roleCodes: string[];
  mfaEnabled: boolean;
  lastLoginAt: string | null;
}

export interface WorkspaceOverviewResponse {
  dashboard: WorkspaceDashboardSummaryResponse;
  recentNotes: WorkspacePersonalNoteItem[];
  notifications: WorkspaceNotificationItem[];
  sectionOrder: string[];
}
