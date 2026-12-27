import { ModuleDetailView } from "../../../../components/console/modules-registry-view";

export default async function ModuleDetailPage({
  params,
}: {
  params: Promise<{ moduleId: string }>;
}) {
  const { moduleId } = await params;
  return <ModuleDetailView moduleId={moduleId} />;
}
