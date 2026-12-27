import {
  Activity,
  Bell,
  Briefcase,
  Building2,
  Calendar,
  CalendarPlus,
  CheckSquare,
  FilePlus2,
  Grid2x2,
  HelpCircle,
  History,
  LayoutDashboard,
  MonitorSmartphone,
  PlusCircle,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  StickyNote,
  User,
  type LucideIcon,
} from "lucide-react";

const ICON_MAP: Record<string, LucideIcon> = {
  LayoutDashboard,
  Briefcase,
  Grid2x2,
  CheckSquare,
  Calendar,
  StickyNote,
  Bell,
  Star,
  Activity,
  User,
  SlidersHorizontal,
  ShieldCheck,
  MonitorSmartphone,
  History,
  HelpCircle,
  PlusCircle,
  CalendarPlus,
  FilePlus2,
  Building2,
};

export function resolveNavIcon(iconName: string): LucideIcon {
  return ICON_MAP[iconName] ?? LayoutDashboard;
}
