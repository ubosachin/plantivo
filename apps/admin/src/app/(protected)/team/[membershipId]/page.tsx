import { TeamMemberDetailView } from "../../../../components/console/team-management-views";

export default async function TeamMemberDetailPage({
  params,
}: {
  params: Promise<{ membershipId: string }>;
}) {
  const { membershipId } = await params;
  return <TeamMemberDetailView membershipId={membershipId} />;
}
