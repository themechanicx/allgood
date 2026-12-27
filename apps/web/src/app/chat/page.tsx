'use client';

import { useState } from 'react';
import { MessageSquarePlus } from 'lucide-react';
import { BrandMark } from '@/components/BrandMark';
import { Button } from '@/components/ui/button';
import { NewChatDialog } from '@/features/chat/NewChatDialog';

export default function ChatIndexPage() {
  const [newChatOpen, setNewChatOpen] = useState(false);

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-5 bg-background px-6 text-center">
      <BrandMark size="lg" />
      <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
        Select a conversation or start a new chat.
      </p>
      <Button onClick={() => setNewChatOpen(true)}>
        <MessageSquarePlus className="size-4" aria-hidden="true" />
        New chat
      </Button>
      <NewChatDialog open={newChatOpen} onOpenChange={setNewChatOpen} />
    </div>
  );
}
