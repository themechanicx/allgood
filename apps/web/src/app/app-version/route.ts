import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const MANIFEST_SOURCE_URL =
  'https://github.com/themechanicx/allgood/releases/latest/download/android-update.json';
const ALLOWED_APK_PREFIXES = [
  'https://github.com/themechanicx/allgood/releases/',
  'https://github.com/themechanicx/relay/releases/',
];
const SHA256_REGEX = /^[a-f0-9]{64}$/;
const CACHE_TTL_MS = 3 * 60 * 1000;

interface ValidatedAndroidUpdate {
  versionCode: number;
  versionName: string;
  apkUrl: string;
  sha256: string;
  sizeBytes: number;
  releaseNotes: string;
}

let cachedPayload: { expiresAt: number; android: ValidatedAndroidUpdate } | null = null;

function validateAndroidManifest(raw: unknown): ValidatedAndroidUpdate | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const versionCode = obj.versionCode;
  const versionName = obj.versionName;
  const apkUrl = obj.apkUrl;
  const sha256 = obj.sha256;
  const sizeBytes = obj.sizeBytes;
  const releaseNotes = obj.releaseNotes;

  if (typeof versionCode !== 'number' || !Number.isInteger(versionCode) || versionCode <= 0) {
    return null;
  }
  if (typeof versionName !== 'string' || !versionName.trim() || versionName.trim().length > 32) {
    return null;
  }
  if (
    typeof apkUrl !== 'string' ||
    !ALLOWED_APK_PREFIXES.some((prefix) => apkUrl.startsWith(prefix))
  ) {
    return null;
  }
  if (typeof sha256 !== 'string' || !SHA256_REGEX.test(sha256.trim().toLowerCase())) {
    return null;
  }
  if (
    typeof sizeBytes !== 'number' ||
    !Number.isFinite(sizeBytes) ||
    !Number.isInteger(sizeBytes) ||
    sizeBytes <= 0 ||
    sizeBytes > 200_000_000
  ) {
    return null;
  }

  return {
    versionCode,
    versionName: versionName.trim(),
    apkUrl: apkUrl.trim(),
    sha256: sha256.trim().toLowerCase(),
    sizeBytes,
    releaseNotes: typeof releaseNotes === 'string' ? releaseNotes.trim().slice(0, 500) : '',
  };
}

export async function GET() {
  const now = Date.now();
  if (cachedPayload && cachedPayload.expiresAt > now) {
    return NextResponse.json(
      { ok: true, android: cachedPayload.android },
      {
        headers: {
          'Cache-Control': 'public, max-age=120, s-maxage=300',
        },
      },
    );
  }

  try {
    const res = await fetch(MANIFEST_SOURCE_URL, {
      signal: AbortSignal.timeout(5000),
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!res.ok) {
      return NextResponse.json(
        { ok: false, android: null },
        {
          headers: {
            'Cache-Control': 'public, max-age=30',
          },
        },
      );
    }
    const data: unknown = await res.json();
    const android = validateAndroidManifest(data);
    if (!android) {
      return NextResponse.json(
        { ok: false, android: null },
        {
          headers: {
            'Cache-Control': 'public, max-age=30',
          },
        },
      );
    }
    cachedPayload = { expiresAt: now + CACHE_TTL_MS, android };
    return NextResponse.json(
      { ok: true, android },
      {
        headers: {
          'Cache-Control': 'public, max-age=120, s-maxage=300',
        },
      },
    );
  } catch {
    return NextResponse.json(
      { ok: false, android: null },
      {
        headers: {
          'Cache-Control': 'public, max-age=30',
        },
      },
    );
  }
}
