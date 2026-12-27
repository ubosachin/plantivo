"use client";

import type { PlatformRole, PlatformTeamMemberItem } from "@plantivo/contracts";
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  DataTable,
  DetailPanel,
  EmptyState,
  ErrorState,
  FormDrawer,
  Input,
  Label,
  LoadingSkeleton,
  PageHeader,
  StatusBadge,
  formatDisplayDate,
  formatDisplayDateTime,
} from "@plantivo/ui";
import type { ColumnDef } from "@tanstack/react-table";
import { KeyRound, Mail, Plus, Shield } from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { usePlatformAuth } from "../../hooks/use-platform-auth";
import {
  formatApiErrorMessage,
  hasPermission,
  usePlatformRoleMatrix,
  usePlatformTeam,
  usePlatformTeamMember,
  usePlatformTeamMutations,
} from "../../hooks/use-platform-console";
import { PermissionGuard } from "../layout/permission-guard";
import { useReauthDialog } from "../layout/reauth-context";

const ALL_ROLES: PlatformRole[] = [
  "PLATFORM_OWNER",
  "PLATFORM_ADMIN",
  "PLATFORM_SUPPORT",
  "PLATFORM_BILLING",
  "PLATFORM_AUDITOR",
];

export function TeamDirectoryView() {
  const reauth = useReauthDialog();
  const { data: me } = usePlatformAuth();
  const canManage = hasPermission(me, "platform.team.manage");

  const teamQuery = usePlatformTeam();
  const matrixQuery = usePlatformRoleMatrix();
  const { inviteMutation } = usePlatformTeamMutations();

  const [inviteOpen, setInviteOpen] = React.useState(false);
  const [matrixOpen, setMatrixOpen] = React.useState(false);
  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [role, setRole] = React.useState<PlatformRole>("PLATFORM_SUPPORT");
  const [drawerErr, setDrawerErr] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  async function submitInvite() {
    setDrawerErr(null);
    try {
      await inviteMutation.mutateAsync({ fullName, email, platformRole: role });
      setInviteOpen(false);
      setNotice(`Platform Console invitation sent to ${email} (${role}).`);
    } catch (err) {
      setDrawerErr(reauth.handleMutationError(err, () => void submitInvite()));
    }
  }

  const columns = React.useMemo<ColumnDef<PlatformTeamMemberItem>[]>(
    () => [
      {
        accessorKey: "displayName",
        header: "Team Member",
        cell: ({ row }) => (
          <div>
            <Link
              href={`/team/${row.original.membershipId}`}
              className="font-semibold hover:text-[var(--plantivo-accent)] hover:underline"
            >
              {row.original.displayName}
            </Link>
            <p className="text-xs text-[var(--plantivo-text-secondary)]">
              {row.original.normalizedEmail}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "platformRole",
        header: "Role",
        cell: ({ row }) => <StatusBadge status={row.original.platformRole} />,
      },
      {
        accessorKey: "membershipStatus",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.membershipStatus} />,
      },
      {
        accessorKey: "mfaEnabled",
        header: "Mandatory MFA",
        cell: ({ row }) => (
          <StatusBadge
            status={row.original.mfaEnabled ? "VERIFIED" : "PENDING"}
            label={row.original.mfaEnabled ? "Enrolled" : "Pending"}
          />
        ),
      },
      {
        accessorKey: "invitationStatus",
        header: "Invite",
        cell: ({ row }) => <StatusBadge status={row.original.invitationStatus} />,
      },
      {
        accessorKey: "lastLoginAt",
        header: "Last Sign-In",
        cell: ({ row }) => formatDisplayDateTime(row.original.lastLoginAt),
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) => (
          <Link
            href={`/team/${row.original.membershipId}`}
            className="text-xs font-medium text-[var(--plantivo-accent)] hover:underline"
          >
            Manage
          </Link>
        ),
      },
    ],
    [],
  );

  return (
    <PermissionGuard permission="platform.team.read">
      <div className="space-y-5">
        <PageHeader
          eyebrow="Platform Operations · Staff Access"
          title="Platform Team"
          description="Internal Plantivo Console team members, role assignments, and mandatory platform MFA enforcement."
          testId="team-heading"
          actions={
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setMatrixOpen(true)}
              >
                <Shield className="size-3.5" />
                Role Permissions Matrix
              </Button>
              <Link href="/team/invitations">
                <Button type="button" variant="secondary" size="sm">
                  <Mail className="size-3.5" />
                  Invitations
                </Button>
              </Link>
              {canManage ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setFullName("");
                    setEmail("");
                    setRole("PLATFORM_SUPPORT");
                    setDrawerErr(null);
                    setInviteOpen(true);
                  }}
                  data-testid="invite-platform-staff-btn"
                >
                  <Plus className="size-3.5" />
                  Invite Staff Member
                </Button>
              ) : null}
            </>
          }
        />

        {notice ? <Alert variant="success">{notice}</Alert> : null}

        {teamQuery.error ? (
          <ErrorState
            title="Unable to Load Platform Team"
            message={formatApiErrorMessage(teamQuery.error, "Team query failed.")}
          />
        ) : teamQuery.isLoading ? (
          <LoadingSkeleton rows={5} />
        ) : (
          <Card>
            <CardContent className="p-0">
              <DataTable data={teamQuery.data ?? []} columns={columns} stickyHeader />
            </CardContent>
          </Card>
        )}

        <FormDrawer
          open={inviteOpen}
          onOpenChange={setInviteOpen}
          title="Invite Platform Console Staff Member"
          description="Issues a PLATFORM realm invitation. Only Platform Owners may invite or grant platform roles."
          footer={
            <>
              <Button type="button" variant="secondary" onClick={() => setInviteOpen(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={inviteMutation.isPending || !fullName || !email}
                onClick={() => void submitInvite()}
                data-testid="team-invite-submit-btn"
              >
                {inviteMutation.isPending ? "Inviting..." : "Send Staff Invitation"}
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            {drawerErr ? <Alert variant="danger">{drawerErr}</Alert> : null}
            <div className="space-y-1.5">
              <Label htmlFor="pt-name">Full Name</Label>
              <Input id="pt-name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pt-email">Official Email</Label>
              <Input
                id="pt-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pt-role">Platform Role</Label>
              <select
                id="pt-role"
                value={role}
                onChange={(e) => setRole(e.target.value as PlatformRole)}
                className="flex h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-sm"
              >
                {ALL_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </FormDrawer>

        <DetailPanel
          open={matrixOpen}
          onOpenChange={setMatrixOpen}
          title="Fixed Phase 3 Platform Role Permission Matrix"
          description="Enforced centrally at API middleware using deny-by-default evaluation."
          size="lg"
        >
          <div className="space-y-4">
            {ALL_ROLES.map((r) => {
              const perms = matrixQuery.data?.[r] ?? [];
              return (
                <div
                  key={r}
                  className="space-y-2 rounded-md border border-[var(--plantivo-border)] p-3"
                >
                  <div className="flex items-center justify-between">
                    <StatusBadge status={r} />
                    <span className="text-xs text-[var(--plantivo-text-secondary)]">
                      {perms.length} permissions
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {perms.map((p) => (
                      <code
                        key={p}
                        className="rounded bg-[var(--plantivo-surface-elevated)] px-1.5 py-0.5 text-[11px]"
                      >
                        {p}
                      </code>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </DetailPanel>
      </div>
    </PermissionGuard>
  );
}

export function TeamInvitationsView() {
  const reauth = useReauthDialog();
  const { data: me } = usePlatformAuth();
  const canManage = hasPermission(me, "platform.team.manage");
  const teamQuery = usePlatformTeam();
  const { resendInvitationMutation, revokeInvitationMutation } = usePlatformTeamMutations();
  const [notice, setNotice] = React.useState<string | null>(null);

  const pendingOrRecent = React.useMemo(
    () =>
      (teamQuery.data ?? []).filter(
        (m) => m.invitationId !== null || m.invitationStatus !== "none",
      ),
    [teamQuery.data],
  );

  const columns = React.useMemo<ColumnDef<PlatformTeamMemberItem>[]>(
    () => [
      { accessorKey: "displayName", header: "Staff Member" },
      { accessorKey: "normalizedEmail", header: "Email" },
      {
        accessorKey: "platformRole",
        header: "Role",
        cell: ({ row }) => <StatusBadge status={row.original.platformRole} />,
      },
      {
        accessorKey: "invitationStatus",
        header: "Status",
        cell: ({ row }) => <StatusBadge status={row.original.invitationStatus} />,
      },
      {
        accessorKey: "invitationExpiresAt",
        header: "Expires",
        cell: ({ row }) => formatDisplayDate(row.original.invitationExpiresAt),
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) => {
          const item = row.original;
          if (!canManage || !item.invitationId || item.invitationStatus !== "pending") return "—";
          return (
            <div className="flex gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={async () => {
                  try {
                    await resendInvitationMutation.mutateAsync(item.membershipId);
                    setNotice(`Resent console invitation to ${item.normalizedEmail}.`);
                  } catch (err) {
                    setNotice(reauth.handleMutationError(err));
                  }
                }}
              >
                Resend
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={async () => {
                  try {
                    await revokeInvitationMutation.mutateAsync(item.membershipId);
                    setNotice(`Revoked pending invitation for ${item.normalizedEmail}.`);
                  } catch (err) {
                    setNotice(reauth.handleMutationError(err));
                  }
                }}
              >
                Revoke
              </Button>
            </div>
          );
        },
      },
    ],
    [canManage, reauth, resendInvitationMutation, revokeInvitationMutation],
  );

  return (
    <PermissionGuard permission="platform.team.read">
      <div className="space-y-5">
        <PageHeader
          eyebrow="Platform Operations · Invitations"
          title="Platform Staff Invitations"
          description="Monitor, resend, and revoke Plantivo Console staff activation invitations."
        />
        {notice ? <Alert variant="info">{notice}</Alert> : null}
        <Card>
          <CardContent className="p-0">
            <DataTable
              data={pendingOrRecent}
              columns={columns}
              emptyContent={
                <div className="p-6">
                  <EmptyState
                    title="No platform invitations"
                    description="No console invitations recorded yet."
                  />
                </div>
              }
            />
          </CardContent>
        </Card>
      </div>
    </PermissionGuard>
  );
}

export function TeamMemberDetailView({ membershipId }: { membershipId: string }) {
  const reauth = useReauthDialog();
  const { data: me } = usePlatformAuth();
  const memberQuery = usePlatformTeamMember(membershipId);
  const { updateRoleMutation, setStatusMutation, revokeSessionsMutation } =
    usePlatformTeamMutations();

  const [roleOverride, setRoleOverride] = React.useState<PlatformRole | null>(null);
  const [roleReason, setRoleReason] = React.useState("");
  const [statusDialog, setStatusDialog] = React.useState<"suspend" | "reactivate" | null>(null);
  const [statusError, setStatusError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  if (memberQuery.isLoading) return <LoadingSkeleton rows={4} />;
  if (memberQuery.error || !memberQuery.data) {
    return (
      <ErrorState
        title="Unable to Load Team Member"
        message={formatApiErrorMessage(memberQuery.error, "Team member detail unavailable.")}
      />
    );
  }

  const member = memberQuery.data;
  const selectedRole = roleOverride ?? member.platformRole;
  const canManage = hasPermission(me, "platform.team.manage");
  const canRevoke = hasPermission(me, "platform.sessions.revoke");
  const isSelf = me?.userId === member.userId;

  async function saveRole() {
    setNotice(null);
    try {
      await updateRoleMutation.mutateAsync({
        membershipId,
        body: { platformRole: selectedRole, reason: roleReason },
      });
      setRoleReason("");
      setNotice(`Role updated cleanly to ${selectedRole}.`);
    } catch (err) {
      setNotice(reauth.handleMutationError(err, () => void saveRole()));
    }
  }

  async function handleStatusConfirm(payload: { reason: string }) {
    setStatusError(null);
    try {
      await setStatusMutation.mutateAsync({
        membershipId,
        body: {
          status: statusDialog === "suspend" ? "suspended" : "active",
          reason: payload.reason,
        },
      });
      setStatusDialog(null);
      setNotice(`Membership status updated.`);
    } catch (err) {
      setStatusError(reauth.handleMutationError(err, () => void handleStatusConfirm(payload)));
    }
  }

  return (
    <PermissionGuard permission="platform.team.read">
      <div className="space-y-6">
        <PageHeader
          eyebrow="Platform Team · Member Detail"
          title={member.displayName}
          description={`${member.normalizedEmail} · Created ${formatDisplayDate(member.createdAt)}`}
          badge={
            <div className="flex items-center gap-2">
              <StatusBadge status={member.platformRole} />
              <StatusBadge status={member.membershipStatus} />
            </div>
          }
          actions={
            <>
              {canRevoke ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={async () => {
                    try {
                      const res = await revokeSessionsMutation.mutateAsync(membershipId);
                      setNotice(`Revoked ${res.revokedCount} active Console session(s).`);
                    } catch (err) {
                      setNotice(reauth.handleMutationError(err));
                    }
                  }}
                >
                  <KeyRound className="size-3.5" />
                  Force Revoke Sessions
                </Button>
              ) : null}
              {canManage && !isSelf ? (
                <Button
                  type="button"
                  variant={member.membershipStatus === "suspended" ? "primary" : "danger"}
                  size="sm"
                  onClick={() => {
                    setStatusError(null);
                    setStatusDialog(
                      member.membershipStatus === "suspended" ? "reactivate" : "suspend",
                    );
                  }}
                >
                  {member.membershipStatus === "suspended" ? "Reactivate Access" : "Suspend Access"}
                </Button>
              ) : null}
            </>
          }
        />

        {notice ? <Alert variant="info">{notice}</Alert> : null}

        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Role Assignment</CardTitle>
              <CardDescription>
                Self-modification and demoting or suspending the last Platform Owner are prevented
                at database level.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="tm-role-sel">Platform Role</Label>
                <select
                  id="tm-role-sel"
                  value={selectedRole}
                  disabled={!canManage || isSelf}
                  onChange={(e) => setRoleOverride(e.target.value as PlatformRole)}
                  className="flex h-9 w-full rounded-md border border-[var(--plantivo-border)] bg-[var(--plantivo-surface)] px-3 text-sm"
                >
                  {ALL_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              {canManage && !isSelf ? (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="tm-role-reason">Reason for Change</Label>
                    <Input
                      id="tm-role-reason"
                      value={roleReason}
                      onChange={(e) => setRoleReason(e.target.value)}
                      placeholder="Document governance justification"
                    />
                  </div>
                  <Button
                    type="button"
                    disabled={updateRoleMutation.isPending || roleReason.trim().length < 5}
                    onClick={() => void saveRole()}
                  >
                    Update Role
                  </Button>
                </>
              ) : (
                <p className="text-xs text-[var(--plantivo-text-secondary)]">
                  {isSelf
                    ? "You cannot elevate or modify your own platform role."
                    : "Only Platform Owners may assign or modify platform roles."}
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Effective Granted Permissions ({member.permissions.length})</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-1.5">
              {member.permissions.map((perm) => (
                <code
                  key={perm}
                  className="rounded bg-[var(--plantivo-surface-elevated)] px-2 py-1 text-[11px]"
                >
                  {perm}
                </code>
              ))}
            </CardContent>
          </Card>
        </div>

        <ConfirmDialog
          open={statusDialog !== null}
          onOpenChange={(o) => !o && setStatusDialog(null)}
          title={
            statusDialog === "suspend"
              ? `Suspend ${member.displayName}?`
              : `Reactivate ${member.displayName}?`
          }
          description="Suspending revokes active Platform Console sessions while preserving unrelated tenant memberships."
          confirmVariant={statusDialog === "suspend" ? "danger" : "primary"}
          requireReason
          reasonMinLength={5}
          isPending={setStatusMutation.isPending}
          errorMessage={statusError}
          onConfirm={(p) => void handleStatusConfirm(p)}
        />
      </div>
    </PermissionGuard>
  );
}
