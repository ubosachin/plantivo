import { LoadingSkeleton } from "@plantivo/ui";
import * as React from "react";

import { ClientAdministratorsView } from "../../../components/console/client-administrators-view";

export default function ClientAdministratorsPage() {
  return (
    <React.Suspense fallback={<LoadingSkeleton rows={6} />}>
      <ClientAdministratorsView />
    </React.Suspense>
  );
}
