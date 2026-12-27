import { LoadingSkeleton } from "@plantivo/ui";
import * as React from "react";

import { UsageLimitsView } from "../../../components/console/usage-limits-view";

export default function UsagePage() {
  return (
    <React.Suspense fallback={<LoadingSkeleton rows={6} />}>
      <UsageLimitsView />
    </React.Suspense>
  );
}
