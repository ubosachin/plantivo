"use client";

import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ErrorState,
  FormField,
  FormSection,
  ImageUploadField,
  Input,
  LoadingSkeleton,
  PageHeader,
  StatusBadge,
  SubmitButton,
  mapSafeAuthErrorMessage,
} from "@plantivo/ui";
import { updateProfileSchema } from "@plantivo/validation";
import {
  Building2,
  Factory,
  KeyRound,
  MonitorSmartphone,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { useProfileMutations, useWorkspaceProfile } from "../../hooks/use-workspace";
import { formatWorkspaceDateTime } from "../../lib/workspace-theme";
import { useWorkspaceUi } from "../../providers/workspace-context";

export function ProfileView() {
  const profileQuery = useWorkspaceProfile();
  const { updateProfile, uploadPhoto, deletePhoto } = useProfileMutations();
  const { timezone, dateFormat, timeFormat, setHasUnsavedChanges } = useWorkspaceUi();

  const profile = profileQuery.data;
  const [preferredDisplayName, setPreferredDisplayName] = React.useState("");
  const [dirty, setDirty] = React.useState(false);
  const [feedbackError, setFeedbackError] = React.useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = React.useState<string | null>(null);
  const [photoError, setPhotoError] = React.useState<string | null>(null);

  const hydratedRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!profile) return;
    const key = `${profile.userId}:${profile.preferredDisplayName ?? ""}`;
    if (hydratedRef.current !== key && !dirty) {
      hydratedRef.current = key;
      setPreferredDisplayName(profile.preferredDisplayName ?? "");
    }
  }, [dirty, profile]);

  React.useEffect(() => {
    setHasUnsavedChanges(dirty);
    return () => setHasUnsavedChanges(false);
  }, [dirty, setHasUnsavedChanges]);

  if (profileQuery.isLoading) {
    return <LoadingSkeleton rows={5} variant="cards" />;
  }

  if (profileQuery.isError || !profile) {
    return (
      <ErrorState
        title="Unable to load employee profile"
        message={mapSafeAuthErrorMessage(profileQuery.error)}
        onRetry={() => void profileQuery.refetch()}
      />
    );
  }

  async function handleSaveDisplayName(e: React.FormEvent) {
    e.preventDefault();
    setFeedbackError(null);
    setFeedbackSuccess(null);

    const candidate = {
      preferredDisplayName: preferredDisplayName.trim() ? preferredDisplayName.trim() : null,
    };
    const parsed = updateProfileSchema.safeParse(candidate);
    if (!parsed.success) {
      setFeedbackError(parsed.error.issues[0]?.message ?? "Invalid preferred display name.");
      return;
    }

    try {
      const updated = await updateProfile.mutateAsync(parsed.data);
      setPreferredDisplayName(updated.preferredDisplayName ?? "");
      setDirty(false);
      hydratedRef.current = `${updated.userId}:${updated.preferredDisplayName ?? ""}`;
      setFeedbackSuccess("Preferred workspace display name updated.");
    } catch (err) {
      setFeedbackError(mapSafeAuthErrorMessage(err));
    }
  }

  async function handleUploadPhoto(payload: {
    fileName: string;
    contentType: "image/png" | "image/jpeg" | "image/webp";
    base64Data: string;
  }) {
    setPhotoError(null);
    setFeedbackSuccess(null);
    try {
      await uploadPhoto.mutateAsync(payload);
      setFeedbackSuccess("Profile photograph updated.");
    } catch (err) {
      setPhotoError(mapSafeAuthErrorMessage(err));
    }
  }

  async function handleRemovePhoto() {
    setPhotoError(null);
    setFeedbackSuccess(null);
    try {
      await deletePhoto.mutateAsync();
      setFeedbackSuccess("Profile photograph removed.");
    } catch (err) {
      setPhotoError(mapSafeAuthErrorMessage(err));
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Identity & Workspace Profile"
        title="My Profile"
        description="Manage your workspace display preferences and inspect read-only organization, company, plant, and role assignments."
        testId="profile-page-heading"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/settings/preferences" prefetch={false}>
              <Button type="button" size="sm" variant="secondary">
                <SlidersHorizontal className="size-3.5" />
                Preferences
              </Button>
            </Link>
            <Link href="/settings/security" prefetch={false}>
              <Button type="button" size="sm" variant="secondary">
                <KeyRound className="size-3.5" />
                Account Security
              </Button>
            </Link>
            <Link href="/settings/sessions" prefetch={false}>
              <Button type="button" size="sm" variant="secondary">
                <MonitorSmartphone className="size-3.5" />
                Active Sessions
              </Button>
            </Link>
          </div>
        }
      />

      {feedbackError ? <Alert variant="danger">{feedbackError}</Alert> : null}
      {feedbackSuccess ? <Alert variant="success">{feedbackSuccess}</Alert> : null}

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-6">
          <FormSection
            title="Profile Photograph"
            description="Stored privately under your user identity and organization. PNG, JPEG, or WebP up to 2 MB."
          >
            <ImageUploadField
              currentImageUrl={profile.avatarUrl}
              displayName={profile.effectiveDisplayName}
              onImageSelected={(payload) => void handleUploadPhoto(payload)}
              onRemove={() => void handleRemovePhoto()}
              isPending={uploadPhoto.isPending || deletePhoto.isPending}
              error={photoError}
              testId="profile-photo-upload"
            />
          </FormSection>

          <form onSubmit={(e) => void handleSaveDisplayName(e)}>
            <FormSection
              title="Editable Workspace Identity"
              description="Identity email, employee code, and assigned roles are strictly managed by organization administrators."
            >
              <FormField label="Official Directory Name" htmlFor="official-name">
                <Input id="official-name" value={profile.displayName} disabled readOnly />
              </FormField>

              <FormField
                label="Preferred Workspace Display Name"
                htmlFor="preferred-display-name"
                hint="Shown in workspace greetings, topbar profile menu, and personal timelines."
              >
                <Input
                  id="preferred-display-name"
                  value={preferredDisplayName}
                  onChange={(e) => {
                    setPreferredDisplayName(e.target.value);
                    setDirty(true);
                  }}
                  placeholder={profile.displayName}
                  data-testid="preferred-display-name-input"
                />
              </FormField>

              <div className="flex justify-end">
                <SubmitButton
                  isPending={updateProfile.isPending}
                  pendingLabel="Saving..."
                  disabled={!dirty}
                  data-testid="profile-save-btn"
                >
                  Save Profile Name
                </SubmitButton>
              </div>
            </FormSection>
          </form>
        </div>

        <div className="space-y-5 lg:col-span-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Employment & Organization Scope (Read-Only)</CardTitle>
              <CardDescription>Verified directory and multi-tenant context</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-[var(--plantivo-text-secondary)]">Work Email</span>
                <span className="font-medium text-[var(--plantivo-text-primary)]">
                  {profile.normalizedEmail}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--plantivo-text-secondary)]">Employee ID</span>
                <span className="font-mono font-medium text-[var(--plantivo-text-primary)]">
                  {profile.employeeCode ?? "Not assigned"}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--plantivo-text-secondary)]">Organization</span>
                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--plantivo-text-primary)]">
                  <Building2 className="size-3.5 text-[var(--plantivo-accent)]" />
                  {profile.organization.displayName} ({profile.organization.tenantCode})
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--plantivo-text-secondary)]">Active Legal Company</span>
                <span className="font-medium text-[var(--plantivo-text-primary)]">
                  {profile.activeCompany
                    ? `${profile.activeCompany.displayName} (${profile.activeCompany.companyCode})`
                    : "None"}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--plantivo-text-secondary)]">Authorized Companies</span>
                <span className="tabular-nums font-medium text-[var(--plantivo-text-primary)]">
                  {profile.authorizedCompaniesCount}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--plantivo-text-secondary)]">Active Plant Scope</span>
                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--plantivo-text-primary)]">
                  <Factory className="size-3.5 text-[var(--plantivo-accent)]" />
                  {profile.activePlant
                    ? `${profile.activePlant.name} (${profile.activePlant.plantCode})`
                    : "All Authorized Plants"}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--plantivo-text-secondary)]">Membership Tier</span>
                <StatusBadge status={profile.membershipType} />
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--plantivo-text-secondary)]">Authenticator MFA</span>
                <span className="inline-flex items-center gap-1 font-medium text-[var(--plantivo-text-primary)]">
                  <ShieldCheck className="size-3.5 text-[var(--plantivo-accent)]" />
                  {profile.mfaEnabled ? "Enabled (TOTP)" : "Not Enrolled"}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--plantivo-text-secondary)]">Last Authenticated</span>
                <span className="tabular-nums text-[var(--plantivo-text-primary)]">
                  {formatWorkspaceDateTime(profile.lastLoginAt, {
                    dateFormat,
                    timeFormat,
                    timezone,
                  })}
                </span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Assigned Roles</CardTitle>
              <CardDescription>Effective permission roles inside this organization</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-1.5">
              {profile.roleCodes.length === 0 ? (
                <p className="text-xs text-[var(--plantivo-text-secondary)]">
                  Base member workspace access.
                </p>
              ) : (
                profile.roleCodes.map((rc) => (
                  <Badge key={rc} variant="neutral">
                    {rc}
                  </Badge>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
