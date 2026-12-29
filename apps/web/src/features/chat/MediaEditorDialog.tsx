'use client';

import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Crop, Eraser, Pencil, RotateCw, Send, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type CropPreset = 'free' | 'square' | '4:3';
type ToolMode = 'draw' | 'blur';

const COLORS = ['#25D366', '#ef4444', '#facc15', '#3b82f6', '#ffffff'];

interface MediaEditorDialogProps {
  file: File | null;
  onCancel: () => void;
  onSend: (editedFile: File, caption: string) => void;
}

export function MediaEditorDialog({ file, onCancel, onSend }: MediaEditorDialogProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);

  const [rotation, setRotation] = useState(0);
  const [cropPreset, setCropPreset] = useState<CropPreset>('free');
  const [tool, setTool] = useState<ToolMode>('draw');
  const [color, setColor] = useState(COLORS[0]!);
  const [hd, setHd] = useState(false);
  const [caption, setCaption] = useState('');
  const [readyNonce, setReadyNonce] = useState(0);

  useEffect(() => {
    if (!file) return;
    setRotation(0);
    setCropPreset('free');
    setCaption('');
    setHd(false);
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      setReadyNonce((n) => n + 1);
    };
    img.src = url;
    return () => {
      imgRef.current = null;
      URL.revokeObjectURL(url);
    };
  }, [file]);

  useEffect(() => {
    const img = imgRef.current;
    const canvas = canvasRef.current;
    if (!img || !canvas) return;
    const rotRad = (rotation * Math.PI) / 180;
    const rotated = rotation % 180 !== 0;
    const srcW = rotated ? img.naturalHeight : img.naturalWidth;
    const srcH = rotated ? img.naturalWidth : img.naturalHeight;

    let cropW = srcW;
    let cropH = srcH;
    if (cropPreset === 'square') {
      const side = Math.min(srcW, srcH);
      cropW = side;
      cropH = side;
    } else if (cropPreset === '4:3') {
      if (srcW / srcH > 4 / 3) {
        cropH = srcH;
        cropW = Math.round(srcH * (4 / 3));
      } else {
        cropW = srcW;
        cropH = Math.round(srcW / (4 / 3));
      }
    }

    const scale = Math.min(1, 900 / Math.max(cropW, cropH));
    canvas.width = Math.max(1, Math.round(cropW * scale));
    canvas.height = Math.max(1, Math.round(cropH * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(rotRad);
    ctx.drawImage(
      img,
      (-img.naturalWidth * scale) / 2,
      (-img.naturalHeight * scale) / 2,
      img.naturalWidth * scale,
      img.naturalHeight * scale,
    );
    ctx.restore();
  }, [readyNonce, rotation, cropPreset]);

  const getCanvasPt = (e: PointerEvent<HTMLCanvasElement>) => {
    const c = canvasRef.current!;
    const rect = c.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * c.width,
      y: ((e.clientY - rect.top) / rect.height) * c.height,
    };
  };

  const applyBlurAt = (x: number, y: number) => {
    const c = canvasRef.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    const size = 28;
    const px = Math.max(0, Math.round(x - size / 2));
    const py = Math.max(0, Math.round(y - size / 2));
    const pw = Math.min(size, c.width - px);
    const ph = Math.min(size, c.height - py);
    if (pw <= 0 || ph <= 0) return;
    const sample = ctx.getImageData(px, py, pw, ph);
    const block = 7;
    for (let by = 0; by < ph; by += block) {
      for (let bx = 0; bx < pw; bx += block) {
        const idx = (by * pw + bx) * 4;
        const r = sample.data[idx] ?? 128;
        const g = sample.data[idx + 1] ?? 128;
        const b = sample.data[idx + 2] ?? 128;
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(px + bx, py + by, block, block);
      }
    }
  };

  const handleDown = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getCanvasPt(e);
    lastPtRef.current = pt;
    if (tool === 'blur') applyBlurAt(pt.x, pt.y);
  };

  const handleMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const pt = getCanvasPt(e);
    if (tool === 'blur') {
      applyBlurAt(pt.x, pt.y);
      return;
    }
    const ctx = canvasRef.current?.getContext('2d');
    const last = lastPtRef.current;
    if (!ctx || !last) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPtRef.current = pt;
  };

  const handleUp = () => {
    drawingRef.current = false;
    lastPtRef.current = null;
  };

  const handleExport = () => {
    const srcCanvas = canvasRef.current;
    if (!srcCanvas || !file) return;
    const maxEdge = hd ? 2400 : 1280;
    const quality = hd ? 0.92 : 0.78;
    const outCanvas = document.createElement('canvas');
    const scale = Math.min(1, maxEdge / Math.max(srcCanvas.width, srcCanvas.height));
    outCanvas.width = Math.max(1, Math.round(srcCanvas.width * scale));
    outCanvas.height = Math.max(1, Math.round(srcCanvas.height * scale));
    outCanvas.getContext('2d')?.drawImage(srcCanvas, 0, 0, outCanvas.width, outCanvas.height);
    outCanvas.toBlob(
      (blob) => {
        if (!blob) {
          onSend(file, caption.trim());
          return;
        }
        const safeName = file.name.replace(/\.[^.]+$/, '') + '.jpg';
        onSend(new File([blob], safeName, { type: 'image/jpeg' }), caption.trim());
      },
      'image/jpeg',
      quality,
    );
  };

  return (
    <Dialog open={Boolean(file)} onOpenChange={(o) => (!o ? onCancel() : undefined)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit photo</DialogTitle>
          <DialogDescription>Rotate, crop, draw, redact/blur, or toggle HD quality.</DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant={tool === 'draw' ? 'default' : 'outline'}
              onClick={() => setTool('draw')}
            >
              <Pencil className="size-3.5" /> Draw
            </Button>
            <Button
              type="button"
              size="sm"
              variant={tool === 'blur' ? 'default' : 'outline'}
              onClick={() => setTool('blur')}
            >
              <Eraser className="size-3.5" /> Blur
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setRotation((r) => (r + 90) % 360)}
            >
              <RotateCw className="size-3.5" />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                setCropPreset((c) => (c === 'free' ? 'square' : c === 'square' ? '4:3' : 'free'))
              }
            >
              <Crop className="size-3.5" /> {cropPreset}
            </Button>
          </div>

          <button
            type="button"
            onClick={() => setHd((v) => !v)}
            aria-pressed={hd}
            className={cn(
              'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold',
              hd
                ? 'border-[#25D366] bg-[#E8F5EC] text-[#075E54] dark:bg-[#14332a] dark:text-[#25D366]'
                : 'border-border text-muted-foreground',
            )}
          >
            <Sparkles className="size-3" /> HD {hd ? 'ON' : 'OFF'}
          </button>
        </div>

        {tool === 'draw' ? (
          <div className="flex items-center gap-1.5">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Color ${c}`}
                onClick={() => setColor(c)}
                style={{ backgroundColor: c }}
                className={cn(
                  'size-5 rounded-full border border-border ring-offset-2 ring-offset-background',
                  color === c && 'ring-2 ring-primary',
                )}
              />
            ))}
          </div>
        ) : null}

        <div className="flex items-center justify-center overflow-hidden rounded-xl bg-black/90 p-2">
          <canvas
            ref={canvasRef}
            onPointerDown={handleDown}
            onPointerMove={handleMove}
            onPointerUp={handleUp}
            onPointerCancel={handleUp}
            className="max-h-[45vh] max-w-full cursor-crosshair touch-none rounded-lg"
          />
        </div>

        <Input
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          placeholder="Add a caption…"
          maxLength={400}
        />

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              if (file) onSend(file, caption.trim());
            }}
          >
            Send original
          </Button>
          <Button type="button" size="sm" onClick={handleExport}>
            <Send className="size-3.5" />
            Send {hd ? 'HD' : 'photo'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
