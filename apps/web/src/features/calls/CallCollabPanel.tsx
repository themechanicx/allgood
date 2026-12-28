'use client';

import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Code2, Copy, Eraser, PenTool, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { getSocket } from '@/lib/socket';
import { cn } from '@/lib/utils';
import { uploadFile } from '@/features/chat/upload';
import { useCallStore, type StrokePayload } from './useCallStore';
import { callManager } from './webrtc';

const COLORS = ['#2dd4bf', '#ffffff', '#f59e0b', '#f43f5e', '#38bdf8'] as const;

interface CallCollabPanelProps {
  conversationId: string;
}

function decimatePoints(
  points: Array<{ x: number; y: number }>,
  maxPoints = 250,
): Array<{ x: number; y: number }> {
  if (points.length <= maxPoints) return points;
  const out: Array<{ x: number; y: number }> = [];
  const step = (points.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i += 1) {
    out.push(points[Math.round(i * step)]!);
  }
  return out;
}

export function CallCollabPanel({ conversationId }: CallCollabPanelProps) {
  const [tab, setTab] = useState<'board' | 'code'>('board');
  const [color, setColor] = useState<string>(COLORS[0]);
  const [eraser, setEraser] = useState(false);
  const [saving, setSaving] = useState(false);

  const strokes = useCallStore((s) => s.strokes);
  const note = useCallStore((s) => s.note);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef<Array<{ x: number; y: number }>>([]);
  const isDrawingRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || tab !== 'board') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#0f171c';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (const s of strokes) {
      if (s.points.length < 2) continue;
      ctx.beginPath();
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.moveTo(s.points[0]!.x * canvas.width, s.points[0]!.y * canvas.height);
      for (let i = 1; i < s.points.length; i += 1) {
        ctx.lineTo(s.points[i]!.x * canvas.width, s.points[i]!.y * canvas.height);
      }
      ctx.stroke();
    }
  }, [strokes, tab]);

  const toNorm = (e: PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handleDown = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    drawingRef.current = [toNorm(e)];
  };

  const handleMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const pt = toNorm(e);
    const prev = drawingRef.current[drawingRef.current.length - 1];
    drawingRef.current.push(pt);
    if (canvas && ctx && prev) {
      ctx.beginPath();
      ctx.strokeStyle = eraser ? '#0f171c' : color;
      ctx.lineWidth = eraser ? 18 : 3;
      ctx.lineCap = 'round';
      ctx.moveTo(prev.x * canvas.width, prev.y * canvas.height);
      ctx.lineTo(pt.x * canvas.width, pt.y * canvas.height);
      ctx.stroke();
    }
  };

  const handleUp = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    if (drawingRef.current.length >= 2) {
      const stroke: StrokePayload = {
        points: decimatePoints(drawingRef.current, 250),
        color: eraser ? '#0f171c' : color,
        width: eraser ? 18 : 3,
      };
      callManager.sendCollab('stroke', stroke);
    }
    drawingRef.current = [];
  };

  const handleSaveSnapshot = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setSaving(true);
    try {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('Could not capture whiteboard');
      const file = new File([blob], `whiteboard-${Date.now()}.png`, { type: 'image/png' });
      const uploaded = await uploadFile(file, 'attachment');
      getSocket()
        .timeout(10_000)
        .emit(
          'message:send',
          {
            conversationId,
            clientId: crypto.randomUUID(),
            type: 'image',
            text: 'Whiteboard snapshot',
            attachment: {
              key: uploaded.key,
              name: uploaded.name,
              size: uploaded.size,
              mime: uploaded.mime,
            },
          },
          (err, res) => {
            if (!err && res?.ok) toast.success('Snapshot saved to chat');
            else toast.error('Could not save snapshot');
          },
        );
    } catch {
      toast.error('Could not save snapshot');
    } finally {
      setSaving(false);
    }
  };

  const handleSendSnippet = () => {
    const trimmed = note.text.trim();
    if (!trimmed) return;
    getSocket().emit(
      'message:send',
      {
        conversationId,
        clientId: crypto.randomUUID(),
        type: 'text',
        text: trimmed.slice(0, 3500),
      },
      (res) => {
        if (res?.ok) toast.success('Notes sent to chat');
        else toast.error('Could not send notes');
      },
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col border-l border-white/10 bg-[#0d151a] text-white">
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-white/10 px-3">
        <div role="tablist" aria-label="Collaboration tools" className="flex items-center gap-1">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'board'}
            onClick={() => setTab('board')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
              tab === 'board' ? 'bg-primary text-primary-foreground' : 'text-white/70 hover:bg-white/10',
            )}
          >
            <PenTool className="size-3.5" aria-hidden="true" />
            Whiteboard
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'code'}
            onClick={() => setTab('code')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
              tab === 'code' ? 'bg-primary text-primary-foreground' : 'text-white/70 hover:bg-white/10',
            )}
          >
            <Code2 className="size-3.5" aria-hidden="true" />
            Code / Notes
          </button>
        </div>
        <span className="text-[0.6875rem] text-white/55">P2P live sync</span>
      </div>

      {tab === 'board' ? (
        <div className="flex min-h-0 flex-1 flex-col gap-2 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Color ${c}`}
                  onClick={() => {
                    setEraser(false);
                    setColor(c);
                  }}
                  className={cn(
                    'size-5 rounded-full border-2 transition-transform',
                    !eraser && color === c ? 'scale-110 border-white' : 'border-transparent',
                  )}
                  style={{ backgroundColor: c }}
                />
              ))}
              <button
                type="button"
                aria-label="Eraser"
                onClick={() => setEraser((v) => !v)}
                className={cn(
                  'ml-1 inline-flex size-7 items-center justify-center rounded-md',
                  eraser ? 'bg-white/25 text-white' : 'text-white/70 hover:bg-white/10',
                )}
              >
                <Eraser className="size-3.5" aria-hidden="true" />
              </button>
            </div>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => callManager.sendCollab('clear', {})}
                className="h-7 gap-1 px-2 text-xs text-white/80 hover:bg-white/10 hover:text-white"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                Clear
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={saving}
                onClick={() => void handleSaveSnapshot()}
                className="h-7 gap-1 px-2 text-xs"
              >
                <Send className="size-3" aria-hidden="true" />
                Save to chat
              </Button>
            </div>
          </div>

          <canvas
            ref={canvasRef}
            width={720}
            height={480}
            aria-label="Shared whiteboard canvas"
            onPointerDown={handleDown}
            onPointerMove={handleMove}
            onPointerUp={handleUp}
            onPointerCancel={handleUp}
            className="min-h-0 w-full flex-1 cursor-crosshair touch-none rounded-xl border border-white/15 bg-[#0f171c]"
          />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2 p-3">
          <div className="flex items-center justify-end gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                void navigator.clipboard?.writeText(note.text);
                toast.success('Copied');
              }}
              className="h-7 gap-1 px-2 text-xs text-white/80 hover:bg-white/10 hover:text-white"
            >
              <Copy className="size-3.5" aria-hidden="true" />
              Copy
            </Button>
            <Button type="button" size="sm" onClick={handleSendSnippet} className="h-7 gap-1 px-2 text-xs">
              <Send className="size-3" aria-hidden="true" />
              Send to chat
            </Button>
          </div>
          <textarea
            id="call-collab-note"
            name="callNote"
            value={note.text}
            onChange={(e) => callManager.sendCollab('note', { text: e.target.value, language: note.language })}
            aria-label="Shared call code and notes"
            className="relay-scroll min-h-0 w-full flex-1 resize-none rounded-xl border border-white/15 bg-[#0b1114] p-3 font-mono text-xs leading-relaxed text-teal-100 focus:border-primary focus:outline-none"
          />
        </div>
      )}
    </div>
  );
}
