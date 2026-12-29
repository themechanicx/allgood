'use client';

import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Camera, FileText, ImagePlus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { buildPdfFromJpegs, type PdfJpegPage } from '@/lib/pdfWriter';

interface ScannedPage extends PdfJpegPage {
  id: string;
  previewUrl: string;
}

interface DocumentScannerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSendPdf: (file: File) => void;
}

export function DocumentScannerDialog({ open, onOpenChange, onSendPdf }: DocumentScannerDialogProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [highContrast, setHighContrast] = useState(true);
  const [pages, setPages] = useState<ScannedPage[]>([]);

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraActive(false);
  };

  useEffect(() => {
    if (!open) {
      stopCamera();
      return;
    }
    return () => stopCamera();
  }, [open]);

  const startCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      toast.error('Camera unavailable — upload photos instead');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => undefined);
        }
      });
    } catch {
      toast.error('Could not open rear camera — upload document photos instead');
    }
  };

  const processCanvasToPage = (canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext('2d');
    if (ctx && highContrast) {
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const gray = 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
        const v = gray > 145 ? Math.min(255, gray * 1.15) : Math.max(0, gray * 0.72);
        d[i] = v;
        d[i + 1] = v;
        d[i + 2] = v;
      }
      ctx.putImageData(img, 0, 0);
    }
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    const base64 = dataUrl.split(',')[1] ?? '';
    const bin = atob(base64);
    const jpegBytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      jpegBytes[i] = bin.charCodeAt(i);
    }
    setPages((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        jpegBytes,
        width: canvas.width,
        height: canvas.height,
        previewUrl: dataUrl,
      },
    ]);
  };

  const captureFrame = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const scale = Math.min(1, 1400 / Math.max(v.videoWidth, v.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(v.videoWidth * scale);
    canvas.height = Math.round(v.videoHeight * scale);
    canvas.getContext('2d')?.drawImage(v, 0, 0, canvas.width, canvas.height);
    processCanvasToPage(canvas);
  };

  const handleUploadPages = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    for (const file of files) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.naturalWidth * scale);
        canvas.height = Math.round(img.naturalHeight * scale);
        canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
        processCanvasToPage(canvas);
        URL.revokeObjectURL(url);
      };
      img.src = url;
    }
  };

  const handleBuildAndSend = () => {
    if (pages.length === 0) return;
    const pdfBytes = buildPdfFromJpegs(pages);
    const pdfBuffer = pdfBytes.buffer.slice(
      pdfBytes.byteOffset,
      pdfBytes.byteOffset + pdfBytes.byteLength,
    ) as ArrayBuffer;
    const file = new File([pdfBuffer], `scan-${Date.now()}.pdf`, {
      type: 'application/pdf',
    });
    setPages([]);
    stopCamera();
    onOpenChange(false);
    onSendPdf(file);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="size-4 text-primary" aria-hidden="true" />
            Document scanner (PDF)
          </DialogTitle>
          <DialogDescription>Capture pages or pick images to compile into one PDF.</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {cameraActive ? (
            <div className="relative overflow-hidden rounded-xl bg-black">
              <video ref={videoRef} playsInline muted className="max-h-56 w-full object-cover" />
              <div className="absolute inset-x-0 bottom-2 flex justify-center gap-2">
                <Button type="button" size="sm" onClick={captureFrame}>
                  Capture page
                </Button>
                <Button type="button" size="sm" variant="secondary" onClick={stopCamera}>
                  Stop
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => void startCamera()}>
                <Camera className="size-3.5" /> Open camera
              </Button>
              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-input bg-background px-3 text-xs font-medium hover:bg-accent">
                <ImagePlus className="size-3.5" /> Add image(s)
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="sr-only"
                  onChange={handleUploadPages}
                />
              </label>
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={highContrast}
                  onChange={(e) => setHighContrast(e.target.checked)}
                />
                B&amp;W scan filter
              </label>
            </div>
          )}

          {pages.length > 0 ? (
            <div className="relay-scroll flex gap-2 overflow-x-auto pb-1">
              {pages.map((p, idx) => (
                <div key={p.id} className="relative shrink-0 overflow-hidden rounded-lg border border-border">
                  <img src={p.previewUrl} alt={`Page ${idx + 1}`} className="h-24 w-18 object-cover" />
                  <button
                    type="button"
                    aria-label={`Remove page ${idx + 1}`}
                    onClick={() => setPages((prev) => prev.filter((x) => x.id !== p.id))}
                    className="absolute top-1 right-1 rounded-full bg-black/70 p-0.5 text-white"
                  >
                    <Trash2 className="size-3" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="button" size="sm" disabled={pages.length === 0} onClick={handleBuildAndSend}>
              Send PDF ({pages.length})
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
