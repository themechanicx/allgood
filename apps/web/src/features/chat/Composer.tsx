'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import type {
  ContactCardDTO,
  ConversationDTO,
  MessageDTO,
  PollInput,
  PublicUser,
  SendMessageInput,
  StickerDTO,
} from '@chat/shared';
import {
  BarChart3,
  BellOff,
  Calendar,
  CalendarClock,
  CheckSquare,
  Contact,
  Flame,
  Lock,
  MapPin,
  Mic,
  Paperclip,
  Pause,
  Play,
  Plus,
  ScanLine,
  Send,
  ShieldBan,
  Smile,
  Speech,
  Square,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { apiFetch } from '@/lib/api';
import { clearDraft, loadDraft, saveDraft } from '@/lib/offlineDb';
import { getSocket } from '@/lib/socket';
import { cn } from '@/lib/utils';
import { useAuth } from '@/stores/auth';
import { ChatAvatar } from './ChatAvatar';
import { CreatePollDialog } from './CreatePollDialog';
import { DocumentScannerDialog } from './DocumentScannerDialog';
import { MediaEditorDialog } from './MediaEditorDialog';
import { ScheduleMessageDialog } from './ScheduleMessageDialog';
import { StickerPickerDialog } from './StickerPicker';
import { VideoNoteRecorderDialog } from './VideoNoteRecorderDialog';
import { uploadFile } from './upload';

const TYPING_THROTTLE_MS = 3000;
const TYPING_IDLE_MS = 2500;
const MAX_TEXTAREA_HEIGHT_PX = 140;

interface ComposerProps {
  conversationId: string;
  disabled?: boolean;
  blockedByMe?: boolean;
  blockedByOther?: boolean;
  contacts?: ContactCardDTO[];
  groupMembers?: PublicUser[];
  conversations?: ConversationDTO[];
  onUnblock?: () => void;
  replyTo?: MessageDTO | null;
  editingMessage?: MessageDTO | null;
  onCancelReply?: () => void;
  onCancelEdit?: () => void;
  onSaveEdit?: (messageId: string, text: string) => void;
  onSend: (
    text: string,
    opts?: { replyToId?: string; ephemeralTtlSec?: 30 | 300; silent?: boolean },
  ) => boolean;
  onSendRich?: (
    input: Omit<SendMessageInput, 'conversationId' | 'clientId'>,
    previewUrl?: string,
  ) => boolean;
}

export function Composer({
  conversationId,
  disabled = false,
  blockedByMe = false,
  blockedByOther = false,
  contacts = [],
  groupMembers = [],
  onUnblock,
  replyTo = null,
  editingMessage = null,
  onCancelReply,
  onCancelEdit,
  onSaveEdit,
  onSend,
  onSendRich,
}: ComposerProps) {
  const meId = useAuth((s) => s.user?.id ?? '');
  const [value, setValue] = useState('');
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [whisperTtl, setWhisperTtl] = useState<30 | 300 | null>(null);
  const [silent, setSilent] = useState(false);
  const [viewOnce, setViewOnce] = useState(false);
  const [pollOpen, setPollOpen] = useState(false);
  const [checklistOpen, setChecklistOpen] = useState(false);
  const [checklistTitle, setChecklistTitle] = useState('');
  const [checklistItemsRaw, setChecklistItemsRaw] = useState('');
  const [dictating, setDictating] = useState(false);
  const [dictateLang, setDictateLang] = useState<'en-IN' | 'hi-IN'>('en-IN');
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [stickerOpen, setStickerOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [eventOpen, setEventOpen] = useState(false);
  const [eventTitle, setEventTitle] = useState('');
  const [eventStartsAt, setEventStartsAt] = useState('');
  const [eventEndsAt, setEventEndsAt] = useState('');
  const [eventAllowGuests, setEventAllowGuests] = useState(false);
  const [eventLocation, setEventLocation] = useState('');
  const [liveLocOpen, setLiveLocOpen] = useState(false);
  const [pendingEditImage, setPendingEditImage] = useState<File | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [videoNoteOpen, setVideoNoteOpen] = useState(false);
  const [vaultDialogOpen, setVaultDialogOpen] = useState(false);
  const [vaultArmed, setVaultArmed] = useState(false);
  const [vaultSpotlight, setVaultSpotlight] = useState(true);
  const [vaultWatermark, setVaultWatermark] = useState(true);
  const [vaultLockOnCapture, setVaultLockOnCapture] = useState(true);
  const [vaultMaxViews, setVaultMaxViews] = useState<number | null>(2);
  const [vaultTtlMinutes, setVaultTtlMinutes] = useState<number | null>(60);
  const [recordPaused, setRecordPaused] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const voiceTranscriptRef = useRef('');
  const voiceRecogRef = useRef<{ stop: () => void } | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastTypingEmitRef = useRef<number>(0);
  const isTypingRef = useRef(false);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordTypingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordStartRef = useRef<number>(0);
  const viewOnceRef = useRef(false);

  useEffect(() => {
    viewOnceRef.current = viewOnce;
  }, [viewOnce]);

  const mirrorDraftLocal = useCallback(
    (nextText: string) => {
      if (typeof window === 'undefined') return;
      const key = `relay:draft:${conversationId}`;
      try {
        if (nextText.trim()) window.localStorage.setItem(key, nextText);
        else window.localStorage.removeItem(key);
      } catch {
        // Ignore storage quota errors.
      }
    },
    [conversationId],
  );

  const emitStopTyping = useCallback(() => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (isTypingRef.current) {
      isTypingRef.current = false;
      lastTypingEmitRef.current = 0;
      const socket = getSocket();
      if (socket.connected) {
        socket.emit('typing', { conversationId, isTyping: false });
      }
    }
  }, [conversationId]);

  const scheduleTypingPing = useCallback(
    (nextText: string) => {
      if (!nextText.trim()) {
        emitStopTyping();
        return;
      }

      const now = Date.now();
      if (!isTypingRef.current || now - lastTypingEmitRef.current >= TYPING_THROTTLE_MS) {
        isTypingRef.current = true;
        lastTypingEmitRef.current = now;
        const socket = getSocket();
        if (socket.connected) {
          socket.emit('typing', { conversationId, isTyping: true });
        }
      }

      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      idleTimerRef.current = setTimeout(() => {
        idleTimerRef.current = null;
        if (isTypingRef.current) {
          isTypingRef.current = false;
          lastTypingEmitRef.current = 0;
          const socket = getSocket();
          if (socket.connected) {
            socket.emit('typing', { conversationId, isTyping: false });
          }
        }
      }, TYPING_IDLE_MS);
    },
    [conversationId, emitStopTyping],
  );

  useEffect(() => {
    return () => {
      emitStopTyping();
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      if (recordTypingTimerRef.current) clearInterval(recordTypingTimerRef.current);
      recorderRef.current?.stream.getTracks().forEach((t) => t.stop());
    };
  }, [emitStopTyping]);

  useEffect(() => {
    let active = true;
    setValue('');
    setWhisperTtl(null);
    setSilent(false);
    setViewOnce(false);
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setDictating(false);
    void loadDraft(conversationId).then((draft) => {
      if (active && draft) {
        setValue(draft);
      }
    });
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (recordTypingTimerRef.current) {
      clearInterval(recordTypingTimerRef.current);
      recordTypingTimerRef.current = null;
    }
    setMentionQuery(null);
    if (recorderRef.current) {
      const rec = recorderRef.current;
      recorderRef.current = null;
      rec.onstop = () => rec.stream.getTracks().forEach((t) => t.stop());
      if (rec.state !== 'inactive') rec.stop();
    }
    setIsRecording(false);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    return () => {
      active = false;
    };
  }, [conversationId]);

  useEffect(() => {
    if (editingMessage) {
      setValue(editingMessage.text);
      textareaRef.current?.focus();
    }
  }, [editingMessage]);

  useEffect(() => {
    if (disabled) emitStopTyping();
  }, [disabled, emitStopTyping]);

  const adjustHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT_PX)}px`;
  }, []);

  const handleUploadAndSend = async (
    file: File,
    kind: 'attachment' | 'voice' = 'attachment',
    durationSec?: number,
    extra?: { caption?: string; isVideoNote?: boolean; transcript?: string | null },
  ) => {
    if (!onSendRich) return;
    setUploadPct(0);
    try {
      const uploaded = await uploadFile(file, kind, setUploadPct, durationSec);
      const isImage = uploaded.mime.startsWith('image/');
      const isVideo = uploaded.mime.startsWith('video/');
      const msgType = kind === 'voice' ? 'audio' : isImage ? 'image' : isVideo ? 'video' : 'file';
      const allowVault =
        vaultArmed && (msgType === 'image' || msgType === 'file' || msgType === 'video');
      const allowViewOnce =
        !allowVault &&
        (viewOnce || (kind === 'voice' && viewOnceRef.current)) &&
        (msgType === 'image' || msgType === 'video' || msgType === 'audio');
      const sent = onSendRich(
        {
          type: msgType,
          text: extra?.caption ?? '',
          attachment: {
            key: uploaded.key,
            name: uploaded.name,
            size: uploaded.size,
            mime: uploaded.mime,
            durationSec: uploaded.durationSec,
            ...(extra?.isVideoNote ? { isVideoNote: true } : {}),
            ...(extra?.transcript ? { transcript: extra.transcript.slice(0, 2000) } : {}),
          },
          replyToId: replyTo?.id,
          ephemeralTtlSec: whisperTtl ?? undefined,
          silent: silent || undefined,
          viewOnce: allowViewOnce || undefined,
          ...(allowVault
            ? {
                vault: {
                  spotlightMode: vaultSpotlight,
                  watermark: vaultWatermark,
                  lockOnCapture: vaultLockOnCapture,
                  maxViews: vaultMaxViews,
                  ttlMinutes: vaultTtlMinutes,
                },
              }
            : {}),
        },
        allowVault ? '' : uploaded.url,
      );
      if (sent) {
        onCancelReply?.();
        setWhisperTtl(null);
        setSilent(false);
        setViewOnce(false);
        setVaultArmed(false);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploadPct(null);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.type.startsWith('image/') && file.type !== 'image/gif' && !viewOnce && !vaultArmed) {
      setPendingEditImage(file);
      return;
    }
    void handleUploadAndSend(file, 'attachment');
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const item = Array.from(e.clipboardData.items).find((it) => it.kind === 'file');
    if (!item) return;
    const file = item.getAsFile();
    if (file) {
      e.preventDefault();
      void handleUploadAndSend(file, 'attachment');
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleUploadAndSend(file, 'attachment');
  };

  const startRecording = async () => {
    if (recorderRef.current || isRecording) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast.error('Voice recording is not supported in this browser');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : '';
      const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorderRef.current = recorder;
      recordStartRef.current = Date.now();
      voiceTranscriptRef.current = '';
      setRecordPaused(false);
      setRecordSec(0);
      setIsRecording(true);
      try {
        const win = window as unknown as {
          SpeechRecognition?: new () => {
            lang: string;
            continuous: boolean;
            interimResults: boolean;
            onresult: ((ev: { resultIndex?: number; results: ArrayLike<{ isFinal?: boolean; 0: { transcript: string } }> }) => void) | null;
            start: () => void;
            stop: () => void;
          };
          webkitSpeechRecognition?: new () => {
            lang: string;
            continuous: boolean;
            interimResults: boolean;
            onresult: ((ev: { resultIndex?: number; results: ArrayLike<{ isFinal?: boolean; 0: { transcript: string } }> }) => void) | null;
            start: () => void;
            stop: () => void;
          };
        };
        const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
        if (SR) {
          const sr = new SR();
          sr.lang = dictateLang;
          sr.continuous = true;
          sr.interimResults = false;
          sr.onresult = (ev) => {
            for (let i = ev.resultIndex ?? 0; i < ev.results.length; i += 1) {
              const txt = ev.results[i]?.[0]?.transcript?.trim();
              if (txt) voiceTranscriptRef.current = `${voiceTranscriptRef.current} ${txt}`.trim();
            }
          };
          sr.start();
          voiceRecogRef.current = sr;
        }
      } catch {
        // Optional browser speech transcription; ignore if unavailable.
      }
      const emitRecording = () => {
        const socket = getSocket();
        if (socket.connected) {
          socket.emit('typing', { conversationId, isTyping: true, mode: 'recording' });
        }
      };
      emitRecording();
      recordTypingTimerRef.current = setInterval(emitRecording, TYPING_THROTTLE_MS);
      recordTimerRef.current = setInterval(() => {
        if (recorderRef.current?.state === 'recording') {
          setRecordSec((s) => s + 1);
        }
      }, 1000);
      recorder.start();
    } catch (err) {
      const name =
        typeof err === 'object' && err !== null && 'name' in err
          ? String((err as { name?: unknown }).name ?? '')
          : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        toast.error('Microphone blocked — allow mic permission in browser settings (lock icon in address bar)');
      } else if (name === 'NotFoundError') {
        toast.error('No microphone detected on this device');
      } else if (name === 'NotReadableError') {
        toast.error('Microphone is busy in another app');
      } else {
        toast.error('Could not access microphone');
      }
    }
  };

  const stopRecording = (send: boolean) => {
    const recorder = recorderRef.current;
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (recordTypingTimerRef.current) {
      clearInterval(recordTypingTimerRef.current);
      recordTypingTimerRef.current = null;
    }
    const socket = getSocket();
    if (socket.connected) {
      socket.emit('typing', { conversationId, isTyping: false });
    }
    setIsRecording(false);
    setRecordPaused(false);
    try {
      voiceRecogRef.current?.stop();
    } catch {
      // Ignore stop errors.
    }
    voiceRecogRef.current = null;
    const capturedTranscript = voiceTranscriptRef.current.trim() || null;
    voiceTranscriptRef.current = '';
    if (!recorder) return;

    const elapsedSec = Math.max(1, recordSec || Math.round((Date.now() - recordStartRef.current) / 1000));
    recorder.onstop = () => {
      recorder.stream.getTracks().forEach((t) => t.stop());
      if (send && chunksRef.current.length > 0) {
        const baseMime = (recorder.mimeType || (MediaRecorder.isTypeSupported('audio/mp4') && !MediaRecorder.isTypeSupported('audio/webm') ? 'audio/mp4' : 'audio/webm')).split(';')[0]!;
        const normalizedMime = baseMime === 'audio/x-m4a' || baseMime === 'audio/mp4a-latm' ? 'audio/mp4' : baseMime;
        const ext = normalizedMime.includes('ogg') ? 'ogg' : normalizedMime.includes('mp4') ? 'm4a' : normalizedMime.includes('aac') ? 'aac' : 'webm';
        const blob = new Blob(chunksRef.current, { type: normalizedMime });
        const file = new File([blob], `voice-${Date.now()}.${ext}`, { type: normalizedMime });
        void handleUploadAndSend(file, 'voice', elapsedSec, { transcript: capturedTranscript });
      }
      chunksRef.current = [];
    };
    recorder.stop();
    recorderRef.current = null;
  };

  const handleCreatePoll = (poll: PollInput) => {
    if (!onSendRich) return;
    onSendRich({
      type: 'poll',
      text: '',
      poll,
      replyToId: replyTo?.id,
      silent: silent || undefined,
    });
    onCancelReply?.();
    setSilent(false);
  };

  const handleSendChecklist = () => {
    if (!onSendRich) return;
    const items = checklistItemsRaw
      .split('\n')
      .map((s) => s.trim().slice(0, 140))
      .filter(Boolean)
      .slice(0, 30);
    if (!checklistTitle.trim() || items.length === 0) return;
    onSendRich({
      type: 'checklist',
      text: '',
      checklist: {
        title: checklistTitle.trim(),
        items,
      },
      replyToId: replyTo?.id,
      silent: silent || undefined,
    });
    setChecklistTitle('');
    setChecklistItemsRaw('');
    setChecklistOpen(false);
    onCancelReply?.();
    setSilent(false);
  };

  const toggleDictation = () => {
    if (dictating) {
      recognitionRef.current?.stop();
      recognitionRef.current = null;
      setDictating(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: { resultIndex?: number; results: ArrayLike<{ isFinal?: boolean; 0: { transcript: string } }> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        continuous: boolean;
        interimResults: boolean;
        onresult: ((ev: { resultIndex?: number; results: ArrayLike<{ isFinal?: boolean; 0: { transcript: string } }> }) => void) | null;
        onerror: (() => void) | null;
        onend: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const Rec = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Rec) {
      toast.error('Voice dictation is not supported in this browser');
      return;
    }
    const rec = new Rec();
    rec.lang = dictateLang;
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (ev) => {
      let chunk = '';
      const startIdx = ev.resultIndex ?? 0;
      for (let i = startIdx; i < ev.results.length; i += 1) {
        const res = ev.results[i];
        if (res?.isFinal !== false && res?.[0]?.transcript) {
          chunk += `${res[0].transcript} `;
        }
      }
      if (chunk.trim()) {
        setValue((prev) => `${prev ? `${prev.trim()} ` : ''}${chunk.trim()}`);
      }
    };
    rec.onerror = () => {
      setDictating(false);
      toast.error('Voice dictation stopped');
    };
    rec.onend = () => setDictating(false);
    recognitionRef.current = rec;
    setDictating(true);
    try {
      rec.start();
    } catch {
      setDictating(false);
      recognitionRef.current = null;
      toast.error('Could not start voice dictation');
    }
  };

  const handleSchedule = async (input: { text: string; scheduledFor: string; silent: boolean }) => {
    await apiFetch(`/api/conversations/${encodeURIComponent(conversationId)}/scheduled`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
    setValue('');
    mirrorDraftLocal('');
    void clearDraft(conversationId);
    setSilent(false);
    toast.success('Message scheduled');
  };

  const handleSendLocation = (liveMinutes?: 15 | 60) => {
    if (!onSendRich) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      toast.error('Location is not available in this browser');
      return;
    }
    toast.info('Getting current location…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onSendRich({
          type: 'location',
          text: '',
          location: {
            latitude: Number(pos.coords.latitude.toFixed(6)),
            longitude: Number(pos.coords.longitude.toFixed(6)),
            label: liveMinutes ? `Live location (${liveMinutes}m)` : 'Shared location',
            ...(liveMinutes ? { liveMinutes } : {}),
          },
          replyToId: replyTo?.id,
          silent: silent || undefined,
        });
        onCancelReply?.();
        setSilent(false);
        setLiveLocOpen(false);
      },
      (err) => {
        if (err.code === 1) toast.error('Location permission denied');
        else if (err.code === 2) toast.error('Location unavailable — turn on GPS and retry');
        else toast.error('Location request timed out — please try again');
      },
      { timeout: 10_000 },
    );
  };

  const handleSendEvent = () => {
    if (!onSendRich || !eventTitle.trim() || !eventStartsAt) return;
    const parsedDate = new Date(eventStartsAt);
    if (Number.isNaN(parsedDate.getTime())) {
      toast.error('Enter a valid event date and time');
      return;
    }
    const parsedEnd = eventEndsAt ? new Date(eventEndsAt) : null;
    onSendRich({
      type: 'event',
      text: '',
      event: {
        title: eventTitle.trim(),
        startsAt: parsedDate.toISOString(),
        endsAt: parsedEnd && !Number.isNaN(parsedEnd.getTime()) ? parsedEnd.toISOString() : null,
        allowGuests: eventAllowGuests,
        location: eventLocation.trim() || null,
      },
      replyToId: replyTo?.id,
      silent: silent || undefined,
    });
    setEventTitle('');
    setEventStartsAt('');
    setEventEndsAt('');
    setEventAllowGuests(false);
    setEventLocation('');
    setEventOpen(false);
    onCancelReply?.();
    setSilent(false);
  };

  const handleSendSticker = (sticker: StickerDTO) => {
    if (!onSendRich) return;
    onSendRich({
      type: 'sticker',
      text: '',
      sticker,
      replyToId: replyTo?.id,
      silent: silent || undefined,
    });
    onCancelReply?.();
    setSilent(false);
  };

  const handleSendContact = (contact: ContactCardDTO) => {
    if (!onSendRich) return;
    onSendRich({
      type: 'contact',
      text: '',
      contactCard: contact,
      replyToId: replyTo?.id,
      silent: silent || undefined,
    });
    onCancelReply?.();
    setSilent(false);
    setContactOpen(false);
  };

  const handleChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
    if (disabled) return;
    const next = e.target.value;
    setValue(next);
    adjustHeight();
    if (groupMembers.length > 0) {
      const cursor = e.target.selectionStart ?? next.length;
      const before = next.slice(0, cursor);
      const m = /(?:^|\s)@([^\s@]{0,24})$/.exec(before);
      setMentionQuery(m ? (m[1] ?? '').toLowerCase() : null);
    } else {
      setMentionQuery(null);
    }
    if (!editingMessage) {
      mirrorDraftLocal(next);
      void saveDraft(conversationId, next);
      scheduleTypingPing(next);
    }
  };

  const insertMention = (member: PublicUser) => {
    const el = textareaRef.current;
    const cursor = el?.selectionStart ?? value.length;
    const before = value.slice(0, cursor);
    const after = value.slice(cursor);
    const replaced = before.replace(/@([^\s@]{0,24})$/, `@${member.name} `);
    const next = `${replaced}${after}`;
    setValue(next);
    setMentionQuery(null);
    if (!editingMessage) {
      mirrorDraftLocal(next);
      void saveDraft(conversationId, next);
    }
    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(replaced.length, replaced.length);
      }
    });
  };

  const handleSubmit = () => {
    if (disabled) return;
    const trimmed = value.trim();
    if (!trimmed) return;
    emitStopTyping();

    if (editingMessage && onSaveEdit) {
      onSaveEdit(editingMessage.id, trimmed);
      setValue('');
      onCancelEdit?.();
      if (textareaRef.current) textareaRef.current.style.height = 'auto';
      return;
    }

    if (
      onSend(trimmed, {
        replyToId: replyTo?.id,
        ephemeralTtlSec: whisperTtl ?? undefined,
        silent: silent || undefined,
      })
    ) {
      setValue('');
      setMentionQuery(null);
      mirrorDraftLocal('');
      void clearDraft(conversationId);
      onCancelReply?.();
      setWhisperTtl(null);
      setSilent(false);
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
        textareaRef.current.focus();
      }
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (disabled) return;
    if (e.key === 'Escape') {
      if (mentionQuery !== null) setMentionQuery(null);
      else if (editingMessage) onCancelEdit?.();
      else if (replyTo) onCancelReply?.();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const hasText = value.trim().length > 0;
  const showContextBar = Boolean(
    replyTo || editingMessage || whisperTtl || silent || viewOnce || dictating || uploadPct !== null,
  );

  if (blockedByMe || blockedByOther) {
    return (
      <div className="shrink-0 border-t border-border bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-3xl items-center justify-center gap-3 text-xs text-muted-foreground">
          <ShieldBan className="size-4 shrink-0 text-danger" aria-hidden="true" />
          <span>
            {blockedByMe
              ? 'You blocked this user. Unblock to send messages or call.'
              : 'You cannot send messages to this user.'}
          </span>
          {blockedByMe && onUnblock ? (
            <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={onUnblock}>
              Unblock
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
      className={cn(
        'shrink-0 border-t border-border/50 bg-card/90 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-xs sm:px-6',
        isDragging && 'ring-2 ring-inset ring-primary/60',
      )}
    >
      <div className="mx-auto w-full max-w-3xl">
        {showContextBar ? (
          <div className="mb-1.5 flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card px-3 py-1.5 text-xs">
            {editingMessage ? (
              <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                <span className="truncate text-primary font-medium">
                  Editing message
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onCancelEdit?.();
                    setValue('');
                  }}
                  aria-label="Cancel edit"
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : replyTo ? (
              <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                <span className="truncate text-muted-foreground">
                  Replying to:{' '}
                  <span className="text-foreground">
                    {replyTo.ephemeral
                      ? 'Whisper message'
                      : replyTo.text || replyTo.attachment?.name || replyTo.poll?.question || 'Message'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => onCancelReply?.()}
                  aria-label="Cancel reply"
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : null}

            {whisperTtl ? (
              <button
                type="button"
                onClick={() => setWhisperTtl(null)}
                className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 font-medium text-amber-700 dark:text-amber-300"
              >
                <Flame className="size-3" aria-hidden="true" />
                Whisper {whisperTtl === 30 ? '30s' : '5m'}
                <X className="size-3" aria-hidden="true" />
              </button>
            ) : null}

            {silent ? (
              <button
                type="button"
                onClick={() => setSilent(false)}
                className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 font-medium text-foreground"
              >
                <BellOff className="size-3" aria-hidden="true" />
                Silent
                <X className="size-3" aria-hidden="true" />
              </button>
            ) : null}

            {viewOnce ? (
              <button
                type="button"
                onClick={() => setViewOnce(false)}
                className="inline-flex items-center gap-1 rounded-full bg-[#E8F5EC] px-2 py-0.5 font-semibold text-[#075E54] dark:bg-[#14332a] dark:text-[#25D366]"
              >
                <span>1× View once</span>
                <X className="size-3" aria-hidden="true" />
              </button>
            ) : null}

            {dictating ? (
              <div className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/15 px-2 py-0.5 font-medium text-rose-700 dark:text-rose-300">
                <span className="size-2 animate-pulse rounded-full bg-rose-500" aria-hidden="true" />
                <span>Listening ({dictateLang === 'hi-IN' ? 'HI' : 'EN'})</span>
                <button
                  type="button"
                  onClick={() => setDictateLang((l) => (l === 'en-IN' ? 'hi-IN' : 'en-IN'))}
                  className="underline"
                >
                  Switch
                </button>
                <button type="button" onClick={toggleDictation} aria-label="Stop dictation">
                  <X className="size-3" aria-hidden="true" />
                </button>
              </div>
            ) : null}

            {uploadPct !== null ? (
              <span className="font-medium text-primary tabular-nums">
                Uploading {uploadPct}%…
              </span>
            ) : null}
          </div>
        ) : null}

        <input
          id="chat-attachment-input"
          name="attachment"
          aria-label="Upload photo or file"
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={handleFileChange}
          accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime,audio/*,application/pdf,text/plain,.doc,.docx,.xls,.xlsx,.zip"
        />

        {mentionQuery !== null && groupMembers.length > 0 ? (
          (() => {
            const matches = groupMembers
              .filter(
                (m) =>
                  m.id !== meId &&
                  (m.name.toLowerCase().includes(mentionQuery) ||
                    (m.username ?? '').toLowerCase().includes(mentionQuery)),
              )
              .slice(0, 5);
            if (matches.length === 0) return null;
            return (
              <div
                role="listbox"
                aria-label="Mention group member"
                className="mb-1.5 overflow-hidden rounded-2xl border border-border bg-card shadow-lg"
              >
                {matches.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="option"
                    aria-selected={false}
                    onMouseDown={(ev) => {
                      ev.preventDefault();
                      insertMention(m);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-accent"
                  >
                    <ChatAvatar name={m.name} seed={m.id} avatarUrl={m.avatarUrl} size="sm" />
                    <span className="truncate font-medium text-foreground">{m.name}</span>
                    {m.username ? (
                      <span className="truncate text-muted-foreground">@{m.username}</span>
                    ) : null}
                  </button>
                ))}
              </div>
            );
          })()
        ) : null}

        {isRecording ? (
          <div className="flex min-h-11 items-center justify-between gap-3 rounded-3xl border border-primary/40 bg-card px-4 py-2">
            <div className="flex items-center gap-2 text-sm text-foreground">
              <span className="size-2.5 animate-pulse rounded-full bg-red-500" aria-hidden="true" />
              <span className="font-medium tabular-nums">
                {recordPaused ? 'Paused' : 'Recording'} {Math.floor(recordSec / 60)}:{String(recordSec % 60).padStart(2, '0')}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const rec = recorderRef.current;
                  if (!rec) return;
                  if (rec.state === 'recording' && typeof rec.pause === 'function') {
                    rec.pause();
                    setRecordPaused(true);
                  } else if (rec.state === 'paused' && typeof rec.resume === 'function') {
                    rec.resume();
                    setRecordPaused(false);
                  }
                }}
                aria-label={recordPaused ? 'Resume recording' : 'Pause recording'}
                className="inline-flex size-8 items-center justify-center rounded-full border border-border text-foreground hover:bg-accent"
              >
                {recordPaused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => setViewOnce((v) => !v)}
                aria-label="Toggle view-once voice note"
                aria-pressed={viewOnce}
                className={cn(
                  'inline-flex h-8 items-center gap-1 rounded-full border px-2 text-[11px] font-semibold transition-colors',
                  viewOnce
                    ? 'border-[#25D366] bg-[#E8F5EC] text-[#075E54] dark:bg-[#14332a] dark:text-[#25D366]'
                    : 'border-border text-muted-foreground hover:text-foreground',
                )}
              >
                <Lock className="size-3" aria-hidden="true" />
                1×
              </button>
              <button
                type="button"
                onClick={() => stopRecording(false)}
                aria-label="Discard recording"
                className="inline-flex size-9 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-danger"
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => stopRecording(true)}
                aria-label="Send voice message"
                className="inline-flex size-9 items-center justify-center rounded-full bg-primary text-primary-foreground hover:bg-primary-hover"
              >
                <Square className="size-3.5 fill-current" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-end gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  disabled={disabled || uploadPct !== null}
                  aria-label="More message options"
                  className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xs transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50 dark:border dark:border-border dark:bg-card dark:text-foreground dark:hover:bg-accent"
                >
                  <Plus className="size-4.5" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-72 p-2.5">
                <DropdownMenuLabel className="px-1 pt-0.5 pb-1.5">
                  Attach &amp; Create
                </DropdownMenuLabel>
                <div className="grid grid-cols-3 gap-1.5">
                  <DropdownMenuItem
                    aria-label="Photo, video or file"
                    onSelect={() => fileInputRef.current?.click()}
                    className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-border/70 bg-muted/45 px-1.5 py-2.5 text-center text-[11px] font-medium focus:bg-accent"
                  >
                    <span className="inline-flex size-8 items-center justify-center rounded-full bg-accent text-primary">
                      <Paperclip className="size-4" aria-hidden="true" />
                    </span>
                    <span aria-hidden="true">Media</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    aria-label="Instant video note (60s)"
                    onSelect={() => setVideoNoteOpen(true)}
                    className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-border/70 bg-muted/45 px-1.5 py-2.5 text-center text-[11px] font-medium focus:bg-accent"
                  >
                    <span className="inline-flex size-8 items-center justify-center rounded-full bg-accent text-primary">
                      <Video className="size-4" aria-hidden="true" />
                    </span>
                    <span aria-hidden="true">Video Note</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    aria-label="Scan document (PDF)"
                    onSelect={() => setScannerOpen(true)}
                    className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-border/70 bg-muted/45 px-1.5 py-2.5 text-center text-[11px] font-medium focus:bg-accent"
                  >
                    <span className="inline-flex size-8 items-center justify-center rounded-full bg-accent text-primary">
                      <ScanLine className="size-4" aria-hidden="true" />
                    </span>
                    <span aria-hidden="true">Scan PDF</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    aria-label="Sticker"
                    onSelect={() => setStickerOpen(true)}
                    className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-border/70 bg-muted/45 px-1.5 py-2.5 text-center text-[11px] font-medium focus:bg-accent"
                  >
                    <span className="inline-flex size-8 items-center justify-center rounded-full bg-accent text-primary">
                      <Smile className="size-4" aria-hidden="true" />
                    </span>
                    <span aria-hidden="true">Sticker</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    aria-label="Share location"
                    onSelect={() => setLiveLocOpen(true)}
                    className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-border/70 bg-muted/45 px-1.5 py-2.5 text-center text-[11px] font-medium focus:bg-accent"
                  >
                    <span className="inline-flex size-8 items-center justify-center rounded-full bg-accent text-primary">
                      <MapPin className="size-4" aria-hidden="true" />
                    </span>
                    <span aria-hidden="true">Location</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    aria-label="Create event"
                    onSelect={() => setEventOpen(true)}
                    className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-border/70 bg-muted/45 px-1.5 py-2.5 text-center text-[11px] font-medium focus:bg-accent"
                  >
                    <span className="inline-flex size-8 items-center justify-center rounded-full bg-accent text-primary">
                      <Calendar className="size-4" aria-hidden="true" />
                    </span>
                    <span aria-hidden="true">Event</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    aria-label="Create poll"
                    onSelect={() => setPollOpen(true)}
                    className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-border/70 bg-muted/45 px-1.5 py-2.5 text-center text-[11px] font-medium focus:bg-accent"
                  >
                    <span className="inline-flex size-8 items-center justify-center rounded-full bg-accent text-primary">
                      <BarChart3 className="size-4" aria-hidden="true" />
                    </span>
                    <span aria-hidden="true">Poll</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    aria-label="Create checklist"
                    onSelect={() => setChecklistOpen(true)}
                    className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-border/70 bg-muted/45 px-1.5 py-2.5 text-center text-[11px] font-medium focus:bg-accent"
                  >
                    <span className="inline-flex size-8 items-center justify-center rounded-full bg-accent text-primary">
                      <CheckSquare className="size-4" aria-hidden="true" />
                    </span>
                    <span aria-hidden="true">Checklist</span>
                  </DropdownMenuItem>
                  {contacts.length > 0 ? (
                    <DropdownMenuItem
                      aria-label="Share contact"
                      onSelect={() => setContactOpen(true)}
                      className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-border/70 bg-muted/45 px-1.5 py-2.5 text-center text-[11px] font-medium focus:bg-accent"
                    >
                      <span className="inline-flex size-8 items-center justify-center rounded-full bg-accent text-primary">
                        <Contact className="size-4" aria-hidden="true" />
                      </span>
                      <span aria-hidden="true">Contact</span>
                    </DropdownMenuItem>
                  ) : null}
                </div>

                <DropdownMenuSeparator className="my-2.5" />
                <DropdownMenuLabel className="px-1 pt-0 pb-1.5">
                  Privacy &amp; Send Modes
                </DropdownMenuLabel>
                <div className="grid grid-cols-2 gap-1.5">
                  <DropdownMenuItem
                    aria-label="Zero-Leak Vault (Protected)"
                    onSelect={() => {
                      setViewOnce(false);
                      setVaultDialogOpen(true);
                    }}
                    className="gap-1.5 rounded-lg border border-border/70 bg-background px-2 py-1.5 text-xs font-medium text-emerald-700 focus:bg-accent dark:text-emerald-300"
                  >
                    <Lock className="size-3.5 shrink-0" aria-hidden="true" />
                    <span aria-hidden="true" className="truncate">Zero-Leak Vault</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    aria-label="View-once photo / video"
                    onSelect={() => {
                      setVaultArmed(false);
                      setViewOnce(true);
                      fileInputRef.current?.click();
                    }}
                    className="gap-1.5 rounded-lg border border-border/70 bg-background px-2 py-1.5 text-xs font-medium focus:bg-accent"
                  >
                    <span className="inline-flex size-3.5 shrink-0 items-center justify-center rounded-full border border-primary text-[9px] font-bold text-primary">
                      1
                    </span>
                    <span aria-hidden="true" className="truncate">View-once</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    aria-label="Schedule message"
                    onSelect={() => setScheduleOpen(true)}
                    className="gap-1.5 rounded-lg border border-border/70 bg-background px-2 py-1.5 text-xs font-medium focus:bg-accent"
                  >
                    <CalendarClock className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                    <span aria-hidden="true" className="truncate">Schedule</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    aria-label={dictating ? 'Stop voice dictation' : 'Voice dictation (text)'}
                    onSelect={toggleDictation}
                    className={cn(
                      'gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium focus:bg-accent',
                      dictating
                        ? 'border-primary/40 bg-accent text-primary'
                        : 'border-border/70 bg-background',
                    )}
                  >
                    <Speech className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                    <span aria-hidden="true" className="truncate">
                      {dictating ? 'Stop dictate' : 'Dictate'}
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    aria-label={
                      whisperTtl === 30 ? 'Turn off Whisper (30s)' : 'Whisper · burn in 30s'
                    }
                    onSelect={() => setWhisperTtl((v) => (v === 30 ? null : 30))}
                    className={cn(
                      'gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium focus:bg-accent',
                      whisperTtl === 30
                        ? 'border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                        : 'border-border/70 bg-background text-amber-700 dark:text-amber-400',
                    )}
                  >
                    <Flame className="size-3.5 shrink-0" aria-hidden="true" />
                    <span aria-hidden="true" className="truncate">Whisper 30s</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    aria-label={
                      whisperTtl === 300 ? 'Turn off Whisper (5m)' : 'Whisper · burn in 5m'
                    }
                    onSelect={() => setWhisperTtl((v) => (v === 300 ? null : 300))}
                    className={cn(
                      'gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium focus:bg-accent',
                      whisperTtl === 300
                        ? 'border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                        : 'border-border/70 bg-background text-amber-700 dark:text-amber-400',
                    )}
                  >
                    <Flame className="size-3.5 shrink-0" aria-hidden="true" />
                    <span aria-hidden="true" className="truncate">Whisper 5m</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    aria-label={silent ? 'Disable Silent send' : 'Silent send (no ring)'}
                    onSelect={() => setSilent((v) => !v)}
                    className={cn(
                      'col-span-2 justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-medium focus:bg-accent',
                      silent
                        ? 'border-primary/40 bg-accent text-primary'
                        : 'border-border/70 bg-background text-muted-foreground',
                    )}
                  >
                    <BellOff className="size-3.5 shrink-0" aria-hidden="true" />
                    <span aria-hidden="true">
                      {silent ? 'Silent send active' : 'Silent send (no ring)'}
                    </span>
                  </DropdownMenuItem>
                </div>
              </DropdownMenuContent>
            </DropdownMenu>

            <div
              className={cn(
                'flex min-h-10 flex-1 items-end gap-1 rounded-full border border-border bg-card py-1.5 pr-2 pl-4 shadow-xs transition-colors focus-within:border-ring/60',
                disabled && 'opacity-65',
              )}
            >
              <textarea
                id="chat-composer-input"
                name="message"
                ref={textareaRef}
                value={value}
                onChange={handleChange}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                onBlur={emitStopTyping}
                disabled={disabled}
                rows={1}
                maxLength={4000}
                placeholder={whisperTtl ? 'Whisper message…' : 'Message'}
                aria-label="Message"
                className="relay-scroll max-h-[140px] w-full resize-none bg-transparent py-1 text-base leading-6 text-foreground placeholder:text-muted-foreground focus:outline-none disabled:cursor-not-allowed sm:text-sm sm:leading-5"
              />
              <button
                type="button"
                disabled={disabled}
                onClick={() => setStickerOpen(true)}
                aria-label="Stickers"
                title="Stickers"
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
              >
                <Smile className="size-4.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={disabled || uploadPct !== null}
                onClick={() => fileInputRef.current?.click()}
                aria-label="Attach file"
                title="Attach photo, video or file"
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
              >
                <Paperclip className="size-4" aria-hidden="true" />
              </button>
            </div>

            {hasText || editingMessage ? (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={disabled || !hasText}
                aria-label={editingMessage ? 'Save edit' : 'Send message'}
                className={cn(
                  'inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xs transition-colors',
                  'hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                  'disabled:pointer-events-none disabled:opacity-45',
                )}
              >
                <Send className="size-4.5 translate-x-[-1px]" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void startRecording()}
                disabled={disabled || uploadPct !== null}
                aria-label="Record voice message"
                className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xs transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-45"
              >
                <Mic className="size-4.5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>

      <CreatePollDialog open={pollOpen} onOpenChange={setPollOpen} onSubmit={handleCreatePoll} />
      <Dialog open={vaultDialogOpen} onOpenChange={setVaultDialogOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Zero-Leak Vault</DialogTitle>
            <DialogDescription>
              Keep permanent ownership of sensitive IDs, quotes, or photos after sending.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <label className="flex items-center justify-between gap-2">
              <span>Thumb-Spotlight Peek (anti-camera blur)</span>
              <input
                type="checkbox"
                checked={vaultSpotlight}
                onChange={(e) => setVaultSpotlight(e.target.checked)}
              />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span>Dynamic forensic watermark</span>
              <input
                type="checkbox"
                checked={vaultWatermark}
                onChange={(e) => setVaultWatermark(e.target.checked)}
              />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span>Auto-lock &amp; alert on capture attempt</span>
              <input
                type="checkbox"
                checked={vaultLockOnCapture}
                onChange={(e) => setVaultLockOnCapture(e.target.checked)}
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] font-medium text-muted-foreground">Max views</span>
                <select
                  value={vaultMaxViews === null ? 'none' : String(vaultMaxViews)}
                  onChange={(e) =>
                    setVaultMaxViews(e.target.value === 'none' ? null : Number(e.target.value))
                  }
                  className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
                >
                  <option value="1">1 view</option>
                  <option value="2">2 views</option>
                  <option value="5">5 views</option>
                  <option value="none">Unlimited</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[11px] font-medium text-muted-foreground">Auto-expire</span>
                <select
                  value={vaultTtlMinutes === null ? 'none' : String(vaultTtlMinutes)}
                  onChange={(e) =>
                    setVaultTtlMinutes(e.target.value === 'none' ? null : Number(e.target.value))
                  }
                  className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
                >
                  <option value="10">10 minutes</option>
                  <option value="60">1 hour</option>
                  <option value="1440">24 hours</option>
                  <option value="none">Never</option>
                </select>
              </label>
            </div>
            <Button
              type="button"
              className="w-full"
              onClick={() => {
                setVaultArmed(true);
                setViewOnce(false);
                setVaultDialogOpen(false);
                fileInputRef.current?.click();
              }}
            >
              <Lock className="mr-1.5 size-4" aria-hidden="true" />
              Choose protected file
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={checklistOpen} onOpenChange={setChecklistOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Create checklist</DialogTitle>
            <DialogDescription>
              Share a collaborative checklist or trip planner everyone can check off.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <input
              value={checklistTitle}
              onChange={(e) => setChecklistTitle(e.target.value)}
              placeholder="Title (e.g. Goa Trip Packing)"
              maxLength={120}
              aria-label="Checklist title"
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            />
            <textarea
              value={checklistItemsRaw}
              onChange={(e) => setChecklistItemsRaw(e.target.value)}
              rows={4}
              placeholder={'One item per line\nTickets\nCharger\nSunscreen'}
              aria-label="Checklist items"
              className="w-full resize-none rounded-md border border-input bg-background px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setChecklistOpen(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={!checklistTitle.trim() || !checklistItemsRaw.trim()}
                onClick={handleSendChecklist}
              >
                Send checklist
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      <StickerPickerDialog
        open={stickerOpen}
        onOpenChange={setStickerOpen}
        onSelect={handleSendSticker}
        onSendImageFile={(f) => void handleUploadAndSend(f, 'attachment')}
      />
      <MediaEditorDialog
        file={pendingEditImage}
        onCancel={() => setPendingEditImage(null)}
        onSend={(edited, caption) => {
          setPendingEditImage(null);
          void handleUploadAndSend(edited, 'attachment', undefined, { caption });
        }}
      />
      <DocumentScannerDialog
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onSendPdf={(pdf) => void handleUploadAndSend(pdf, 'attachment')}
      />
      <VideoNoteRecorderDialog
        open={videoNoteOpen}
        onOpenChange={setVideoNoteOpen}
        onSend={(f, dur) => void handleUploadAndSend(f, 'attachment', dur, { isVideoNote: true })}
      />
      <Dialog open={contactOpen} onOpenChange={setContactOpen}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>Share contact</DialogTitle>
            <DialogDescription>Pick a contact from your chats.</DialogDescription>
          </DialogHeader>
          <ul className="relay-scroll max-h-60 divide-y divide-border/60 overflow-y-auto rounded-lg border border-border">
            {contacts.map((c) => (
              <li key={c.userId}>
                <button
                  type="button"
                  onClick={() => handleSendContact(c)}
                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-accent"
                >
                  <ChatAvatar name={c.name} seed={c.userId} avatarUrl={c.avatarUrl} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{c.name}</p>
                    {c.email ? <p className="truncate text-xs text-muted-foreground">{c.email}</p> : null}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
      <ScheduleMessageDialog
        open={scheduleOpen}
        onOpenChange={setScheduleOpen}
        initialText={value}
        silent={silent}
        onSchedule={handleSchedule}
      />
      <Dialog open={liveLocOpen} onOpenChange={setLiveLocOpen}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>Share location</DialogTitle>
            <DialogDescription>Send a one-time pin or a live expiring location.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Button variant="outline" onClick={() => handleSendLocation(undefined)}>
              Current location pin
            </Button>
            <Button variant="outline" onClick={() => handleSendLocation(15)}>
              Live location · 15 minutes
            </Button>
            <Button variant="outline" onClick={() => handleSendLocation(60)}>
              Live location · 1 hour
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={eventOpen} onOpenChange={setEventOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Create event</DialogTitle>
            <DialogDescription>Share an event card with Going / Maybe / Declined RSVPs.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <input
              value={eventTitle}
              onChange={(e) => setEventTitle(e.target.value)}
              placeholder="Event title"
              maxLength={100}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            />
            <input
              type="datetime-local"
              value={eventStartsAt}
              onChange={(e) => setEventStartsAt(e.target.value)}
              aria-label="Event start time"
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            />
            <input
              type="datetime-local"
              value={eventEndsAt}
              onChange={(e) => setEventEndsAt(e.target.value)}
              aria-label="Event end time (optional)"
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            />
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={eventAllowGuests}
                onChange={(e) => setEventAllowGuests(e.target.checked)}
                className="size-3.5 accent-primary"
              />
              Allow +1 guests on RSVP
            </label>
            <input
              value={eventLocation}
              onChange={(e) => setEventLocation(e.target.value)}
              placeholder="Location (optional)"
              maxLength={120}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setEventOpen(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={!eventTitle.trim() || !eventStartsAt}
                onClick={handleSendEvent}
              >
                Send event
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
