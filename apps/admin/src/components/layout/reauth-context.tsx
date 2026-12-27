"use client";

import { ApiClientError } from "@plantivo/api-client";
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Input,
  Label,
} from "@plantivo/ui";
import { useQueryClient } from "@tanstack/react-query";
import { ShieldAlert } from "lucide-react";
import * as React from "react";

import { getPlatformApiClient } from "../../hooks/use-platform-auth";

interface ReauthContextValue {
  openReauthModal: (options?: { reason?: string; onCompleted?: () => void }) => void;
  handleMutationError: (error: unknown, retryCallback?: () => void) => string;
}

const ReauthContext = React.createContext<ReauthContextValue | null>(null);

export function ReauthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [reason, setReason] = React.useState<string | null>(null);
  const [password, setPassword] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const onCompletedRef = React.useRef<(() => void) | null>(null);

  const openReauthModal = React.useCallback(
    (options?: { reason?: string; onCompleted?: () => void }) => {
      setReason(
        options?.reason ??
          "Verify your current Plantivo Console password before executing this administrative operation.",
      );
      onCompletedRef.current = options?.onCompleted ?? null;
      setPassword("");
      setErrorMsg(null);
      setOpen(true);
    },
    [],
  );

  const handleMutationError = React.useCallback(
    (error: unknown, retryCallback?: () => void): string => {
      if (error instanceof ApiClientError && error.code === "REAUTHENTICATION_REQUIRED") {
        openReauthModal({
          reason: error.message,
          ...(retryCallback ? { onCompleted: retryCallback } : {}),
        });
        return error.message;
      }
      if (error instanceof ApiClientError) return error.message;
      if (error instanceof Error) return error.message;
      return "Unexpected administrative action error.";
    },
    [openReauthModal],
  );

  async function submitReauth(e: React.FormEvent) {
    e.preventDefault();
    if (!password) return;
    setPending(true);
    setErrorMsg(null);
    try {
      const api = getPlatformApiClient();
      await api.platformAuth.reauthenticate({ password });
      await queryClient.invalidateQueries({ queryKey: ["platform-auth", "me"] });
      setOpen(false);
      setPassword("");
      const cb = onCompletedRef.current;
      onCompletedRef.current = null;
      if (cb) cb();
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : "Reauthentication failed. Verify your password.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <ReauthContext.Provider value={{ openReauthModal, handleMutationError }}>
      {children}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md space-y-4">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md bg-[var(--plantivo-warning)]/15 text-[var(--plantivo-warning)]">
              <ShieldAlert className="size-5" />
            </span>
            <div>
              <DialogTitle>Confirm Recent Authentication</DialogTitle>
              <DialogDescription>
                {reason ??
                  "Enter your Plantivo Console password to elevate your session for this sensitive operation."}
              </DialogDescription>
            </div>
          </div>

          {errorMsg ? <Alert variant="danger">{errorMsg}</Alert> : null}

          <form onSubmit={(e) => void submitReauth(e)} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="console-reauth-password">Console Password</Label>
              <Input
                id="console-reauth-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                data-testid="reauth-password-input"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={pending || password.length === 0}
                data-testid="reauth-submit-btn"
              >
                {pending ? "Verifying..." : "Verify & Continue"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </ReauthContext.Provider>
  );
}

export function useReauthDialog() {
  const ctx = React.useContext(ReauthContext);
  if (!ctx) {
    throw new Error("useReauthDialog must be used within ReauthProvider.");
  }
  return ctx;
}
