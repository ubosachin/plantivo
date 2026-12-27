"use client";

import type {
  DateDisplayFormat,
  DensityMode,
  NumberDisplayFormat,
  ThemeMode,
  TimeDisplayFormat,
  WorkspacePreferencesDto,
} from "@plantivo/contracts";
import * as React from "react";

import {
  DEFAULT_LOCAL_UI_PREFS,
  readUiPrefsSnapshot,
  subscribeUiPrefs,
  writeUiPrefsMirror,
} from "../lib/workspace-theme";

interface WorkspaceContextValue {
  theme: ThemeMode;
  isDark: boolean;
  density: DensityMode;
  reducedMotion: boolean;
  sidebarCollapsed: boolean;
  timezone: string;
  dateFormat: DateDisplayFormat;
  timeFormat: TimeDisplayFormat;
  numberFormat: NumberDisplayFormat;
  hasUnsavedChanges: boolean;
  setHasUnsavedChanges: (dirty: boolean) => void;
  setLocalTheme: (theme: ThemeMode) => void;
  setLocalDensity: (density: DensityMode) => void;
  setLocalSidebarCollapsed: (collapsed: boolean) => void;
  syncFromServerPreferences: (prefs: WorkspacePreferencesDto) => void;
}

const WorkspaceUiContext = React.createContext<WorkspaceContextValue | null>(null);

function getSystemDarkSnapshot(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function subscribeSystemDark(callback: () => void) {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

export function WorkspaceUiProvider({ children }: { children: React.ReactNode }) {
  const localPrefs = React.useSyncExternalStore(
    subscribeUiPrefs,
    readUiPrefsSnapshot,
    () => DEFAULT_LOCAL_UI_PREFS,
  );
  const systemDark = React.useSyncExternalStore(
    subscribeSystemDark,
    getSystemDarkSnapshot,
    () => false,
  );

  const [serverLocale, setServerLocale] = React.useState<{
    timezone: string;
    dateFormat: DateDisplayFormat;
    timeFormat: TimeDisplayFormat;
    numberFormat: NumberDisplayFormat;
  }>({
    timezone: "Asia/Kolkata",
    dateFormat: "DD MMM YYYY",
    timeFormat: "24h",
    numberFormat: "en-IN",
  });

  const [hasUnsavedChanges, setHasUnsavedChanges] = React.useState(false);

  const isDark = localPrefs.theme === "dark" || (localPrefs.theme === "system" && systemDark);

  React.useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
  }, [isDark]);

  React.useEffect(() => {
    document.documentElement.dataset["density"] = localPrefs.density;
  }, [localPrefs.density]);

  React.useEffect(() => {
    document.documentElement.dataset["reducedMotion"] = localPrefs.reducedMotion ? "true" : "false";
  }, [localPrefs.reducedMotion]);

  const syncFromServerPreferences = React.useCallback((prefs: WorkspacePreferencesDto) => {
    writeUiPrefsMirror({
      theme: prefs.theme,
      density: prefs.density,
      reducedMotion: prefs.reducedMotion,
      sidebarCollapsed: prefs.sidebarCollapsed,
    });
    setServerLocale({
      timezone: prefs.timezone,
      dateFormat: prefs.dateFormat,
      timeFormat: prefs.timeFormat,
      numberFormat: prefs.numberFormat,
    });
  }, []);

  const value = React.useMemo<WorkspaceContextValue>(
    () => ({
      theme: localPrefs.theme,
      isDark,
      density: localPrefs.density,
      reducedMotion: localPrefs.reducedMotion,
      sidebarCollapsed: localPrefs.sidebarCollapsed,
      timezone: serverLocale.timezone,
      dateFormat: serverLocale.dateFormat,
      timeFormat: serverLocale.timeFormat,
      numberFormat: serverLocale.numberFormat,
      hasUnsavedChanges,
      setHasUnsavedChanges,
      setLocalTheme: (theme) => writeUiPrefsMirror({ theme }),
      setLocalDensity: (density) => writeUiPrefsMirror({ density }),
      setLocalSidebarCollapsed: (sidebarCollapsed) => writeUiPrefsMirror({ sidebarCollapsed }),
      syncFromServerPreferences,
    }),
    [
      hasUnsavedChanges,
      isDark,
      localPrefs.density,
      localPrefs.reducedMotion,
      localPrefs.sidebarCollapsed,
      localPrefs.theme,
      serverLocale.dateFormat,
      serverLocale.numberFormat,
      serverLocale.timeFormat,
      serverLocale.timezone,
      syncFromServerPreferences,
    ],
  );

  return <WorkspaceUiContext.Provider value={value}>{children}</WorkspaceUiContext.Provider>;
}

export function useWorkspaceUi() {
  const ctx = React.useContext(WorkspaceUiContext);
  if (!ctx) {
    throw new Error("useWorkspaceUi must be used within WorkspaceUiProvider.");
  }
  return ctx;
}
