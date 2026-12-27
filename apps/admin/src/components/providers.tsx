"use client";

import { TooltipProvider } from "@plantivo/ui";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as React from "react";

export function AdminProviders({ children }: { children: React.ReactNode }) {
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
      <TooltipProvider>{children}</TooltipProvider>
    </QueryClientProvider>
  );
}
