import { LoadingSkeleton } from "@plantivo/ui";
import * as React from "react";

import { OrganizationsDirectoryView } from "../../../components/console/organizations-directory-view";

export default function OrganizationsPage() {
  return (
    <React.Suspense fallback={<LoadingSkeleton rows={6} />}>
      <OrganizationsDirectoryView />
    </React.Suspense>
  );
}
