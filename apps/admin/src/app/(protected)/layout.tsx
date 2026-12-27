import * as React from "react";

import { ConsoleProtectedShell } from "../../components/auth/console-protected-shell";

export default function ConsoleProtectedLayout({ children }: { children: React.ReactNode }) {
  return <ConsoleProtectedShell>{children}</ConsoleProtectedShell>;
}
