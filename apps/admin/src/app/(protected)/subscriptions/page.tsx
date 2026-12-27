import { LoadingSkeleton } from "@plantivo/ui";
import * as React from "react";

import { SubscriptionsView } from "../../../components/console/subscriptions-view";

export default function SubscriptionsPage() {
  return (
    <React.Suspense fallback={<LoadingSkeleton rows={6} />}>
      <SubscriptionsView />
    </React.Suspense>
  );
}
