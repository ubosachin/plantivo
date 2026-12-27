import { LoadingSkeleton } from "@plantivo/ui";
import * as React from "react";

import { TasksListView } from "../../../features/tasks/tasks-list-view";

export default function TasksPage() {
  return (
    <React.Suspense fallback={<LoadingSkeleton rows={6} variant="table" />}>
      <TasksListView />
    </React.Suspense>
  );
}
