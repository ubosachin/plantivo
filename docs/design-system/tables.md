# Shared Enterprise Data Table (`@plantivo/ui/DataTable`)

Implementation: [data-table.tsx](../../packages/ui/src/components/data-table.tsx) powered by `@tanstack/react-table` v8.

## Supported Features

- **Server-First Pagination & Sorting:** `manualSorting` delegates ordering directly to backend SQL queries (`page`, `pageSize`, `sortBy`, `sortOrder`) paired with `<Pagination />`.
- **Column Controls:** Column visibility toggles dropdown (`enableColumnVisibilityToggle`), keyboard-friendly left/right column reordering (`enableColumnReordering`), interactive column resizing (`enableColumnResizing`), sticky table header (`stickyHeader`), and optional column pinning (`columnPinning`).
- **Density & States:** Supports `compact` prop matching `[data-density="compact"]`, loading skeleton rows, empty state fallback, and error state with retry callback.
- **Row Selection & Safe CSV Export:** Optional row selection state with bulk actions slot plus formula-injection-sanitized CSV export hook (`onExportCsv`) honoring only backend-authorized fields.
- **React Compiler Safe:** Annotated with `"use no memo";` inside `DataTable` so `useReactTable` compiles cleanly under strict React 19 ESLint rules across both `apps/web` and `apps/admin`.
