"use client";

import * as React from "react";

import { ConsoleShell } from "../layout/console-shell";

export function ConsoleProtectedShell({ children }: { children: React.ReactNode }) {
  return <ConsoleShell>{children}</ConsoleShell>;
}
