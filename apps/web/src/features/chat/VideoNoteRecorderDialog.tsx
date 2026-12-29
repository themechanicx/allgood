'use client';

import { useEffect, useRef, useState } from 'react';
import { Send, Square, Video } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface VideoNoteRecorderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSend: (file: File, durationSec: number) => void;
}

export function VideoNoteRecorderDialog({
  open,
  onOpenChange,
  onSend,
}: VideoNoteRecorderDialogProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startRef = useRef(0);

  const [recording, setRecording] = useState(false);
  const [sec, setSec] = useState(0);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [recordedFile, setRecordedFile] = useState<File | null>(null);

  const cleanup = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recRef.current && recRef.current.state !== 'inactive') {
      recRef.current.stop();
    }
    recRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setRecording(false);
  };

  useEffect(() => {
    if (!open) {
      cleanup();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
      setRecordedFile(null);
      setSec(0);
      return;
    }
    void navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: 'user', width: 480, height: 480 }, audio: true })
      .then((stream) => {
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => undefined);
        }
      })
      .catch(() => {
        toast.error('Camera & microphone permission required for video notes');
      });
    return () => cleanup();
  }, [open]);

  const stopRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setRecording(false);
    if (recRef.current && recRef.current.state !== 'inactive') {
      recRef.current.stop();
    }
  };

  const startRecording = () => {
    const stream = streamRef.current;
    if (!stream || typeof MediaRecorder === 'undefined') return;
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
      ? 'video/webm;codecs=vp8,opus'
      : MediaRecorder.isTypeSupported('video/mp4')
        ? 'video/mp4'
        : '';
    const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    chunksRef.current = [];
    rec.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunksRef.current.push(ev.data);
    };
    rec.onstop = () => {
      const baseMime = (rec.mimeType || 'video/webm').split(';')[0]!;
      const ext = baseMime.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(chunksRef.current, { type: baseMime });
      chunksRef.current = [];
      const f = new File([blob], `video-note-${Date.now()}.${ext}`, { type: baseMime });
      setRecordedFile(f);
      setPreviewUrl(URL.createObjectURL(blob));
    };
    recRef.current = rec;
    startRef.current = Date.now();
    setSec(0);
    setRecording(true);
    rec.start();
    timerRef.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startRef.current) / 1000);
      setSec(elapsed);
      if (elapsed >= 60) stopRecording();
    }, 400);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>Instant video note</DialogTitle>
          <DialogDescription>Record a circular video message (up to 60 seconds).</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col items-center gap-3">
          <div className="relative size-56 overflow-hidden rounded-full border-4 border-[#25D366] bg-black shadow-lg">
            {previewUrl ? (
              <video src={previewUrl} controls playsInline className="size-full object-cover" />
            ) : (
              <video
                ref={videoRef}
                muted
                playsInline
                className="size-full scale-x-[-1] object-cover"
              />
            )}
            <span className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/65 px-2.5 py-0.5 text-[11px] font-semibold text-white tabular-nums">
              {sec}s / 60s
            </span>
          </div>
          <div className="flex items-center gap-2">
            {recordedFile ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (previewUrl) URL.revokeObjectURL(previewUrl);
                    setPreviewUrl(null);
                    setRecordedFile(null);
                  }}
                >
                  Retake
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    onSend(recordedFile, Math.max(1, sec));
                    onOpenChange(false);
                  }}
                >
                  <Send className="size-3.5" /> Send
                </Button>
              </>
            ) : recording ? (
              <Button type="button" size="sm" variant="destructive" onClick={stopRecording}>
                <Square className="size-3.5 fill-current" /> Stop
              </Button>
            ) : (
              <Button type="button" size="sm" onClick={startRecording}>
                <Video className="size-3.5" /> Start recording
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
