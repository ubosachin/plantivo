"use client";

import type {
  CalendarViewMode,
  DateDisplayFormat,
  DensityMode,
  NumberDisplayFormat,
  TaskViewMode,
  ThemeMode,
  TimeDisplayFormat,
} from "@plantivo/contracts";
import {
  Alert,
  Button,
  ConfirmDialog,
  ErrorState,
  FormField,
  FormSection,
  LoadingSkeleton,
  PageHeader,
  RadioGroupField,
  SelectField,
  SubmitButton,
  SwitchField,
  mapSafeAuthErrorMessage,
} from "@plantivo/ui";
import { updatePreferencesSchema } from "@plantivo/validation";
import { RotateCcw, Shield } from "lucide-react";
import * as React from "react";

import { useTenantAuth } from "../../hooks/use-tenant-auth";
import {
  usePreferencesMutations,
  useWorkspacePlants,
  useWorkspacePreferences,
} from "../../hooks/use-workspace";
import { useWorkspaceUi } from "../../providers/workspace-context";

const COMMON_TIMEZONES = [
  "Asia/Kolkata",
  "UTC",
  "Asia/Dubai",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Chicago",
  "America/Los_Angeles",
] as const;

export function PreferencesView() {
  const { data: me } = useTenantAuth();
  const prefsQuery = useWorkspacePreferences();
  const plantsQuery = useWorkspacePlants();
  const { updatePreferences, resetPreferences } = usePreferencesMutations();
  const {
    setLocalTheme,
    setLocalDensity,
    setLocalSidebarCollapsed,
    syncFromServerPreferences,
    setHasUnsavedChanges,
  } = useWorkspaceUi();

  const prefs = prefsQuery.data;

  const [theme, setTheme] = React.useState<ThemeMode>("light");
  const [density, setDensity] = React.useState<DensityMode>("comfortable");
  const [reducedMotion, setReducedMotion] = React.useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState(false);

  const [timezone, setTimezone] = React.useState("Asia/Kolkata");
  const [dateFormat, setDateFormat] = React.useState<DateDisplayFormat>("DD MMM YYYY");
  const [timeFormat, setTimeFormat] = React.useState<TimeDisplayFormat>("24h");
  const [numberFormat, setNumberFormat] = React.useState<NumberDisplayFormat>("en-IN");

  const [defaultCompanyId, setDefaultCompanyId] = React.useState("");
  const [defaultPlantId, setDefaultPlantId] = React.useState("");
  const [defaultLandingPage, setDefaultLandingPage] = React.useState("/dashboard");
  const [defaultTaskView, setDefaultTaskView] = React.useState<TaskViewMode>("list");
  const [defaultCalendarView, setDefaultCalendarView] = React.useState<CalendarViewMode>("month");
  const [tablePageSize, setTablePageSize] = React.useState("25");

  const [taskRemindersEnabled, setTaskRemindersEnabled] = React.useState(true);
  const [calendarRemindersEnabled, setCalendarRemindersEnabled] = React.useState(true);
  const [appNotificationsEnabled, setAppNotificationsEnabled] = React.useState(true);
  const [emailNotificationsEnabled, setEmailNotificationsEnabled] = React.useState(false);

  const [dirty, setDirty] = React.useState(false);
  const [confirmReset, setConfirmReset] = React.useState(false);
  const [feedbackError, setFeedbackError] = React.useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = React.useState<string | null>(null);

  const hydrateFromServer = React.useCallback((p: NonNullable<typeof prefs>) => {
    setTheme(p.theme);
    setDensity(p.density);
    setReducedMotion(p.reducedMotion);
    setSidebarCollapsed(p.sidebarCollapsed);
    setTimezone(p.timezone);
    setDateFormat(p.dateFormat);
    setTimeFormat(p.timeFormat);
    setNumberFormat(p.numberFormat);
    setDefaultCompanyId(p.defaultCompanyId ?? "");
    setDefaultPlantId(p.defaultPlantId ?? "");
    setDefaultLandingPage(p.defaultLandingPage);
    setDefaultTaskView(p.defaultTaskView);
    setDefaultCalendarView(p.defaultCalendarView);
    setTablePageSize(String(p.tablePageSize));
    setTaskRemindersEnabled(p.taskRemindersEnabled);
    setCalendarRemindersEnabled(p.calendarRemindersEnabled);
    setAppNotificationsEnabled(p.appNotificationsEnabled);
    setEmailNotificationsEnabled(p.emailNotificationsEnabled);
    setDirty(false);
  }, []);

  const hydratedVersionRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!prefs) return;
    const key = `${prefs.userId}:${prefs.version}:${prefs.updatedAt}`;
    if (hydratedVersionRef.current !== key && !dirty) {
      hydratedVersionRef.current = key;
      hydrateFromServer(prefs);
    }
  }, [dirty, hydrateFromServer, prefs]);

  React.useEffect(() => {
    setHasUnsavedChanges(dirty);
    return () => setHasUnsavedChanges(false);
  }, [dirty, setHasUnsavedChanges]);

  if (prefsQuery.isLoading) {
    return <LoadingSkeleton rows={6} variant="detail" />;
  }

  if (prefsQuery.isError || !prefs) {
    return (
      <ErrorState
        title="Unable to load user preferences"
        message={mapSafeAuthErrorMessage(prefsQuery.error)}
        onRetry={() => void prefsQuery.refetch()}
      />
    );
  }

  const authorizedCompanies = me?.availableCompanies ?? [];
  const activeCompanyId = me?.activeCompany?.companyId ?? "";
  const availablePlants = plantsQuery.data?.availablePlants ?? [];
  const plantsMatchCompany = !defaultCompanyId || defaultCompanyId === activeCompanyId;

  const timezoneOptions = COMMON_TIMEZONES.includes(timezone as (typeof COMMON_TIMEZONES)[number])
    ? COMMON_TIMEZONES
    : [timezone, ...COMMON_TIMEZONES];

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!prefs) return;
    setFeedbackError(null);
    setFeedbackSuccess(null);

    const payload = {
      theme,
      density,
      reducedMotion,
      sidebarCollapsed,
      timezone,
      dateFormat,
      timeFormat,
      numberFormat,
      language: "en" as const,
      defaultCompanyId: defaultCompanyId || null,
      defaultPlantId: plantsMatchCompany && defaultPlantId ? defaultPlantId : null,
      defaultLandingPage,
      defaultTaskView,
      defaultCalendarView,
      tablePageSize: Number(tablePageSize),
      taskRemindersEnabled,
      calendarRemindersEnabled,
      appNotificationsEnabled,
      emailNotificationsEnabled,
      expectedVersion: prefs.version,
    };

    const parsed = updatePreferencesSchema.safeParse(payload);
    if (!parsed.success) {
      setFeedbackError(parsed.error.issues[0]?.message ?? "Invalid preferences selection.");
      return;
    }

    try {
      const saved = await updatePreferences.mutateAsync(payload);
      syncFromServerPreferences(saved);
      hydrateFromServer(saved);
      hydratedVersionRef.current = `${saved.userId}:${saved.version}:${saved.updatedAt}`;
      setFeedbackSuccess("Workspace preferences saved.");
    } catch (err) {
      setFeedbackError(mapSafeAuthErrorMessage(err));
    }
  }

  async function handleConfirmReset() {
    setFeedbackError(null);
    setFeedbackSuccess(null);
    try {
      const reset = await resetPreferences.mutateAsync();
      syncFromServerPreferences(reset);
      hydrateFromServer(reset);
      hydratedVersionRef.current = `${reset.userId}:${reset.version}:${reset.updatedAt}`;
      setConfirmReset(false);
      setFeedbackSuccess("Workspace preferences reset to Plantivo defaults.");
    } catch (err) {
      setFeedbackError(mapSafeAuthErrorMessage(err));
      setConfirmReset(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Personalization & Localization"
        title="Preferences & Appearance"
        description="Configure theme, display density, date/number formatting, workspace landing defaults, and reminder delivery."
        testId="preferences-page-heading"
        actions={
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => setConfirmReset(true)}
            data-testid="preferences-reset-btn"
          >
            <RotateCcw className="size-3.5" />
            Reset Defaults
          </Button>
        }
      />

      {feedbackError ? <Alert variant="danger">{feedbackError}</Alert> : null}
      {feedbackSuccess ? <Alert variant="success">{feedbackSuccess}</Alert> : null}

      <form onSubmit={(e) => void handleSave(e)} className="max-w-4xl space-y-5">
        <FormSection
          title="Appearance & Accessibility"
          description="Theme and density settings apply immediately and synchronize across your account."
        >
          <FormField label="Color Theme">
            <RadioGroupField
              name="pref-theme"
              value={theme}
              onChange={(val) => {
                const next = val as ThemeMode;
                setTheme(next);
                setLocalTheme(next);
                setDirty(true);
              }}
              options={[
                { value: "light", label: "Light Theme" },
                { value: "dark", label: "Dark Theme" },
                { value: "system", label: "Match System" },
              ]}
            />
          </FormField>

          <FormField label="Display Density">
            <RadioGroupField
              name="pref-density"
              value={density}
              onChange={(val) => {
                const next = val as DensityMode;
                setDensity(next);
                setLocalDensity(next);
                setDirty(true);
              }}
              options={[
                { value: "comfortable", label: "Comfortable (Standard Padding)" },
                { value: "compact", label: "Compact (High-Density Tables)" },
              ]}
            />
          </FormField>

          <div className="grid gap-3 sm:grid-cols-2">
            <SwitchField
              checked={sidebarCollapsed}
              onChange={(val) => {
                setSidebarCollapsed(val);
                setLocalSidebarCollapsed(val);
                setDirty(true);
              }}
              label="Collapse Sidebar by Default"
              description="Start desktop navigation in compact icon rail mode."
            />
            <SwitchField
              checked={reducedMotion}
              onChange={(val) => {
                setReducedMotion(val);
                setDirty(true);
              }}
              label="Reduce Motion & Transitions"
              description="Minimize animations across menus, drawers, and loading indicators."
            />
          </div>
        </FormSection>

        <FormSection
          title="Regional & Number Formatting"
          description="Localization formatting used consistently across tables, dates, and charts."
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <FormField label="Timezone" htmlFor="pref-timezone">
              <SelectField
                id="pref-timezone"
                value={timezone}
                onChange={(e) => {
                  setTimezone(e.target.value);
                  setDirty(true);
                }}
                options={timezoneOptions.map((tz) => ({ value: tz, label: tz }))}
              />
            </FormField>

            <FormField label="Date Format" htmlFor="pref-date-format">
              <SelectField
                id="pref-date-format"
                value={dateFormat}
                onChange={(e) => {
                  setDateFormat(e.target.value as DateDisplayFormat);
                  setDirty(true);
                }}
                options={[
                  { value: "DD MMM YYYY", label: "DD MMM YYYY (27 Dec 2026)" },
                  { value: "YYYY-MM-DD", label: "YYYY-MM-DD (2026-12-27)" },
                  { value: "DD/MM/YYYY", label: "DD/MM/YYYY (27/12/2026)" },
                  { value: "MM/DD/YYYY", label: "MM/DD/YYYY (12/27/2026)" },
                ]}
              />
            </FormField>

            <FormField label="Time Format" htmlFor="pref-time-format">
              <SelectField
                id="pref-time-format"
                value={timeFormat}
                onChange={(e) => {
                  setTimeFormat(e.target.value as TimeDisplayFormat);
                  setDirty(true);
                }}
                options={[
                  { value: "24h", label: "24-hour (14:30)" },
                  { value: "12h", label: "12-hour (02:30 PM)" },
                ]}
              />
            </FormField>

            <FormField label="Number Formatting" htmlFor="pref-number-format">
              <SelectField
                id="pref-number-format"
                value={numberFormat}
                onChange={(e) => {
                  setNumberFormat(e.target.value as NumberDisplayFormat);
                  setDirty(true);
                }}
                options={[
                  { value: "en-IN", label: "Indian Grouping (1,23,456)" },
                  { value: "en-US", label: "International (123,456)" },
                ]}
              />
            </FormField>
          </div>
          <p className="text-[11px] text-[var(--plantivo-text-secondary)]">
            Workspace interface language is currently standardized on English (en). Multi-language
            translation packs are reserved for a later release.
          </p>
        </FormSection>

        <FormSection
          title="Workspace & View Defaults"
          description="Control default company/plant selection, landing screen, and default table size."
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <FormField label="Default Company" htmlFor="pref-company">
              <SelectField
                id="pref-company"
                value={defaultCompanyId}
                onChange={(e) => {
                  const nextComp = e.target.value;
                  setDefaultCompanyId(nextComp);
                  if (nextComp && nextComp !== activeCompanyId) {
                    setDefaultPlantId("");
                  }
                  setDirty(true);
                }}
                options={[
                  { value: "", label: "Prompt / Keep Active" },
                  ...authorizedCompanies.map((c) => ({
                    value: c.companyId,
                    label: `${c.displayName} (${c.companyCode})`,
                  })),
                ]}
              />
            </FormField>

            <FormField
              label="Default Plant"
              htmlFor="pref-plant"
              hint={
                !plantsMatchCompany
                  ? "Switch to the chosen company to pick one of its plants."
                  : undefined
              }
            >
              <SelectField
                id="pref-plant"
                disabled={!plantsMatchCompany || availablePlants.length === 0}
                value={plantsMatchCompany ? defaultPlantId : ""}
                onChange={(e) => {
                  setDefaultPlantId(e.target.value);
                  setDirty(true);
                }}
                options={[
                  { value: "", label: "No fixed plant default" },
                  ...availablePlants.map((p) => ({
                    value: p.plantId,
                    label: `${p.name} (${p.plantCode})`,
                  })),
                ]}
              />
            </FormField>

            <FormField label="Default Landing Screen" htmlFor="pref-landing">
              <SelectField
                id="pref-landing"
                value={defaultLandingPage}
                onChange={(e) => {
                  setDefaultLandingPage(e.target.value);
                  setDirty(true);
                }}
                options={[
                  { value: "/dashboard", label: "Dashboard" },
                  { value: "/workspace", label: "My Workspace" },
                  { value: "/workspace/modules", label: "Modules Launcher" },
                  { value: "/tasks", label: "My Tasks" },
                  { value: "/calendar", label: "Calendar" },
                  { value: "/favorites", label: "Favorites" },
                  { value: "/notifications", label: "Notifications" },
                ]}
              />
            </FormField>

            <FormField label="Default Task View" htmlFor="pref-task-view">
              <SelectField
                id="pref-task-view"
                value={defaultTaskView}
                onChange={(e) => {
                  setDefaultTaskView(e.target.value as TaskViewMode);
                  setDirty(true);
                }}
                options={[
                  { value: "list", label: "List Table" },
                  { value: "kanban", label: "Kanban Board" },
                  { value: "calendar", label: "Calendar View" },
                ]}
              />
            </FormField>

            <FormField label="Default Calendar View" htmlFor="pref-cal-view">
              <SelectField
                id="pref-cal-view"
                value={defaultCalendarView}
                onChange={(e) => {
                  setDefaultCalendarView(e.target.value as CalendarViewMode);
                  setDirty(true);
                }}
                options={[
                  { value: "month", label: "Month Grid" },
                  { value: "week", label: "Week View" },
                  { value: "day", label: "Day Timeline" },
                  { value: "agenda", label: "Agenda List" },
                ]}
              />
            </FormField>

            <FormField label="Default Table Page Size" htmlFor="pref-page-size">
              <SelectField
                id="pref-page-size"
                value={tablePageSize}
                onChange={(e) => {
                  setTablePageSize(e.target.value);
                  setDirty(true);
                }}
                options={[
                  { value: "10", label: "10 rows per page" },
                  { value: "25", label: "25 rows per page" },
                  { value: "50", label: "50 rows per page" },
                  { value: "100", label: "100 rows per page" },
                ]}
              />
            </FormField>
          </div>
        </FormSection>

        <FormSection
          title="Reminder & Notification Preferences"
          description="Control non-critical personal productivity alerts."
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <SwitchField
              checked={taskRemindersEnabled}
              onChange={(v) => {
                setTaskRemindersEnabled(v);
                setDirty(true);
              }}
              label="Task Due Reminders"
              description="Deliver notifications when scheduled task reminder times become due."
            />
            <SwitchField
              checked={calendarRemindersEnabled}
              onChange={(v) => {
                setCalendarRemindersEnabled(v);
                setDirty(true);
              }}
              label="Calendar Event Reminders"
              description="Notify ahead of scheduled meetings and deadlines."
            />
            <SwitchField
              checked={appNotificationsEnabled}
              onChange={(v) => {
                setAppNotificationsEnabled(v);
                setDirty(true);
              }}
              label="In-App Notification Centre Alerts"
              description="Show personal productivity notifications inside the topbar inbox."
            />
            <SwitchField
              checked={emailNotificationsEnabled}
              onChange={(v) => {
                setEmailNotificationsEnabled(v);
                setDirty(true);
              }}
              label="Digest Email Summaries"
              description="Allow queued background reminder summaries to local mail delivery."
            />
          </div>

          <Alert variant="info" className="flex items-start gap-2">
            <Shield className="mt-0.5 size-4 shrink-0" />
            <span>
              Critical account security alerts (passphrase changes, MFA changes, session
              revocations, and membership updates) are mandatory and cannot be disabled.
            </span>
          </Alert>
        </FormSection>

        <div className="flex justify-end gap-2">
          <SubmitButton
            isPending={updatePreferences.isPending}
            pendingLabel="Saving Preferences..."
            disabled={!dirty}
            data-testid="preferences-save-btn"
          >
            Save Preferences
          </SubmitButton>
        </div>
      </form>

      <ConfirmDialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title="Reset Preferences to Defaults"
        description="Restore appearance, density, regional formats, default views, and reminder switches back to Plantivo workspace defaults?"
        confirmLabel="Reset Preferences"
        isPending={resetPreferences.isPending}
        onConfirm={() => void handleConfirmReset()}
      />
    </div>
  );
}
