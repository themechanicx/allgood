import type { ReactNode } from 'react';
import { ChatShell } from '@/features/chat/ChatShell';

export default function ChannelsLayout({ children }: { children: ReactNode }) {
  return <ChatShell>{children}</ChatShell>;
}
