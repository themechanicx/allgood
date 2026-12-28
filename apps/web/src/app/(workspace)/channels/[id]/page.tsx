import { ChannelWorkspace } from '@/features/channels/ChannelWorkspace';

export default async function ChannelPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ChannelWorkspace channelId={id} />;
}
