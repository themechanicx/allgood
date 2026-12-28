import { CommunityWorkspace } from '@/features/communities/CommunityWorkspace';

export default async function CommunityPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <CommunityWorkspace communityId={id} />;
}
