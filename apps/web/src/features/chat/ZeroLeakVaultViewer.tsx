'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { VaultCaptureAlertDTO } from '@chat/shared';
import { Eye, Lock, ShieldAlert, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';

interface ZeroLeakVaultViewerProps {
  open: boolean;
  conversationId: string;
  messageId: string;
  url: string;
  mime: string;
  name: string;
  watermarkText: string;
  spotlightMode: boolean;
  watermark: boolean;
  lockOnCapture: boolean;
  isSender: boolean;
  revokedAt?: string | null;
  onClose: () => void;
  onRevokedOrLocked?: () => void;
}

const SPOTLIGHT_RADIUS = 110;

export function ZeroLeakVaultViewer({
  open,
  conversationId,
  messageId,
  url,
  mime,
  name,
  watermarkText,
  spotlightMode,
  watermark,
  lockOnCapture,
  isSender,
  revokedAt,
  onClose,
  onRevokedOrLocked,
}: ZeroLeakVaultViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const alertSentRef = useRef(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [peeking, setPeeking] = useState(!spotlightMode);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const [loadError, setLoadError] = useState(false);

  const isImage = mime.startsWith('image/');
  const isVideo = mime.startsWith('video/');

  const reportCapture = useCallback(
    async (reason: VaultCaptureAlertDTO['reason']) => {
      if (isSender || alertSentRef.current) return;
      alertSentRef.current = true;
      setPeeking(false);
      setPointer(null);
      try {
        await apiFetch(
          `/api/conversations/${conversationId}/messages/${messageId}/vault/capture-alert`,
          { method: 'POST', body: JSON.stringify({ reason }) },
        );
      } catch {
        // Still warn locally even if network fails.
      }
      toast.error(
        lockOnCapture
          ? 'Capture attempt detected — Zero-Leak Vault auto-locked this file and alerted the sender.'
          : 'Capture attempt detected — the sender has been alerted.',
      );
      if (lockOnCapture) {
        onRevokedOrLocked?.();
        onClose();
      }
    },
    [conversationId, isSender, lockOnCapture, messageId, onClose, onRevokedOrLocked],
  );

  // Close immediately if sender triggers Kill Switch while receiver is viewing.
  useEffect(() => {
    if (open && revokedAt) {
      toast.error('Access revoked by sender');
      onClose();
    }
  }, [open, revokedAt, onClose]);

  useEffect(() => {
    if (!open) {
      alertSentRef.current = false;
      setImgLoaded(false);
      setLoadError(false);
      setPointer(null);
      setPeeking(!spotlightMode);
      return;
    }
    setPeeking(!spotlightMode);
  }, [open, spotlightMode, url]);

  // Monitor screenshot shortcuts, print/save shortcuts, and tab switches.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        onClose();
        return;
      }
      const key = ev.key.toLowerCase();
      if (
        ev.key === 'PrintScreen' ||
        (ev.metaKey && ev.shiftKey && ['3', '4', '5'].includes(ev.key)) ||
        ((ev.ctrlKey || ev.metaKey) && (key === 's' || key === 'p' || key === 'c'))
      ) {
        ev.preventDefault();
        void reportCapture(key === 'c' ? 'copy_attempt' : 'screenshot_key');
      }
    };
    const onVisibility = () => {
      if (document.hidden && !isSender) {
        void reportCapture('visibility_hidden');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [open, isSender, onClose, reportCapture]);

  // Load image into off-DOM Image for canvas rendering.
  useEffect(() => {
    if (!open || !isImage || !url) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imgRef.current = img;
      setImgLoaded(true);
      setLoadError(false);
    };
    img.onerror = () => {
      imgRef.current = null;
      setImgLoaded(false);
      setLoadError(true);
    };
    img.src = url;
    return () => {
      img.onload = null;
      img.onerror = null;
    };
  }, [open, isImage, url]);

  // Render blurred base + spotlight circle + forensic watermark onto canvas.
  useEffect(() => {
    if (!open || !isImage || !imgLoaded) return;
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const maxW = Math.min(window.innerWidth - 32, 920);
    const maxH = Math.min(window.innerHeight - 180, 680);
    const scale = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight, 1);
    const w = Math.max(240, Math.round(img.naturalWidth * scale));
    const h = Math.max(200, Math.round(img.naturalHeight * scale));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, w, h);

    if (spotlightMode) {
      ctx.save();
      ctx.filter = 'blur(26px) brightness(0.55)';
      ctx.drawImage(img, -16, -16, w + 32, h + 32);
      ctx.restore();

      if (peeking && pointer) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(pointer.x, pointer.y, SPOTLIGHT_RADIUS, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(img, 0, 0, w, h);
        ctx.restore();

        ctx.save();
        ctx.strokeStyle = 'rgba(37, 211, 102, 0.85)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(pointer.x, pointer.y, SPOTLIGHT_RADIUS, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    } else {
      ctx.drawImage(img, 0, 0, w, h);
    }

    if (watermark && watermarkText) {
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate(-0.42);
      ctx.font = '600 14px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.textAlign = 'center';
      const stepX = 300;
      const stepY = 92;
      for (let y = -h * 1.2; y <= h * 1.2; y += stepY) {
        for (let x = -w * 1.2; x <= w * 1.2; x += stepX) {
          ctx.fillText(watermarkText, x, y);
        }
      }
      ctx.restore();
    }
  }, [open, isImage, imgLoaded, spotlightMode, peeking, pointer, watermark, watermarkText]);

  if (!open) return null;

  const updatePointer = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPointer({ x: clientX - rect.left, y: clientY - rect.top });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Zero-Leak Vault viewer"
      className="fixed inset-0 z-50 flex flex-col bg-black/95 text-white select-none"
      onContextMenu={(e) => {
        e.preventDefault();
        void reportCapture('context_menu');
      }}
    >
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex size-8 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400">
            <Lock className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{name || 'Protected file'}</p>
            <p className="truncate text-[11px] text-white/65">
              Zero-Leak Vault · {spotlightMode ? 'Hold & drag to spotlight' : 'Forensic watermark active'}
              {lockOnCapture ? ' · Auto-lock on capture' : ''}
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label="Close vault viewer"
          className="text-white hover:bg-white/10 hover:text-white"
        >
          <X className="size-5" aria-hidden="true" />
        </Button>
      </div>

      <div className="relative flex flex-1 items-center justify-center overflow-hidden p-4">
        {isImage ? (
          loadError ? (
            <div className="max-w-xs space-y-2 text-center text-sm text-white/80">
              <ShieldAlert className="mx-auto size-8 text-rose-400" aria-hidden="true" />
              <p>Could not load protected image. It may have been revoked or expired.</p>
            </div>
          ) : (
            <div className="relative flex items-center justify-center">
              <canvas
                ref={canvasRef}
                className="max-h-[75vh] max-w-[92vw] cursor-crosshair touch-none rounded-xl border border-white/15 shadow-2xl"
                onPointerDown={(e) => {
                  if (!spotlightMode) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setPeeking(true);
                  updatePointer(e.clientX, e.clientY);
                }}
                onPointerMove={(e) => {
                  if (!spotlightMode || !peeking) return;
                  updatePointer(e.clientX, e.clientY);
                }}
                onPointerUp={() => {
                  if (spotlightMode) {
                    setPeeking(false);
                    setPointer(null);
                  }
                }}
                onPointerCancel={() => {
                  if (spotlightMode) {
                    setPeeking(false);
                    setPointer(null);
                  }
                }}
              />
              {spotlightMode && !peeking ? (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-xl text-center">
                  <span className="inline-flex size-12 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-300 backdrop-blur-sm">
                    <Eye className="size-6" aria-hidden="true" />
                  </span>
                  <p className="rounded-full bg-black/70 px-3 py-1 text-xs font-medium text-white/90">
                    Press &amp; slide finger to peek through spotlight
                  </p>
                </div>
              ) : null}
            </div>
          )
        ) : (
          <div
            className="relative flex h-[72vh] w-full max-w-3xl items-center justify-center overflow-hidden rounded-xl border border-white/15 bg-zinc-950"
            onPointerDown={() => spotlightMode && setPeeking(true)}
            onPointerUp={() => spotlightMode && setPeeking(false)}
            onPointerLeave={() => spotlightMode && setPeeking(false)}
          >
            {isVideo ? (
              <video
                src={url}
                controls
                controlsList="nodownload"
                disablePictureInPicture
                className={spotlightMode && !peeking ? 'h-full w-full object-contain blur-2xl' : 'h-full w-full object-contain'}
              />
            ) : (
              <iframe
                src={`${url}#toolbar=0`}
                title={name}
                sandbox="allow-same-origin"
                referrerPolicy="no-referrer"
                className={spotlightMode && !peeking ? 'h-full w-full bg-white blur-2xl' : 'h-full w-full bg-white'}
              />
            )}
            {watermark && watermarkText ? (
              <div className="pointer-events-none absolute inset-0 grid grid-cols-2 gap-8 overflow-hidden p-4 opacity-30">
                {Array.from({ length: 8 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="-rotate-12 self-center justify-self-center text-center text-xs font-semibold text-white drop-shadow"
                  >
                    {watermarkText}
                  </div>
                ))}
              </div>
            ) : null}
            {spotlightMode && !peeking ? (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <p className="rounded-full bg-black/75 px-4 py-2 text-xs font-medium text-emerald-300">
                  Press &amp; hold to temporarily reveal protected document
                </p>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {watermark && watermarkText ? (
        <div className="border-t border-white/10 px-4 py-2 text-center text-[11px] text-white/55">
          Watermarked to: {watermarkText}
        </div>
      ) : null}
    </div>
  );
}
