import type { ReactNode } from 'react';
import { ChatShell } from '@/features/chat/ChatShell';

export default function CommunitiesLayout({ children }: { children: ReactNode }) {
  return <ChatShell>{children}</ChatShell>;
}
