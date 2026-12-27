import { OrganizationDetailView } from "../../../../components/console/organization-detail-view";

export default async function OrganizationDetailPage({
  params,
}: {
  params: Promise<{ tenantId: string }>;
}) {
  const { tenantId } = await params;
  return <OrganizationDetailView tenantId={tenantId} />;
}
