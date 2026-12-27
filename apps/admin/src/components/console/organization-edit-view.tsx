"use client";

import type { OrganizationDetailResponse } from "@plantivo/contracts";
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ErrorState,
  Input,
  Label,
  LoadingSkeleton,
  PageHeader,
} from "@plantivo/ui";
import { ArrowLeft, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";

import {
  formatApiErrorMessage,
  useOrganizationDetail,
  useUpdateOrganization,
} from "../../hooks/use-platform-console";
import { PermissionGuard } from "../layout/permission-guard";

function OrganizationEditForm({
  tenantId,
  org,
}: {
  tenantId: string;
  org: OrganizationDetailResponse["organization"];
}) {
  const router = useRouter();
  const updateMutation = useUpdateOrganization(tenantId);

  const [displayName, setDisplayName] = React.useState(org.displayName);
  const [legalName, setLegalName] = React.useState(org.legalName ?? "");
  const [industry, setIndustry] = React.useState(org.industry);
  const [country, setCountry] = React.useState(org.country ?? "");
  const [defaultTimezone, setDefaultTimezone] = React.useState(org.defaultTimezone);
  const [defaultCurrency, setDefaultCurrency] = React.useState(org.defaultCurrency);
  const [defaultLanguage, setDefaultLanguage] = React.useState(org.defaultLanguage);
  const [primaryContactEmail, setPrimaryContactEmail] = React.useState(
    org.primaryContactEmail ?? "",
  );
  const [primaryContactPhone, setPrimaryContactPhone] = React.useState(
    org.primaryContactPhone ?? "",
  );
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await updateMutation.mutateAsync({
        displayName: displayName.trim(),
        legalName: legalName.trim() || null,
        industry: industry.trim(),
        country: country.trim() || null,
        defaultTimezone: defaultTimezone.trim(),
        defaultCurrency: defaultCurrency.trim().toUpperCase(),
        defaultLanguage: defaultLanguage.trim(),
        primaryContactEmail: primaryContactEmail.trim() || null,
        primaryContactPhone: primaryContactPhone.trim() || null,
        expectedVersion: org.version,
      });
      router.push(`/organizations/${tenantId}`);
    } catch (err) {
      setErrorMsg(formatApiErrorMessage(err, "Failed to update organization metadata."));
    }
  }

  return (
    <PermissionGuard permission="platform.tenants.update">
      <div className="space-y-6">
        <PageHeader
          eyebrow={`Edit Organization · ${org.tenantCode}`}
          title={`Edit ${org.displayName}`}
          description={`Optimistic concurrency version: v${org.version}`}
          actions={
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => router.push(`/organizations/${tenantId}`)}
            >
              <ArrowLeft className="size-3.5" />
              Back to Detail
            </Button>
          }
        />

        {errorMsg ? <Alert variant="danger">{errorMsg}</Alert> : null}

        <Card>
          <CardHeader>
            <CardTitle>Workspace Administrative Metadata</CardTitle>
            <CardDescription>
              Immutable tenant code and audit history remain preserved.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void submit(e)} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="edit-display-name">Display Name</Label>
                  <Input
                    id="edit-display-name"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-legal-name">Legal Name</Label>
                  <Input
                    id="edit-legal-name"
                    value={legalName}
                    onChange={(e) => setLegalName(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-industry">Industry</Label>
                  <Input
                    id="edit-industry"
                    value={industry}
                    onChange={(e) => setIndustry(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-country">Country</Label>
                  <Input
                    id="edit-country"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-email">Primary Contact Email</Label>
                  <Input
                    id="edit-email"
                    type="email"
                    value={primaryContactEmail}
                    onChange={(e) => setPrimaryContactEmail(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-phone">Primary Contact Phone</Label>
                  <Input
                    id="edit-phone"
                    value={primaryContactPhone}
                    onChange={(e) => setPrimaryContactPhone(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-tz">Default Timezone</Label>
                  <Input
                    id="edit-tz"
                    value={defaultTimezone}
                    onChange={(e) => setDefaultTimezone(e.target.value)}
                    required
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="edit-curr">Currency</Label>
                    <Input
                      id="edit-curr"
                      maxLength={3}
                      value={defaultCurrency}
                      onChange={(e) => setDefaultCurrency(e.target.value.toUpperCase())}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="edit-lang">Language</Label>
                    <Input
                      id="edit-lang"
                      value={defaultLanguage}
                      onChange={(e) => setDefaultLanguage(e.target.value)}
                      required
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => router.push(`/organizations/${tenantId}`)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={updateMutation.isPending}
                  data-testid="org-edit-save-btn"
                >
                  <Save className="size-3.5" />
                  {updateMutation.isPending ? "Saving..." : "Save Changes"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </PermissionGuard>
  );
}

export function OrganizationEditView({ tenantId }: { tenantId: string }) {
  const detailQuery = useOrganizationDetail(tenantId);

  if (detailQuery.isLoading) {
    return <LoadingSkeleton rows={5} />;
  }

  if (detailQuery.error || !detailQuery.data) {
    return (
      <ErrorState
        title="Unable to Load Organization"
        message={formatApiErrorMessage(detailQuery.error, "Organization metadata unavailable.")}
      />
    );
  }

  return (
    <OrganizationEditForm
      key={`${tenantId}-v${detailQuery.data.organization.version}`}
      tenantId={tenantId}
      org={detailQuery.data.organization}
    />
  );
}
