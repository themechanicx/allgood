'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { ConversationDTO } from '@chat/shared';
import { Check, FileText, Image as ImageIcon, Loader2, Search, Send, Share2, Video } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { getSocket } from '@/lib/socket';
import { cn } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { ChatAvatar } from './ChatAvatar';
import { getConversationTitle, getOtherMember } from './format';
import { uploadFile } from './upload';
import { useConversations } from './useConversations';

const SHARE_CACHE_NAME = 'relay-share-target-v1';

interface IncomingSharePayload {
  text: string;
  files: File[];
}

interface NativeShareJson {
  title?: string;
  text?: string;
  url?: string;
  files?: Array<{ name?: string; mime?: string; base64?: string }>;
}

declare global {
  interface Window {
    RelayNative?: {
      isNativeApp?: () => boolean;
      getFcmToken?: () => string;
      consumePendingShare?: () => string;
      triggerTestIncomingCall?: () => void;
      startBackgroundConnection?: (streamToken: string) => void;
      stopBackgroundConnection?: () => void;
      isBackgroundConnected?: () => boolean;
      getNativeDiagnostics?: () => string;
      openCallPermissionSettings?: () => void;
      triggerDelayedTestCall?: (delayMs: number) => void;
      dismissIncomingCall?: (callId: string) => void;
      showIncomingCall?: (payload: {
        callId: string;
        callerName: string;
        kind: string;
        conversationId: string;
      }) => void;
      isSpeechRecognitionAvailable?: () => boolean;
      startSpeechRecognition?: (bcp47Lang: string) => void;
      stopSpeechRecognition?: () => void;
      speakText?: (text: string, bcp47Lang: string) => void;
      stopSpeaking?: () => void;
      startGoogleSignIn?: (mode: string) => void;
      consumePendingGoogleAuth?: () => string;
      getAppVersion?: () => string;
      getUpdateState?: () => string;
      checkForUpdates?: () => void;
      installUpdate?: () => void;
    };
    __relayReceiveShare?: (rawJson: string) => void;
    __relayCompleteNativeGoogleAuth?: (code: string, mode: string) => void;
    __relayNativeUpdateState?: (rawJson: string) => void;
    __relayCallDismissed?: (callId: string) => void;
    __relayNativeSpeechResult?: (text: string, isFinal: boolean) => void;
    __relayNativeSpeechError?: (errorCode: string) => void;
  }
}

function base64ToFile(base64: string, name: string, mime: string): File {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], name, { type: mime });
}

function parseNativeShare(raw: string): IncomingSharePayload | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as NativeShareJson;
    const text = [parsed.title, parsed.text, parsed.url]
      .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      .join('\n')
      .trim();
    const files: File[] = [];
    for (const f of parsed.files ?? []) {
      if (f.base64) {
        try {
          files.push(
            base64ToFile(f.base64, f.name || 'shared-file', f.mime || 'application/octet-stream'),
          );
        } catch {
          // Skip invalid base64 file.
        }
      }
    }
    if (!text && files.length === 0) return null;
    return { text, files };
  } catch {
    return null;
  }
}

export function ShareTargetDialog() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const meId = useAuth((s) => s.user?.id ?? '');
  const { data: conversations = [] } = useConversations();

  const [share, setShare] = useState<IncomingSharePayload | null>(null);
  const [caption, setCaption] = useState('');
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [sending, setSending] = useState(false);

  const openShare = (payload: IncomingSharePayload) => {
    setShare(payload);
    setCaption(payload.text);
    setQuery('');
    setSelectedIds([]);
  };

  useEffect(() => {
    const shareFlag = searchParams?.get('share') === '1';
    const shareText = searchParams?.get('shareText');

    if (shareText) {
      openShare({ text: shareText, files: [] });
      router.replace('/chat');
      return;
    }

    if (!shareFlag || typeof caches === 'undefined') return;
    void (async () => {
      try {
        const cache = await caches.open(SHARE_CACHE_NAME);
        const metaRes = await cache.match('/__share_meta');
        if (!metaRes) return;
        const meta = (await metaRes.json()) as {
          title?: string;
          text?: string;
          url?: string;
          files?: Array<{ cacheKey: string; name: string; type: string }>;
        };
        const files: File[] = [];
        for (const f of meta.files ?? []) {
          const blobRes = await cache.match(f.cacheKey);
          if (blobRes) {
            const blob = await blobRes.blob();
            files.push(new File([blob], f.name, { type: f.type || blob.type }));
          }
        }
        await caches.delete(SHARE_CACHE_NAME);
        const text = [meta.title, meta.text, meta.url]
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .join('\n')
          .trim();
        if (text || files.length > 0) {
          openShare({ text, files });
        }
      } catch {
        // Ignore cache failures.
      } finally {
        router.replace('/chat');
      }
    })();
  }, [searchParams, router]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const consume = () => {
      try {
        const raw = window.RelayNative?.consumePendingShare?.();
        if (raw) {
          const parsed = parseNativeShare(raw);
          if (parsed) openShare(parsed);
        }
      } catch {
        // Ignore bridge errors.
      }
    };
    window.__relayReceiveShare = (rawJson: string) => {
      const parsed = parseNativeShare(rawJson);
      if (parsed) openShare(parsed);
    };
    consume();
    return () => {
      if (window.__relayReceiveShare) delete window.__relayReceiveShare;
    };
  }, []);

  const filteredConversations = useMemo(() => {
    const q = query.trim().toLowerCase();
    return conversations.filter((c) => {
      if (c.isSecretChat) return false;
      const name = getConversationTitle(c, meId).toLowerCase();
      return !q || name.includes(q);
    });
  }, [conversations, meId, query]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 5) {
        toast.info('Share to up to 5 chats at a time');
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleSend = async () => {
    if (!share || selectedIds.length === 0) return;
    const trimmed = caption.trim();
    if (!trimmed && share.files.length === 0) return;

    setSending(true);
    try {
      const socket = getSocket();
      if (!socket.connected) socket.connect();

      const uploadedAttachments = [];
      for (const file of share.files) {
        const kind = file.type.startsWith('image/')
          ? 'image'
          : file.type.startsWith('video/')
            ? 'video'
            : file.type.startsWith('audio/')
              ? 'audio'
              : 'file';
        const up = await uploadFile(file, 'attachment');
        uploadedAttachments.push({ kind, up, file });
      }

      for (const convId of selectedIds) {
        if (uploadedAttachments.length === 0) {
          socket.emit(
            'message:send',
            {
              conversationId: convId,
              clientId: crypto.randomUUID(),
              type: 'text',
              text: trimmed,
            },
            (ack) => {
              if (!ack.ok) toast.error(`Share failed: ${ack.error}`);
            },
          );
        } else {
          for (let i = 0; i < uploadedAttachments.length; i += 1) {
            const item = uploadedAttachments[i]!;
            socket.emit(
              'message:send',
              {
                conversationId: convId,
                clientId: crypto.randomUUID(),
                type: item.kind as 'image' | 'video' | 'audio' | 'file',
                text: i === 0 ? trimmed : '',
                attachment: {
                  key: item.up.key,
                  name: item.up.name || item.file.name,
                  mime: item.up.mime || item.file.type,
                  size: item.up.size || item.file.size,
                },
              },
              (ack) => {
                if (!ack.ok) toast.error(`Share failed: ${ack.error}`);
              },
            );
          }
        }
      }

      const firstConvId = selectedIds[0]!;
      toast.success(`Shared to ${selectedIds.length} ${selectedIds.length === 1 ? 'chat' : 'chats'}`);
      setShare(null);
      router.push(`/chat/${firstConvId}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not share content');
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={Boolean(share)} onOpenChange={(o) => !o && !sending && setShare(null)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Share2 className="size-4 text-primary" aria-hidden="true" />
            Share to allgood?
          </DialogTitle>
          <DialogDescription>
            Pick up to 5 chats to send this shared link or media.
          </DialogDescription>
        </DialogHeader>

        {share ? (
          <div className="space-y-3">
            {share.files.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {share.files.map((f, i) => (
                  <span
                    key={`${f.name}-${i}`}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border bg-muted px-2.5 py-1 text-xs font-medium text-foreground"
                  >
                    {f.type.startsWith('image/') ? (
                      <ImageIcon className="size-3.5 shrink-0 text-primary" />
                    ) : f.type.startsWith('video/') ? (
                      <Video className="size-3.5 shrink-0 text-primary" />
                    ) : (
                      <FileText className="size-3.5 shrink-0 text-primary" />
                    )}
                    <span className="truncate">{f.name}</span>
                  </span>
                ))}
              </div>
            ) : null}

            <Input
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Add a caption or message…"
              aria-label="Shared message caption"
            />

            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search chats…"
                className="pl-8"
              />
            </div>

            <ul className="relay-scroll max-h-56 divide-y divide-border overflow-y-auto rounded-lg border border-border">
              {filteredConversations.map((c: ConversationDTO) => {
                const isGroup = c.type === 'group';
                const other = isGroup ? null : getOtherMember(c, meId);
                const name = getConversationTitle(c, meId);
                const selected = selectedIds.includes(c.id);
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => toggleSelect(c.id)}
                      className={cn(
                        'flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-accent/60',
                        selected && 'bg-primary/10',
                      )}
                    >
                      <ChatAvatar
                        name={name}
                        seed={isGroup ? c.id : (other?.user.id ?? c.id)}
                        avatarUrl={isGroup ? c.avatarUrl : other?.user.avatarUrl}
                        isGroup={isGroup}
                        size="sm"
                      />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                        {name}
                      </span>
                      <span
                        className={cn(
                          'flex size-5 items-center justify-center rounded-full border',
                          selected
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-muted-foreground/40',
                        )}
                      >
                        {selected ? <Check className="size-3" /> : null}
                      </span>
                    </button>
                  </li>
                );
              })}
              {filteredConversations.length === 0 ? (
                <li className="px-3 py-6 text-center text-xs text-muted-foreground">
                  No matching chats found.
                </li>
              ) : null}
            </ul>

            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" disabled={sending} onClick={() => setShare(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={sending || selectedIds.length === 0 || (!caption.trim() && share.files.length === 0)}
                onClick={() => void handleSend()}
              >
                {sending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                Send{selectedIds.length > 0 ? ` (${selectedIds.length})` : ''}
              </Button>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
