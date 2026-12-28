'use client';

import type { AttachmentInput, UploadKind } from '@chat/shared';
import { apiFetch } from '@/lib/api';

interface PresignResponse {
  key: string;
  uploadUrl: string;
  downloadUrl: string;
  method: 'PUT';
  headers: Record<string, string>;
  maxBytes: number;
  storageMode: 'r2' | 'local';
}

export interface UploadedFileResult extends AttachmentInput {
  url: string;
}

function resolveUploadUrl(uploadUrl: string): string {
  if (/^https?:\/\//i.test(uploadUrl)) {
    return uploadUrl;
  }
  // When using the local fallback storage on split Vercel+Render deployments,
  // send PUT directly to the backend origin to bypass Vercel's 4.5 MB proxy limit.
  const socketOrigin = (process.env.NEXT_PUBLIC_SOCKET_URL ?? '').replace(/\/$/, '');
  if (socketOrigin && uploadUrl.startsWith('/api/uploads/local/')) {
    return `${socketOrigin}${uploadUrl}`;
  }
  return uploadUrl;
}

const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  pdf: 'application/pdf',
  txt: 'text/plain',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  zip: 'application/zip',
};

function inferMime(file: File): string {
  const raw = (file.type || '').split(';')[0]!.trim().toLowerCase();
  if (raw === 'audio/x-m4a' || raw === 'audio/mp4a-latm') return 'audio/mp4';
  if (raw === 'application/x-zip-compressed') return 'application/zip';
  if (raw && raw !== 'application/octet-stream') return raw;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return MIME_BY_EXT[ext] ?? (raw || 'application/octet-stream');
}

export async function uploadFile(
  file: File,
  kind: UploadKind,
  onProgress?: (pct: number) => void,
  durationSec?: number,
): Promise<UploadedFileResult> {
  const mime = inferMime(file);
  const presign = await apiFetch<PresignResponse>('/api/uploads/presign', {
    method: 'POST',
    body: JSON.stringify({
      kind,
      fileName: file.name || 'file',
      mime,
      size: file.size,
    }),
  });

  const targetUrl = resolveUploadUrl(presign.uploadUrl);

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(presign.method, targetUrl, true);
    for (const [k, v] of Object.entries(presign.headers)) {
      xhr.setRequestHeader(k, v);
    }
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve();
      } else {
        reject(new Error(`Upload failed (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error('Network error during file upload'));
    xhr.send(file);
  });

  return {
    key: presign.key,
    url: presign.downloadUrl,
    name: file.name || 'file',
    size: file.size,
    mime,
    durationSec,
  };
}
