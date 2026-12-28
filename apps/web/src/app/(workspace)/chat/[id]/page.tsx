import { ChatWorkspace } from '@/features/chat/ChatWorkspace';

export default async function ChatConversationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ChatWorkspace conversationId={id} />;
}
