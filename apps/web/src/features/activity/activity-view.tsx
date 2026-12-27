"use client";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DateInput,
  EmptyState,
  ErrorState,
  FilterBar,
  LoadingSkeleton,
  PageHeader,
  Pagination,
  SelectField,
  Timeline,
  mapSafeAuthErrorMessage,
} from "@plantivo/ui";
import * as React from "react";

import { useWorkspaceActivity } from "../../hooks/use-workspace";

type ActivityTypeFilter = "ALL" | "AUTH" | "TASK" | "CALENDAR" | "NOTES" | "PROFILE" | "CONTEXT";

export function ActivityView() {
  const [type, setType] = React.useState<ActivityTypeFilter>("ALL");
  const [fromDate, setFromDate] = React.useState("");
  const [toDate, setToDate] = React.useState("");
  const [page, setPage] = React.useState(1);

  const activityQuery = useWorkspaceActivity({
    type,
    ...(fromDate ? { from: `${fromDate}T00:00:00.000Z` } : {}),
    ...(toDate ? { to: `${toDate}T23:59:59.999Z` } : {}),
    page,
    pageSize: 20,
  });

  const items = activityQuery.data?.items ?? [];
  const pagedData = activityQuery.data;

  const timelineItems = items.map((item) => ({
    id: item.id,
    title: item.title,
    status: item.outcome,
    subtitle: `${item.source} • ${item.entityType} (${item.eventType})`,
    timestamp: item.createdAt,
  }));

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Workspace Timeline"
        title="Recent Activity"
        description="Chronological timeline of your workspace actions, task changes, company/plant switches, and security events."
        testId="activity-page-heading"
      />

      <FilterBar
        hasActiveFilters={type !== "ALL" || Boolean(fromDate) || Boolean(toDate)}
        onReset={() => {
          setType("ALL");
          setFromDate("");
          setToDate("");
          setPage(1);
        }}
        onRefresh={() => void activityQuery.refetch()}
        isRefreshing={activityQuery.isFetching}
      >
        <div className="w-44">
          <SelectField
            aria-label="Filter activity category"
            value={type}
            onChange={(e) => {
              setType(e.target.value as ActivityTypeFilter);
              setPage(1);
            }}
            options={[
              { value: "ALL", label: "All Categories" },
              { value: "TASK", label: "Personal Tasks" },
              { value: "CALENDAR", label: "Calendar Events" },
              { value: "NOTES", label: "Personal Notes" },
              { value: "CONTEXT", label: "Context Switches" },
              { value: "PROFILE", label: "Profile & Preferences" },
              { value: "AUTH", label: "Authentication Events" },
            ]}
          />
        </div>
        <div className="flex items-center gap-2">
          <DateInput
            aria-label="Activity start date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            className="w-36"
          />
          <span className="text-xs text-[var(--plantivo-text-secondary)]">to</span>
          <DateInput
            aria-label="Activity end date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
            className="w-36"
          />
        </div>
      </FilterBar>

      {activityQuery.isLoading ? <LoadingSkeleton rows={6} variant="table" /> : null}

      {activityQuery.isError ? (
        <ErrorState
          title="Unable to load activity history"
          message={mapSafeAuthErrorMessage(activityQuery.error)}
          onRetry={() => void activityQuery.refetch()}
        />
      ) : null}

      {!activityQuery.isLoading && !activityQuery.isError && items.length === 0 ? (
        <EmptyState
          title="No matching workspace activity"
          description="Actions taken across tasks, calendar, profile, and company context will be logged here."
        />
      ) : null}

      {items.length > 0 ? (
        <Card data-testid="activity-timeline-card">
          <CardHeader>
            <CardTitle className="text-sm">Personal Audit & Activity Stream</CardTitle>
            <CardDescription>
              Filtered strictly to your own actions within the current organization.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Timeline items={timelineItems} />
          </CardContent>
        </Card>
      ) : null}

      {pagedData && pagedData.total > 0 ? (
        <Pagination
          page={pagedData.page}
          totalPages={pagedData.totalPages}
          total={pagedData.total}
          pageSize={pagedData.pageSize}
          onPageChange={setPage}
        />
      ) : null}
    </div>
  );
}
