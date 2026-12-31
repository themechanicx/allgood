const CANONICAL_ORIGINS = [
  'https://allgood-chat.vercel.app',
  'https://relay-two-woad.vercel.app',
];

function normalizeOrigin(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export function getAllowedWebOrigins(webOrigin: string): string[] {
  const normalized = normalizeOrigin(webOrigin);
  const set = new Set<string>();
  if (normalized) set.add(normalized);

  // Automatically pair the new allgood-chat.vercel.app origin and legacy relay-two-woad.vercel.app alias
  // so Render CORS + Socket.IO seamlessly accept both without requiring manual env changes first.
  if (CANONICAL_ORIGINS.includes(normalized)) {
    for (const origin of CANONICAL_ORIGINS) {
      set.add(origin);
    }
  }

  const extra = process.env.EXTRA_WEB_ORIGINS ?? '';
  if (extra.trim()) {
    for (const part of extra.split(',')) {
      const cleaned = normalizeOrigin(part);
      if (cleaned) set.add(cleaned);
    }
  }

  return Array.from(set);
}
