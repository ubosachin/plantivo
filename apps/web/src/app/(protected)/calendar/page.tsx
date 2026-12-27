import { LoadingSkeleton } from "@plantivo/ui";
import * as React from "react";

import { CalendarView } from "../../../features/calendar/calendar-view";

export default function CalendarPage() {
  return (
    <React.Suspense fallback={<LoadingSkeleton rows={6} variant="table" />}>
      <CalendarView />
    </React.Suspense>
  );
}
