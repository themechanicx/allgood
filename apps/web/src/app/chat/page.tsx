'use client';

import { AuthGuard } from '@/components/AuthGuard';
import { BrandMark } from '@/components/BrandMark';
import { useAuth } from '@/stores/auth';

export default function ChatPage() {
  const user = useAuth((s) => s.user);

  return (
    <AuthGuard>
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-background px-6 text-foreground">
        <BrandMark size="md" />
        <p className="text-sm text-muted-foreground">
          Signed in as <span className="font-medium text-foreground">{user?.name}</span>
        </p>
      </div>
    </AuthGuard>
  );
}
