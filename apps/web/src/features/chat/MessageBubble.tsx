'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { analyzeScamText, LIVE_DUB_LANGUAGES, type MessageDTO } from '@chat/shared';
import {
  AlarmClock,
  AlertCircle,
  BellOff,
  Calendar,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Flag,
  Flame,
  Forward,
  Languages,
  Lock,
  MapPin,
  MoreHorizontal,
  Pencil,
  Phone,
  Pin,
  Reply,
  RotateCcw,
  ShieldAlert,
  Star,
  Trash2,
  UserRound,
  Video,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { decryptMessagePayload } from '@/features/e2ee/e2eeStore';
import { apiFetch } from '@/lib/api';
import { translateText } from '@/lib/translate';
import { cn } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { CHAT_THEME_OPTIONS, FONT_SIZE_CLASS, usePreferencesStore } from '@/stores/preferences';
import { ChecklistCard } from './ChecklistCard';
import { formatMessageTime } from './format';
import { LinkPreviewCard } from './LinkPreviewCard';
import { MediaLightbox } from './MediaLightbox';
import { PollCard } from './PollCard';
import { RichText } from './RichText';
import type { LocalMessage, MessageDeliveryStatus } from './ticks';
import { VoicePlayer } from './VoicePlayer';
import { ZeroLeakVaultViewer } from './ZeroLeakVaultViewer';

const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'] as const;

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getFileExtBadge(name: string): string {
  const idx = name.lastIndexOf('.');
  if (idx <= 0 || idx === name.length - 1) return 'FILE';
  return name.slice(idx + 1).toUpperCase().slice(0, 4);
}

interface StatusTicksProps {
  status: MessageDeliveryStatus;
  variant?: 'bubble' | 'list';
}

export function StatusTicks({ status, variant = 'bubble' }: StatusTicksProps) {
  const isBubble = variant === 'bubble';
  const mutedClass = isBubble ? 'text-bubble-out-foreground/70' : 'text-muted-foreground';
  const readClass = isBubble
    ? 'text-[var(--tick-read-on-bubble)]'
    : 'text-tick-read-on-surface';

  switch (status) {
    case 'pending':
      return (
        <span aria-label="Pending" title="Pending" className={cn('inline-flex shrink-0', mutedClass)}>
          <Clock className="size-3.5" aria-hidden="true" />
        </span>
      );
    case 'sent':
      return (
        <span aria-label="Sent" title="Sent" className={cn('inline-flex shrink-0', mutedClass)}>
          <Check className="size-3.5" aria-hidden="true" />
        </span>
      );
    case 'delivered':
      return (
        <span
          aria-label="Delivered"
          title="Delivered"
          className={cn('inline-flex shrink-0', mutedClass)}
        >
          <CheckCheck className="size-3.5" aria-hidden="true" />
        </span>
      );
    case 'read':
      return (
        <span aria-label="Read" title="Read" className={cn('inline-flex shrink-0', readClass)}>
          <CheckCheck className="size-3.5" aria-hidden="true" />
        </span>
      );
    case 'failed':
      return (
        <span
          aria-label="Failed"
          title="Failed to send"
          className={cn(
            'inline-flex shrink-0',
            isBubble ? 'text-rose-200' : 'text-danger',
          )}
        >
          <AlertCircle className="size-3.5" aria-hidden="true" />
        </span>
      );
  }
}

interface MessageBubbleProps {
  message: LocalMessage;
  meId?: string;
  isOwn: boolean;
  isGroup: boolean;
  senderName?: string;
  senderTag?: string;
  hideMediaByDefault?: boolean;
  showSenderName: boolean;
  isLastInGroup: boolean;
  status?: MessageDeliveryStatus;
  onRetry?: (clientId: string) => void;
  onReply?: (message: MessageDTO) => void;
  onEdit?: (message: MessageDTO) => void;
  onDelete?: (messageId: string) => void;
  onDeleteForMe?: (messageId: string) => void;
  onRemind?: (message: MessageDTO) => void;
  onReact?: (messageId: string, emoji: string) => void;
  onVotePoll?: (messageId: string, optionId: string) => void;
  onReveal?: (messageId: string) => void;
  onPin?: (messageId: string) => void;
  onToggleStar?: (messageId: string, nextStarred: boolean) => void;
  onForward?: (message: MessageDTO) => void;
  onReport?: (message: MessageDTO) => void;
  onMessageContact?: (userId: string) => void;
  onReplyPrivately?: (message: MessageDTO) => void;
  onJumpTo?: (messageId: string) => void;
  onCallBack?: (kind: 'audio' | 'video') => void;
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: (messageId: string) => void;
}

export function MessageBubble({
  message,
  meId = '',
  isOwn,
  isGroup,
  senderName,
  senderTag,
  hideMediaByDefault = false,
  showSenderName,
  isLastInGroup,
  status,
  onRetry,
  onReply,
  onEdit,
  onDelete,
  onDeleteForMe,
  onRemind,
  onReact,
  onVotePoll,
  onReveal,
  onPin,
  onToggleStar,
  onForward,
  onReport,
  onMessageContact,
  onReplyPrivately,
  onJumpTo,
  onCallBack,
  selectable = false,
  selected = false,
  onToggleSelect,
}: MessageBubbleProps) {
  const disableLinkPreviews = useAuth((s) => Boolean(s.user?.privacy?.disableLinkPreviews));
  const scamShieldEnabled = useAuth((s) => s.user?.privacy?.scamShieldEnabled ?? true);
  const fontSize = usePreferencesStore((s) => s.fontSize);
  const globalChatTheme = usePreferencesStore((s) => s.chatTheme);
  const perChatTheme = usePreferencesStore((s) => s.perChatThemes[message.conversationId]);
  const autoTranslateLang = usePreferencesStore(
    (s) => s.perChatTranslateLang[message.conversationId] ?? 'off',
  );
  const chatTheme = perChatTheme ?? globalChatTheme;
  const hydratePrefs = usePreferencesStore((s) => s.hydrate);
  useEffect(() => {
    hydratePrefs();
  }, [hydratePrefs]);
  const themeBubbleClass =
    CHAT_THEME_OPTIONS.find((t) => t.id === chatTheme)?.bubbleClass ?? '';
  const [mediaRevealed, setMediaRevealed] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);
  const [rsvpGuest, setRsvpGuest] = useState(false);
  const [vaultBusy, setVaultBusy] = useState(false);
  const [vaultViewer, setVaultViewer] = useState<{
    url: string;
    mime: string;
    name: string;
    watermarkText: string;
    spotlightMode: boolean;
    watermark: boolean;
    lockOnCapture: boolean;
  } | null>(null);
  const [translatedText, setTranslatedText] = useState<string | null>(null);
  const [translatedLang, setTranslatedLang] = useState<string | null>(null);
  const [translating, setTranslating] = useState(false);
  const [guardianAlerting, setGuardianAlerting] = useState(false);
  const [swipeDx, setSwipeDx] = useState(0);
  const swipeStartRef = useRef({ x: 0, y: 0 });
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [viewOnceViewer, setViewOnceViewer] = useState<{ url: string; mime: string; name: string } | null>(null);
  const [viewOnceOpenedLocally, setViewOnceOpenedLocally] = useState(false);
  const [openingViewOnce, setOpeningViewOnce] = useState(false);

  useEffect(() => {
    if (!viewOnceViewer) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setViewOnceViewer(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewOnceViewer]);
  const [burnLeft, setBurnLeft] = useState<number | null>(null);
  const [decryptedText, setDecryptedText] = useState<string | null>(null);
  const [decryptError, setDecryptError] = useState(false);
  const [mobileActionsOpen, setMobileActionsOpen] = useState(false);

  const translatableSource = useMemo(() => {
    if (message.deletedAt || message.encryptedPayload) return '';
    if (message.type === 'audio' && message.attachment?.transcript) {
      return message.attachment.transcript.trim();
    }
    return message.text?.trim() ?? '';
  }, [message.attachment?.transcript, message.deletedAt, message.encryptedPayload, message.text, message.type]);

  const scamResult = useMemo(() => {
    if (isOwn || !scamShieldEnabled || !translatableSource) return null;
    const res = analyzeScamText(translatableSource);
    return res.level === 'safe' ? null : res;
  }, [isOwn, scamShieldEnabled, translatableSource]);

  useEffect(() => {
    if (isOwn || autoTranslateLang === 'off' || !translatableSource) return;
    let cancelled = false;
    setTranslating(true);
    void translateText(translatableSource, autoTranslateLang)
      .then((res) => {
        if (!cancelled && !res.unavailable && res.result !== translatableSource) {
          setTranslatedText(res.result);
          setTranslatedLang(autoTranslateLang);
        }
      })
      .finally(() => {
        if (!cancelled) setTranslating(false);
      });
    return () => {
      cancelled = true;
    };
  }, [autoTranslateLang, isOwn, translatableSource]);

  useEffect(() => {
    if (!message.encryptedPayload || !meId) {
      setDecryptedText(null);
      setDecryptError(false);
      return;
    }
    let cancelled = false;
    void decryptMessagePayload({
      myUserId: meId,
      senderId: message.senderId,
      conversationId: message.conversationId,
      clientId: message.clientId,
      payload: message.encryptedPayload,
    })
      .then((plain) => {
        if (!cancelled) {
          setDecryptedText(plain);
          setDecryptError(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDecryptedText(null);
          setDecryptError(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [message.encryptedPayload, message.senderId, message.conversationId, message.clientId, meId]);

  useEffect(() => {
    const exp = message.ephemeral?.expiresAt;
    if (!exp) {
      setBurnLeft(null);
      return;
    }
    const update = () => {
      const s = Math.max(0, Math.ceil((Date.parse(exp) - Date.now()) / 1000));
      setBurnLeft(s);
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [message.ephemeral?.expiresAt]);

  if (message.type === 'system') {
    return (
      <div className="my-2 flex justify-center px-4">
        <p className="max-w-[85%] rounded-full border border-border/70 bg-muted/85 px-3 py-1 text-center text-xs text-muted-foreground">
          {message.text}
        </p>
      </div>
    );
  }

  if (message.type === 'call' && message.callInfo) {
    const isVideo = message.callInfo.kind === 'video';
    const kindLabel = isVideo ? 'video call' : 'voice call';
    const callStatus = message.callInfo.status;
    const isMissed = callStatus !== 'completed';
    const callLabel =
      callStatus === 'completed'
        ? message.text
        : callStatus === 'declined'
          ? `Declined ${kindLabel}`
          : callStatus === 'canceled'
            ? isOwn
              ? `Canceled ${kindLabel}`
              : `Missed ${kindLabel}`
            : isOwn
              ? `No answer · ${kindLabel}`
              : `Missed ${kindLabel}`;
    return (
      <div className="my-2 flex justify-center px-4">
        <div className="flex items-center gap-2.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs shadow-2xs">
          {isVideo ? (
            <Video className={cn('size-3.5', isMissed ? 'text-danger' : 'text-primary')} aria-hidden="true" />
          ) : (
            <Phone className={cn('size-3.5', isMissed ? 'text-danger' : 'text-primary')} aria-hidden="true" />
          )}
          <span className="font-medium text-foreground">{callLabel}</span>
          {onCallBack ? (
            <button
              type="button"
              onClick={() => onCallBack(message.callInfo!.kind)}
              className="rounded-full bg-primary/10 px-2 py-0.5 font-medium text-primary hover:bg-primary/20"
            >
              Call back
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  const timeLabel = formatMessageTime(message.createdAt);
  const isDeleted = Boolean(message.deletedAt);
  const isLockedWhisper =
    !isDeleted && Boolean(message.ephemeral) && !message.ephemeral?.expiresAt && !isOwn;
  const canEdit =
    isOwn &&
    !isDeleted &&
    !message.encryptedPayload &&
    message.type === 'text' &&
    Date.now() - Date.parse(message.createdAt) <= 15 * 60 * 1000 &&
    !message.pending;
  const showActions = !isDeleted && !message.pending && !message.failed && Boolean(onReact || onReply);

  return (
    <div
      data-message-id={message.id}
      className={cn(
        'group relative flex flex-col transition-colors',
        isOwn ? 'items-end' : 'items-start',
        selected && 'rounded-xl bg-primary/10 px-1 py-0.5',
      )}
      onTouchStart={(e) => {
        if (selectable || isDeleted || !onReply) return;
        const t = e.touches[0];
        if (t) {
          swipeStartRef.current = { x: t.clientX, y: t.clientY };
        }
      }}
      onTouchMove={(e) => {
        if (selectable || isDeleted || !onReply) return;
        const t = e.touches[0];
        if (!t || !swipeStartRef.current.x) return;
        const dx = t.clientX - swipeStartRef.current.x;
        const dy = Math.abs(t.clientY - swipeStartRef.current.y);
        if (dx > 12 && dy < 35) {
          setSwipeDx(Math.min(64, dx));
        }
      }}
      onTouchEnd={() => {
        if (swipeDx >= 52 && onReply && !isDeleted) {
          onReply(message);
        }
        setSwipeDx(0);
        swipeStartRef.current = { x: 0, y: 0 };
      }}
      onClick={() => {
        if (selectable && onToggleSelect && !isDeleted) {
          onToggleSelect(message.id);
        }
      }}
    >
      <div
        style={swipeDx > 0 ? { transform: `translateX(${swipeDx}px)` } : undefined}
        className={cn(
          'flex max-w-[85%] items-center gap-1.5 transition-transform duration-100 sm:max-w-[72%]',
          isOwn ? 'flex-row-reverse' : 'flex-row',
        )}
      >
        {selectable && !isDeleted ? (
          <input
            type="checkbox"
            checked={selected}
            aria-label="Select message"
            onChange={() => onToggleSelect?.(message.id)}
            onClick={(e) => e.stopPropagation()}
            className="size-4 shrink-0 accent-[#075E54]"
          />
        ) : null}
        <div
          onClick={(e) => {
            if (selectable) return;
            const target = e.target as HTMLElement | null;
            if (target?.closest('a,button,input,textarea,video,audio')) return;
            setMobileActionsOpen((v) => !v);
          }}
          className={cn(
            'relative rounded-2xl px-3.5 py-2 shadow-xs',
            FONT_SIZE_CLASS[fontSize],
            isOwn
              ? cn(
                  themeBubbleClass || 'bg-bubble-out text-bubble-out-foreground',
                  isLastInGroup && 'rounded-br-sm',
                  message.failed && 'ring-1 ring-danger-border/80',
                )
              : cn(
                  'border border-bubble-in-border bg-bubble-in text-bubble-in-foreground',
                  isLastInGroup && 'rounded-bl-sm',
                ),
            isDeleted && 'opacity-70 italic',
          )}
        >
          {isGroup && !isOwn && showSenderName && senderName ? (
            <p className="mb-0.5 flex items-center gap-1.5 text-xs font-semibold text-[#075E54] dark:text-[#25D366]">
              <span>{senderName}</span>
              {senderTag ? (
                <span className="rounded-full bg-primary/12 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                  {senderTag}
                </span>
              ) : null}
            </p>
          ) : null}

          {message.forwarded && !isDeleted ? (
            <p
              className={cn(
                'mb-1 inline-flex items-center gap-1 text-[0.65rem] italic opacity-80',
                isOwn ? 'text-bubble-out-foreground/85' : 'text-muted-foreground',
              )}
            >
              <Forward className="size-3" aria-hidden="true" />
              Forwarded
            </p>
          ) : null}

          {message.ephemeral && !isDeleted ? (
            <div
              className={cn(
                'mb-1 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[0.65rem] font-medium',
                isOwn
                  ? 'bg-black/10 text-amber-800 dark:bg-white/15 dark:text-amber-200'
                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
              )}
            >
              <Flame className="size-3" aria-hidden="true" />
              {burnLeft !== null
                ? burnLeft > 3600
                  ? `Disappears in ${Math.ceil(burnLeft / 3600)}h`
                  : `Burns in ${burnLeft}s`
                : `Whisper · ${message.ephemeral.ttlSeconds === 30 ? '30s' : '5m'}`}
            </div>
          ) : null}

          {message.replyTo && !isDeleted ? (
            <button
              type="button"
              onClick={() => onJumpTo?.(message.replyTo!.id)}
              className={cn(
                'mb-1.5 block w-full rounded-lg border-l-2 px-2.5 py-1 text-left text-xs transition-opacity hover:opacity-90',
                isOwn
                  ? 'border-[#075E54]/60 bg-black/8 text-bubble-out-foreground/85 dark:border-white/70 dark:bg-black/20'
                  : 'border-primary bg-muted/70 text-muted-foreground',
              )}
            >
              <span className="line-clamp-1">
                {message.replyTo.deleted
                  ? 'Message deleted'
                  : message.replyTo.text || message.replyTo.attachmentName || message.replyTo.type}
              </span>
            </button>
          ) : null}

          {isDeleted ? (
            <p className="text-xs">Message unsent</p>
          ) : message.vault ? (
            <div className="mb-1 min-w-[230px] space-y-2 rounded-xl border border-emerald-500/40 bg-zinc-950/90 p-3 text-white shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-400">
                    <Lock className="size-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold">
                      {message.attachment?.name || 'Zero-Leak Vault file'}
                    </p>
                    <p className="text-[10px] text-emerald-300/90">
                      Zero-Leak Vault
                      {message.vault.maxViews
                        ? ` · ${message.vault.viewCount}/${message.vault.maxViews} views`
                        : ` · ${message.vault.viewCount} views`}
                    </p>
                  </div>
                </div>
                {message.vault.revokedAt ? (
                  <span className="shrink-0 rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-semibold text-rose-300">
                    {message.vault.revokedReason === 'capture_locked' ? 'Capture locked' : 'Revoked'}
                  </span>
                ) : null}
              </div>

              <div className="flex flex-wrap gap-1 text-[10px] text-white/75">
                {message.vault.spotlightMode ? (
                  <span className="rounded bg-white/10 px-1.5 py-0.5">Spotlight</span>
                ) : null}
                {message.vault.watermark ? (
                  <span className="rounded bg-white/10 px-1.5 py-0.5">Watermarked</span>
                ) : null}
                {message.vault.lockOnCapture ? (
                  <span className="rounded bg-white/10 px-1.5 py-0.5">Anti-capture</span>
                ) : null}
                {message.vault.expiresAt ? (
                  <span className="rounded bg-white/10 px-1.5 py-0.5">
                    Exp {new Date(message.vault.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                ) : null}
              </div>

              {message.vault.captureAlerts.length > 0 ? (
                <p className="flex items-center gap-1 rounded bg-rose-500/15 px-2 py-1 text-[10px] text-rose-200">
                  <ShieldAlert className="size-3 shrink-0" aria-hidden="true" />
                  {message.vault.captureAlerts.length} capture alert
                  {message.vault.captureAlerts.length === 1 ? '' : 's'} · latest by{' '}
                  {message.vault.captureAlerts[message.vault.captureAlerts.length - 1]!.userName}
                </p>
              ) : null}

              <div className="flex flex-wrap gap-1.5">
                {!message.vault.revokedAt ? (
                  <button
                    type="button"
                    disabled={vaultBusy}
                    onClick={() => {
                      setVaultBusy(true);
                      void apiFetch<{
                        url: string;
                        mime: string;
                        name: string;
                        watermarkText: string;
                        spotlightMode: boolean;
                        watermark: boolean;
                        lockOnCapture: boolean;
                      }>(
                        `/api/conversations/${encodeURIComponent(message.conversationId)}/messages/${encodeURIComponent(message.id)}/vault/access`,
                        { method: 'POST' },
                      )
                        .then((res) => setVaultViewer(res))
                        .catch((err) =>
                          toast.error(err instanceof Error ? err.message : 'Vault file unavailable'),
                        )
                        .finally(() => setVaultBusy(false));
                    }}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-black hover:bg-emerald-400 disabled:opacity-50"
                  >
                    <Eye className="size-3.5" aria-hidden="true" />
                    {vaultBusy ? 'Opening…' : 'Peek in Vault'}
                  </button>
                ) : (
                  <span className="text-[11px] italic text-white/60">
                    Access permanently revoked by owner
                  </span>
                )}
                {isOwn && !message.vault.revokedAt ? (
                  <button
                    type="button"
                    disabled={vaultBusy}
                    onClick={() => {
                      setVaultBusy(true);
                      void apiFetch(
                        `/api/conversations/${encodeURIComponent(message.conversationId)}/messages/${encodeURIComponent(message.id)}/vault/revoke`,
                        { method: 'POST' },
                      )
                        .then(() => toast.success('Zero-Leak Vault access revoked permanently'))
                        .catch(() => toast.error('Could not revoke file'))
                        .finally(() => setVaultBusy(false));
                    }}
                    className="rounded-lg border border-rose-500/60 bg-rose-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
                  >
                    Kill Switch
                  </button>
                ) : null}
              </div>

              {vaultViewer ? (
                <ZeroLeakVaultViewer
                  open={Boolean(vaultViewer)}
                  conversationId={message.conversationId}
                  messageId={message.id}
                  url={vaultViewer.url}
                  mime={vaultViewer.mime}
                  name={vaultViewer.name}
                  watermarkText={vaultViewer.watermarkText}
                  spotlightMode={vaultViewer.spotlightMode}
                  watermark={vaultViewer.watermark}
                  lockOnCapture={vaultViewer.lockOnCapture}
                  isSender={isOwn}
                  revokedAt={message.vault.revokedAt}
                  onClose={() => setVaultViewer(null)}
                />
              ) : null}
            </div>
          ) : message.viewOnce ? (
            <div className="mb-1">
              {message.viewOnceState === 'opened' || viewOnceOpenedLocally ? (
                <div className="inline-flex items-center gap-2 rounded-full border border-border/60 bg-black/5 px-3 py-1.5 text-xs italic opacity-75 dark:bg-white/10">
                  <EyeOff className="size-3.5" aria-hidden="true" />
                  <span>{isOwn ? 'Opened' : 'View-once opened'}</span>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={openingViewOnce}
                  onClick={() => {
                    setOpeningViewOnce(true);
                    void apiFetch<{ url: string; mime: string; name: string }>(
                      `/api/conversations/${encodeURIComponent(message.conversationId)}/messages/${encodeURIComponent(message.id)}/view-once`,
                      { method: 'POST' },
                    )
                      .then((res) => {
                        if (!isOwn) setViewOnceOpenedLocally(true);
                        setViewOnceViewer(res);
                      })
                      .catch((err) =>
                        toast.error(err instanceof Error ? err.message : 'Already opened'),
                      )
                      .finally(() => setOpeningViewOnce(false));
                  }}
                  className="inline-flex items-center gap-2 rounded-full border border-[#075E54]/30 bg-[#E8F5EC] px-3 py-1.5 text-xs font-semibold text-[#075E54] hover:opacity-90 dark:border-[#25D366]/40 dark:bg-[#14332a] dark:text-[#25D366]"
                >
                  <span className="inline-flex size-5 items-center justify-center rounded-full border border-current text-[10px] font-bold">
                    1
                  </span>
                  <span>
                    {message.type === 'video'
                      ? 'Video'
                      : message.type === 'audio'
                        ? 'Voice note'
                        : 'Photo'}
                    {isOwn ? ' · View once sent' : ' · Tap to view once'}
                  </span>
                </button>
              )}
              {viewOnceViewer ? (
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label="View-once media"
                  onClick={(e) => {
                    if (e.target === e.currentTarget) setViewOnceViewer(null);
                  }}
                  className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/95 p-4"
                >
                  <button
                    type="button"
                    onClick={() => setViewOnceViewer(null)}
                    aria-label="Close view-once media"
                    className="absolute top-4 right-4 inline-flex size-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
                  >
                    <X className="size-5" aria-hidden="true" />
                  </button>
                  <p className="mb-3 rounded-full bg-white/10 px-3 py-1 text-xs text-white/90">
                    View-once media · closing removes access
                  </p>
                  {viewOnceViewer.mime.startsWith('video/') ? (
                    <video
                      src={viewOnceViewer.url}
                      controls
                      autoPlay
                      playsInline
                      className="max-h-[78vh] max-w-full rounded-xl"
                    />
                  ) : viewOnceViewer.mime.startsWith('audio/') ? (
                    <audio
                      src={viewOnceViewer.url}
                      controls
                      autoPlay
                      className="w-full max-w-sm rounded-xl"
                    />
                  ) : (
                    <img
                      src={viewOnceViewer.url}
                      alt={viewOnceViewer.name}
                      className="max-h-[78vh] max-w-full rounded-xl object-contain select-none"
                      onContextMenu={(e) => e.preventDefault()}
                    />
                  )}
                </div>
              ) : null}
            </div>
          ) : isLockedWhisper ? (
            <button
              type="button"
              onClick={() => onReveal?.(message.id)}
              className="flex items-center gap-2 rounded-xl border border-dashed border-amber-500/50 bg-amber-500/10 px-3 py-2 text-xs font-medium text-foreground transition-colors hover:bg-amber-500/20"
            >
              <Eye className="size-4 text-amber-600 dark:text-amber-300" aria-hidden="true" />
              Tap to reveal whisper
            </button>
          ) : (
            <div className="break-words whitespace-pre-wrap">
              {message.type === 'image' && message.attachment ? (
                <div className="mb-1">
                  {hideMediaByDefault && !mediaRevealed ? (
                    <button
                      type="button"
                      onClick={() => setMediaRevealed(true)}
                      className="flex h-36 w-52 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border bg-black/15 text-xs font-medium backdrop-blur-md"
                    >
                      <Eye className="size-4" />
                      Tap to show photo
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setLightboxOpen(true)}
                      className="block overflow-hidden rounded-xl focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <img
                        src={message.attachment.url}
                        alt={message.attachment.name}
                        className="max-h-72 w-full min-w-[160px] object-cover"
                      />
                    </button>
                  )}
                  <MediaLightbox
                    open={lightboxOpen}
                    onOpenChange={setLightboxOpen}
                    url={message.attachment.url}
                    name={message.attachment.name}
                    mime={message.attachment.mime}
                  />
                </div>
              ) : null}

              {message.type === 'video' && message.attachment ? (
                hideMediaByDefault && !mediaRevealed ? (
                  <button
                    type="button"
                    onClick={() => setMediaRevealed(true)}
                    className="mb-1 flex h-36 w-52 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border bg-black/15 text-xs font-medium"
                  >
                    <Eye className="size-4" />
                    Tap to show video
                  </button>
                ) : message.attachment.isVideoNote ? (
                  <div className="mb-1 size-52 overflow-hidden rounded-full border-2 border-[#25D366] bg-black shadow-md">
                    <video
                      src={message.attachment.url}
                      controls
                      playsInline
                      preload="metadata"
                      className="size-full object-cover"
                    />
                  </div>
                ) : (
                  <div className="mb-1 overflow-hidden rounded-xl bg-black">
                    <video
                      src={message.attachment.url}
                      controls
                      playsInline
                      preload="metadata"
                      className="max-h-72 w-full min-w-[200px]"
                    />
                  </div>
                )
              ) : null}

              {message.type === 'location' && message.location ? (
                <a
                  href={`https://www.openstreetmap.org/?mlat=${encodeURIComponent(String(message.location.latitude))}&mlon=${encodeURIComponent(String(message.location.longitude))}#map=15/${encodeURIComponent(String(message.location.latitude))}/${encodeURIComponent(String(message.location.longitude))}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn(
                    'mb-1 flex min-w-[210px] items-center gap-2.5 rounded-xl px-3 py-2 text-xs transition-opacity hover:opacity-90',
                    isOwn ? 'bg-black/15' : 'bg-muted/75',
                  )}
                >
                  <MapPin className="size-5 shrink-0 text-emerald-500" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">
                      {message.location.label || 'Shared location'}
                      {message.location.liveUntil && new Date(message.location.liveUntil).getTime() > Date.now() ? (
                        <span className="ml-1.5 rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                          LIVE
                        </span>
                      ) : null}
                    </p>
                    <p className="tabular-nums opacity-75">
                      {message.location.latitude.toFixed(4)}, {message.location.longitude.toFixed(4)}
                    </p>
                  </div>
                  <ExternalLink className="size-3.5 shrink-0 opacity-75" aria-hidden="true" />
                </a>
              ) : null}

              {message.type === 'event' && message.event ? (
                <div
                  className={cn(
                    'mb-1 min-w-[230px] space-y-2 rounded-xl px-3 py-2.5 text-xs',
                    isOwn ? 'bg-black/15' : 'bg-muted/75',
                  )}
                >
                  <div className="flex items-start gap-2">
                    <Calendar className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{message.event.title}</p>
                      <p className="opacity-80">
                        {new Date(message.event.startsAt).toLocaleString([], {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })}
                        {message.event.endsAt
                          ? ` – ${new Date(message.event.endsAt).toLocaleTimeString([], { timeStyle: 'short' })}`
                          : ''}
                      </p>
                      {message.event.location ? (
                        <p className="truncate opacity-75">{message.event.location}</p>
                      ) : null}
                    </div>
                    {onPin ? (
                      <button
                        type="button"
                        aria-label="Pin event"
                        onClick={() => onPin(message.id)}
                        className="rounded p-1 opacity-70 hover:bg-black/10 hover:opacity-100"
                      >
                        <Pin className="size-3.5" />
                      </button>
                    ) : null}
                  </div>
                  {message.event.allowGuests ? (
                    <label className="flex items-center gap-1.5 text-[11px] opacity-85">
                      <input
                        type="checkbox"
                        checked={rsvpGuest}
                        onChange={(e) => setRsvpGuest(e.target.checked)}
                        className="size-3 accent-primary"
                      />
                      Bringing a +1 guest
                      {(message.event.rsvps?.plusOnes?.length ?? 0) > 0
                        ? ` (${message.event.rsvps!.plusOnes!.length} +1s)`
                        : ''}
                    </label>
                  ) : null}
                  <div className="flex gap-1.5">
                    {(['going', 'maybe', 'declined'] as const).map((status) => {
                      const list = message.event!.rsvps?.[status] ?? [];
                      const active = list.includes(meId);
                      const label = status === 'going' ? 'Going' : status === 'maybe' ? 'Maybe' : 'No';
                      return (
                        <button
                          key={status}
                          type="button"
                          onClick={() => {
                            void apiFetch(
                              `/api/conversations/${encodeURIComponent(message.conversationId)}/messages/${encodeURIComponent(message.id)}/rsvp`,
                              {
                                method: 'POST',
                                body: JSON.stringify({
                                  status,
                                  ...(status === 'going' && rsvpGuest ? { withGuest: true } : {}),
                                }),
                              },
                            ).catch(() => toast.error('Could not update RSVP'));
                          }}
                          className={cn(
                            'flex-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors',
                            active
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border/60 bg-background/40 hover:bg-background/70',
                          )}
                        >
                          {label} ({list.length})
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {message.type === 'contact' && message.contactCard ? (
                <div
                  className={cn(
                    'mb-1 flex min-w-[210px] items-center justify-between gap-2.5 rounded-xl px-3 py-2 text-xs',
                    isOwn ? 'bg-black/15' : 'bg-muted/75',
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <UserRound className="size-5 shrink-0 opacity-85" aria-hidden="true" />
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{message.contactCard.name}</p>
                      {message.contactCard.email ? (
                        <p className="truncate opacity-75">{message.contactCard.email}</p>
                      ) : null}
                    </div>
                  </div>
                  {onMessageContact && message.contactCard.userId !== meId ? (
                    <button
                      type="button"
                      onClick={() => onMessageContact(message.contactCard!.userId)}
                      className="shrink-0 rounded-full bg-primary/15 px-2.5 py-1 font-medium text-primary hover:bg-primary/25"
                    >
                      Message
                    </button>
                  ) : null}
                </div>
              ) : null}

              {message.type === 'sticker' && message.sticker ? (
                <div className="py-1 text-center" title={message.sticker.label} aria-label={`${message.sticker.label} sticker`}>
                  <span className="text-5xl leading-none">{message.sticker.emoji}</span>
                </div>
              ) : null}

              {message.type === 'file' && message.attachment ? (
                <div
                  className={cn(
                    'mb-1 flex min-w-[220px] items-center gap-2.5 rounded-xl px-2.5 py-2',
                    isOwn ? 'bg-black/8 dark:bg-black/20' : 'bg-muted/70',
                  )}
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#25D366] text-[10px] font-bold tracking-tight text-white shadow-2xs">
                    {getFileExtBadge(message.attachment.name)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold">{message.attachment.name}</p>
                    <p className="text-[0.6875rem] opacity-75">
                      {formatBytes(message.attachment.size)} · {getFileExtBadge(message.attachment.name)}
                    </p>
                  </div>
                  {message.attachment.mime === 'application/pdf' ? (
                    <button
                      type="button"
                      onClick={() => setLightboxOpen(true)}
                      className="rounded px-1.5 py-0.5 text-[0.6875rem] font-medium underline underline-offset-2"
                    >
                      View
                    </button>
                  ) : null}
                  <a
                    href={message.attachment.url}
                    download={message.attachment.name}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Download ${message.attachment.name}`}
                    className="rounded-md p-1 hover:bg-black/10"
                  >
                    <Download className="size-4" aria-hidden="true" />
                  </a>
                  {message.attachment.mime === 'application/pdf' ? (
                    <MediaLightbox
                      open={lightboxOpen}
                      onOpenChange={setLightboxOpen}
                      url={message.attachment.url}
                      name={message.attachment.name}
                      mime={message.attachment.mime}
                    />
                  ) : null}
                </div>
              ) : null}

              {message.type === 'audio' && message.attachment ? (
                <div className="space-y-1">
                  <VoicePlayer
                    url={message.attachment.url}
                    durationSec={message.attachment.durationSec}
                    isOwn={isOwn}
                  />
                  {message.attachment.transcript ? (
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowTranscript((v) => !v)}
                        className="text-[10px] font-semibold underline opacity-80 hover:opacity-100"
                      >
                        {showTranscript ? 'Hide transcript' : 'Transcript'}
                      </button>
                      {showTranscript ? (
                        <p className="mt-0.5 rounded bg-black/10 px-2 py-1 text-[11px] italic">
                          {message.attachment.transcript}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {message.type === 'poll' && message.poll ? (
                <PollCard
                  poll={message.poll}
                  meId={meId}
                  isOwn={isOwn}
                  onVote={(optId) => onVotePoll?.(message.id, optId)}
                />
              ) : null}

              {message.type === 'checklist' && message.checklist ? (
                <ChecklistCard
                  conversationId={message.conversationId}
                  messageId={message.id}
                  checklist={message.checklist}
                  isOwn={isOwn}
                />
              ) : null}

              {message.encryptedPayload ? (
                <span className="inline-flex items-start gap-1.5">
                  <Lock className="mt-0.5 size-3 shrink-0 text-emerald-400" aria-hidden="true" />
                  {decryptError ? (
                    <span className="text-xs italic opacity-75">
                      Encrypted message (sent for a different device key)
                    </span>
                  ) : decryptedText !== null ? (
                    <RichText text={decryptedText} isOwn={isOwn} />
                  ) : (
                    <span className="text-xs italic opacity-75">Decrypting…</span>
                  )}
                </span>
              ) : message.text ? (
                <>
                  <span>
                    <RichText text={message.text} isOwn={isOwn} />
                  </span>
                  {message.type === 'text' && !message.ephemeral && !disableLinkPreviews ? (
                    <LinkPreviewCard text={message.text} isOwn={isOwn} />
                  ) : null}
                </>
              ) : null}

              {translatedText ? (
                <div
                  className={cn(
                    'mt-1.5 rounded-lg border px-2 py-1 text-xs',
                    isOwn
                      ? 'border-white/20 bg-black/15 text-white/95'
                      : 'border-emerald-500/30 bg-emerald-500/10 text-foreground',
                  )}
                >
                  <span className="mr-1 inline-flex items-center gap-0.5 text-[10px] font-semibold uppercase opacity-75">
                    <Languages className="size-2.5" aria-hidden="true" />
                    {LIVE_DUB_LANGUAGES.find((l) => l.code === translatedLang)?.label ?? translatedLang}
                  </span>
                  <span>{translatedText}</span>
                </div>
              ) : translating ? (
                <p className="mt-1 text-[10px] opacity-65">Translating…</p>
              ) : null}

              {scamResult ? (
                <div className="mt-2 space-y-1.5 rounded-lg border border-rose-500/50 bg-rose-500/15 p-2 text-xs text-rose-950 dark:text-rose-100">
                  <p className="flex items-center gap-1 font-semibold">
                    <ShieldAlert className="size-3.5 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                    {scamResult.headline} ({scamResult.score}/100)
                  </p>
                  <p className="text-[11px] opacity-90">{scamResult.advice}</p>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={guardianAlerting}
                      onClick={() => {
                        if (!scamResult.category) return;
                        setGuardianAlerting(true);
                        void apiFetch<{ guardianNotified: boolean; guardianName: string | null }>(
                          '/api/safety/scam-alert',
                          {
                            method: 'POST',
                            body: JSON.stringify({
                              source: 'message',
                              category: scamResult.category,
                              score: scamResult.score,
                              signals: scamResult.signals,
                              excerpt: translatableSource.slice(0, 180),
                              suspectUserId: message.senderId ?? undefined,
                              conversationId: message.conversationId,
                            }),
                          },
                        )
                          .then((res) =>
                            toast.success(
                              res.guardianNotified
                                ? `Alerted Family Guardian (${res.guardianName ?? 'guardian'})`
                                : 'Logged scam alert — set a Family Guardian in Settings > Security',
                            ),
                          )
                          .catch(() => toast.error('Could not send scam alert'))
                          .finally(() => setGuardianAlerting(false));
                      }}
                      className="rounded bg-rose-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                    >
                      {guardianAlerting ? 'Alerting…' : 'Alert Guardian'}
                    </button>
                    {onReport ? (
                      <button
                        type="button"
                        onClick={() => onReport(message)}
                        className="rounded border border-rose-500/50 px-2 py-0.5 text-[10px] font-semibold hover:bg-rose-500/20"
                      >
                        Report scam
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          )}

          <div
            className={cn(
              'mt-0.5 flex items-center justify-end gap-1 text-[0.6875rem] leading-none tabular-nums select-none',
              isOwn ? 'text-bubble-out-foreground/70' : 'text-muted-foreground',
            )}
          >
            {message.silent ? (
              <span title="Sent silently" aria-label="Silent">
                <BellOff className="size-3" aria-hidden="true" />
              </span>
            ) : null}
            {message.editedAt && !isDeleted ? (
              <span
                title={
                  message.revisions && message.revisions.length > 0
                    ? `Previous: ${message.revisions.map((r) => r.text).join(' | ')}`
                    : 'Edited'
                }
                className="cursor-help underline decoration-dotted underline-offset-2"
              >
                edited
              </span>
            ) : null}
            <time dateTime={message.createdAt}>{timeLabel}</time>
            {isOwn && status && !isDeleted ? <StatusTicks status={status} variant="bubble" /> : null}
          </div>
        </div>

        {showActions ? (
          <div
            className={cn(
              'flex shrink-0 items-center gap-0.5 rounded-full border border-border bg-card/95 px-1 py-0.5 shadow-sm transition-opacity md:pointer-events-auto md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100',
              mobileActionsOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0',
            )}
          >
            {onReply ? (
              <button
                type="button"
                onClick={() => onReply(message)}
                aria-label="Reply"
                title="Reply"
                className="rounded-full p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <Reply className="size-3.5" aria-hidden="true" />
              </button>
            ) : null}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Message actions"
                  className="rounded-full p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <MoreHorizontal className="size-3.5" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align={isOwn ? 'end' : 'start'} className="w-48">
                {onReact ? (
                  <div className="flex items-center justify-between px-2 py-1">
                    {QUICK_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => onReact(message.id, emoji)}
                        className="rounded-md px-1 py-0.5 text-base hover:bg-accent"
                        aria-label={`React ${emoji}`}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                ) : null}
                {message.text || decryptedText ? (
                  <DropdownMenuItem
                    onSelect={() => {
                      const copyVal = decryptedText ?? message.text;
                      void navigator.clipboard
                        ?.writeText(copyVal)
                        .then(() => toast.success('Copied'))
                        .catch(() => toast.error('Could not copy'));
                    }}
                  >
                    <Copy className="size-4" aria-hidden="true" />
                    Copy text
                  </DropdownMenuItem>
                ) : null}
                {isGroup && !isOwn && message.senderId && onReplyPrivately ? (
                  <DropdownMenuItem onSelect={() => onReplyPrivately(message)}>
                    <Reply className="size-4" aria-hidden="true" />
                    Reply privately
                  </DropdownMenuItem>
                ) : null}
                {translatableSource ? (
                  <DropdownMenuItem
                    onSelect={() => {
                      const target = autoTranslateLang !== 'off' ? autoTranslateLang : 'en';
                      setTranslating(true);
                      void translateText(translatableSource, target)
                        .then((res) => {
                          setTranslatedText(res.result);
                          setTranslatedLang(target);
                          if (res.unavailable) toast.info('Translation service busy — showing original');
                        })
                        .finally(() => setTranslating(false));
                    }}
                  >
                    <Languages className="size-4" aria-hidden="true" />
                    Translate message
                  </DropdownMenuItem>
                ) : null}
                {onForward && !message.ephemeral && !message.encryptedPayload && !message.viewOnce && !message.vault ? (
                  <DropdownMenuItem onSelect={() => onForward(message)}>
                    <Forward className="size-4" aria-hidden="true" />
                    Forward
                  </DropdownMenuItem>
                ) : null}
                {onToggleStar ? (
                  <DropdownMenuItem
                    onSelect={() => onToggleStar(message.id, !message.starredByMe)}
                  >
                    <Star className={cn('size-4', message.starredByMe && 'fill-amber-400 text-amber-500')} aria-hidden="true" />
                    {message.starredByMe ? 'Unstar' : 'Star message'}
                  </DropdownMenuItem>
                ) : null}
                {onPin ? (
                  <DropdownMenuItem onSelect={() => onPin(message.id)}>
                    <Pin className="size-4" aria-hidden="true" />
                    Pin message
                  </DropdownMenuItem>
                ) : null}
                {onRemind ? (
                  <DropdownMenuItem onSelect={() => onRemind(message)}>
                    <AlarmClock className="size-4" aria-hidden="true" />
                    Remind me
                  </DropdownMenuItem>
                ) : null}
                {canEdit && onEdit ? (
                  <DropdownMenuItem onSelect={() => onEdit(message)}>
                    <Pencil className="size-4" aria-hidden="true" />
                    Edit
                  </DropdownMenuItem>
                ) : null}
                {!isOwn && onReport ? (
                  <DropdownMenuItem onSelect={() => onReport(message)}>
                    <Flag className="size-4" aria-hidden="true" />
                    Report
                  </DropdownMenuItem>
                ) : null}
                {onDeleteForMe ? (
                  <DropdownMenuItem
                    onSelect={() => onDeleteForMe(message.id)}
                    className="text-danger focus:text-danger"
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                    Delete for me
                  </DropdownMenuItem>
                ) : null}
                {isOwn && onDelete ? (
                  <DropdownMenuItem
                    onSelect={() => onDelete(message.id)}
                    className="text-danger focus:text-danger"
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                    Unsend for everyone
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : null}
      </div>

      {!isDeleted && message.inlineButtons && message.inlineButtons.length > 0 ? (
        <div className="mt-1 space-y-1">
          {message.inlineButtons.map((row, rIdx) => (
            <div key={rIdx} className="flex flex-wrap gap-1">
              {row.map((btn, bIdx) =>
                btn.url && /^https?:\/\//i.test(btn.url) ? (
                  <a
                    key={bIdx}
                    href={btn.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium text-primary hover:bg-accent"
                  >
                    {btn.text}
                  </a>
                ) : (
                  <button
                    key={bIdx}
                    type="button"
                    onClick={() => {
                      if (!btn.callbackData) return;
                      void apiFetch('/api/bots/callback', {
                        method: 'POST',
                        body: JSON.stringify({
                          conversationId: message.conversationId,
                          messageId: message.id,
                          callbackData: btn.callbackData,
                        }),
                      })
                        .then(() => toast.success(`Sent "${btn.text}"`))
                        .catch(() => toast.error('Action failed'));
                    }}
                    className="rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium text-primary hover:bg-accent"
                  >
                    {btn.text}
                  </button>
                ),
              )}
            </div>
          ))}
        </div>
      ) : null}

      {!isDeleted && message.reactions && message.reactions.length > 0 ? (
        <div className={cn('mt-0.5 flex flex-wrap gap-1 px-1', isOwn ? 'justify-end' : 'justify-start')}>
          {message.reactions.map((r) => {
            const active = r.userIds.includes(meId);
            return (
              <button
                key={r.emoji}
                type="button"
                aria-label={`${r.emoji} reaction, ${r.userIds.length}`}
                aria-pressed={active}
                title={active ? 'Tap to remove reaction' : 'Tap to echo +1 reaction'}
                onClick={() => onReact?.(message.id, r.emoji)}
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[0.7rem] leading-none shadow-2xs transition-colors',
                  active
                    ? 'border-primary/60 bg-primary/15 text-foreground'
                    : 'border-border bg-card text-muted-foreground hover:bg-accent',
                )}
              >
                <span>{r.emoji}</span>
                <span className="tabular-nums">{r.userIds.length}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {isOwn && message.failed && onRetry ? (
        <button
          type="button"
          onClick={() => onRetry(message.clientId)}
          className="mt-1 inline-flex min-h-8 items-center gap-1.5 rounded-full border border-danger-border bg-danger-bg px-2.5 py-1 text-xs font-medium text-danger transition-colors hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <RotateCcw className="size-3" aria-hidden="true" />
          Retry
        </button>
      ) : null}
    </div>
  );
}
