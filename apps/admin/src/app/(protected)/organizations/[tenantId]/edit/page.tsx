import { OrganizationEditView } from "../../../../../components/console/organization-edit-view";

export default async function OrganizationEditPage({
  params,
}: {
  params: Promise<{ tenantId: string }>;
}) {
  const { tenantId } = await params;
  return <OrganizationEditView tenantId={tenantId} />;
}
