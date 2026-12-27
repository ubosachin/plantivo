"use client";

import { TooltipProvider } from "@plantivo/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as React from "react";

import { WorkspaceUiProvider } from "../providers/workspace-context";

export function WebProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = React.useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <WorkspaceUiProvider>
        <TooltipProvider>{children}</TooltipProvider>
      </WorkspaceUiProvider>
    </QueryClientProvider>
  );
}
