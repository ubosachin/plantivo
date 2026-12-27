import type {
  DateDisplayFormat,
  DensityMode,
  NumberDisplayFormat,
  TenantBrandingConfig,
  ThemeMode,
  TimeDisplayFormat,
} from "@plantivo/contracts";

function parseHexRgb(hex: string): [number, number, number] | null {
  const m = /^#([0-9A-Fa-f]{6})$/.exec(hex.trim());
  if (!m || !m[1]) return null;
  const n = Number.parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function relativeLuminance(rgb: [number, number, number]): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(rgb[0]) + 0.7152 * toLinear(rgb[1]) + 0.0722 * toLinear(rgb[2]);
}

export function computeWcagContrast(hexA: string, hexB: string): number {
  const a = parseHexRgb(hexA);
  const b = parseHexRgb(hexB);
  if (!a || !b) return 1;
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Ensures customer tenant branding colors never degrade text readability or WCAG contrast.
 */
export function resolveSafeTenantCssVariables(params: {
  branding: TenantBrandingConfig;
  isDark: boolean;
}): Record<string, string> {
  const { branding, isDark } = params;
  if (isDark) {
    const safeDarkAccent =
      computeWcagContrast(branding.accentColor, "#132126") >= 3.5
        ? branding.accentColor
        : "#20C69A";
    return {
      "--plantivo-sidebar-bg": "#081C19",
      "--plantivo-sidebar-active": "#185348",
      "--plantivo-primary": "#14B88A",
      "--plantivo-primary-hover": "#109E77",
      "--plantivo-accent": safeDarkAccent,
    };
  }

  const primaryOk = computeWcagContrast(branding.primaryColor, "#FFFFFF") >= 4.5;
  const secondaryOk = computeWcagContrast(branding.secondaryColor, "#FFFFFF") >= 4.5;
  const accentOk = computeWcagContrast(branding.accentColor, "#FFFFFF") >= 2.2;

  return {
    "--plantivo-primary": primaryOk ? branding.primaryColor : "#123B36",
    "--plantivo-primary-hover": secondaryOk ? branding.secondaryColor : "#0D302C",
    "--plantivo-sidebar-bg": secondaryOk ? branding.secondaryColor : "#0C302C",
    "--plantivo-sidebar-active": primaryOk ? branding.primaryColor : "#185348",
    "--plantivo-accent": accentOk ? branding.accentColor : "#14B88A",
  };
}

export function formatWorkspaceDate(
  input: string | Date | null | undefined,
  options?: {
    dateFormat?: DateDisplayFormat | undefined;
    timezone?: string | undefined;
    dateOnly?: boolean | undefined;
  },
): string {
  if (!input) return "—";
  const format = options?.dateFormat ?? "DD MMM YYYY";
  const tz = options?.timezone || "UTC";

  let year: string;
  let monthIdx: number;
  let day: string;

  if (options?.dateOnly && typeof input === "string" && /^\d{4}-\d{2}-\d{2}/.test(input)) {
    const [y, m, d] = input.slice(0, 10).split("-");
    year = y ?? "2026";
    monthIdx = Number(m ?? "1") - 1;
    day = d ?? "01";
  } else {
    const dt = input instanceof Date ? input : new Date(input);
    if (Number.isNaN(dt.getTime())) return "—";
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: tz,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(dt);
      year = parts.find((p) => p.type === "year")?.value ?? "2026";
      monthIdx = Number(parts.find((p) => p.type === "month")?.value ?? "1") - 1;
      day = parts.find((p) => p.type === "day")?.value ?? "01";
    } catch {
      year = String(dt.getUTCFullYear());
      monthIdx = dt.getUTCMonth();
      day = String(dt.getUTCDate()).padStart(2, "0");
    }
  }

  const mm = String(monthIdx + 1).padStart(2, "0");
  const monthsShort = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const mmm = monthsShort[monthIdx] ?? "Jan";

  if (format === "YYYY-MM-DD") return `${year}-${mm}-${day}`;
  if (format === "DD/MM/YYYY") return `${day}/${mm}/${year}`;
  if (format === "MM/DD/YYYY") return `${mm}/${day}/${year}`;
  return `${day} ${mmm} ${year}`;
}

export function formatWorkspaceDateTime(
  input: string | Date | null | undefined,
  options?: {
    dateFormat?: DateDisplayFormat | undefined;
    timeFormat?: TimeDisplayFormat | undefined;
    timezone?: string | undefined;
  },
): string {
  if (!input) return "—";
  const dt = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(dt.getTime())) return "—";
  const datePart = formatWorkspaceDate(dt, {
    dateFormat: options?.dateFormat,
    timezone: options?.timezone,
  });
  const tz = options?.timezone || "UTC";
  const hour12 = options?.timeFormat === "12h";
  try {
    const timePart = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour: "2-digit",
      minute: "2-digit",
      hour12,
    }).format(dt);
    return `${datePart}, ${timePart}`;
  } catch {
    return `${datePart}, ${dt.toISOString().slice(11, 16)} UTC`;
  }
}

export function formatWorkspaceNumber(
  value: number,
  locale: NumberDisplayFormat = "en-IN",
): string {
  if (!Number.isFinite(value)) return "0";
  return new Intl.NumberFormat(locale).format(value);
}

export interface LocalUiPrefMirror {
  theme: ThemeMode;
  density: DensityMode;
  reducedMotion: boolean;
  sidebarCollapsed: boolean;
}

const PREF_MIRROR_KEY = "plantivo_erp_ui_prefs_v1";
const PREF_EVENT = "plantivo-erp-ui-pref-change";

export const DEFAULT_LOCAL_UI_PREFS: LocalUiPrefMirror = {
  theme: "light",
  density: "comfortable",
  reducedMotion: false,
  sidebarCollapsed: false,
};

let cachedRawMirror: string | null = null;
let cachedParsedMirror: LocalUiPrefMirror = DEFAULT_LOCAL_UI_PREFS;

export function subscribeUiPrefs(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(PREF_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(PREF_EVENT, callback);
  };
}

export function readUiPrefsSnapshot(): LocalUiPrefMirror {
  if (typeof window === "undefined") return DEFAULT_LOCAL_UI_PREFS;
  try {
    const raw = window.localStorage.getItem(PREF_MIRROR_KEY);
    if (!raw) return DEFAULT_LOCAL_UI_PREFS;
    if (raw === cachedRawMirror) return cachedParsedMirror;
    const parsed = JSON.parse(raw) as Partial<LocalUiPrefMirror>;
    cachedRawMirror = raw;
    cachedParsedMirror = {
      theme:
        parsed.theme === "light" || parsed.theme === "dark" || parsed.theme === "system"
          ? parsed.theme
          : "light",
      density:
        parsed.density === "comfortable" || parsed.density === "compact"
          ? parsed.density
          : "comfortable",
      reducedMotion: Boolean(parsed.reducedMotion),
      sidebarCollapsed: Boolean(parsed.sidebarCollapsed),
    };
    return cachedParsedMirror;
  } catch {
    return DEFAULT_LOCAL_UI_PREFS;
  }
}

export function writeUiPrefsMirror(next: Partial<LocalUiPrefMirror>) {
  if (typeof window === "undefined") return;
  try {
    const curr = readUiPrefsSnapshot();
    const merged: LocalUiPrefMirror = { ...curr, ...next };
    const raw = JSON.stringify(merged);
    cachedRawMirror = raw;
    cachedParsedMirror = merged;
    window.localStorage.setItem(PREF_MIRROR_KEY, raw);
    window.dispatchEvent(new Event(PREF_EVENT));
  } catch {
    // Ignore local storage errors
  }
}
