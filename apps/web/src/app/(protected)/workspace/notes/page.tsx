import { LoadingSkeleton } from "@plantivo/ui";
import * as React from "react";

import { PersonalNotesView } from "../../../../features/notes/personal-notes-view";

export default function PersonalNotesPage() {
  return (
    <React.Suspense fallback={<LoadingSkeleton rows={4} variant="cards" />}>
      <PersonalNotesView />
    </React.Suspense>
  );
}
