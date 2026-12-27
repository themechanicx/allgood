import type { ReactNode } from 'react';
import { AuthGuard } from '@/components/AuthGuard';
import { ChatShell } from '@/features/chat/ChatShell';

export default function ChatLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGuard>
      <ChatShell>{children}</ChatShell>
    </AuthGuard>
  );
}
