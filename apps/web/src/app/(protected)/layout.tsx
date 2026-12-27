import * as React from "react";

import { CustomerProtectedShell } from "../../components/auth/customer-protected-shell";

export default function ProtectedWebLayout({ children }: { children: React.ReactNode }) {
  return <CustomerProtectedShell>{children}</CustomerProtectedShell>;
}
