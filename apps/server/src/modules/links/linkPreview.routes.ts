import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import type { LinkPreviewDTO } from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { consumeRateLimit } from '../../lib/rateLimit.js';

const MAX_BYTES = 200 * 1024;
const CACHE_TTL_SEC = 3600;
const MAX_REDIRECTS = 2;

function expandIpv6(ip: string): number[] | null {
  const clean = ip.toLowerCase().trim();
  const parts = clean.split('::');
  if (parts.length > 2) return null;
  const left = parts[0] ? parts[0].split(':') : [];
  const right = parts[1] ? parts[1].split(':') : [];
  const fill = 8 - (left.length + right.length);
  if (parts.length === 1 && left.length !== 8) return null;
  if (parts.length === 2 && fill < 0) return null;
  const groups = parts.length === 2 ? [...left, ...Array(fill).fill('0'), ...right] : left;
  if (groups.length !== 8) return null;
  const nums: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    nums.push(Number.parseInt(g, 16));
  }
  return nums;
}

export function isBlockedIp(ip: string): boolean {
  const normalized = ip.toLowerCase().trim().replace(/^\[|\]$/g, '');
  if (normalized.startsWith('::ffff:')) {
    return isBlockedIp(normalized.slice(7));
  }
  const family = net.isIP(normalized);
  if (family === 4) {
    const parts = normalized.split('.').map((n) => Number.parseInt(n, 10));
    const [a = 0, b = 0] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (family === 6) {
    const h = expandIpv6(normalized);
    if (!h) return true;
    const isZero = h.every((g) => g === 0);
    const isLoopback = h.slice(0, 7).every((g) => g === 0) && h[7] === 1;
    if (isZero || isLoopback) return true;
    // fc00::/7 (ULA), fe80::/10 (link-local), ff00::/8 (multicast)
    if ((h[0]! & 0xfe00) === 0xfc00) return true;
    if ((h[0]! & 0xffc0) === 0xfe80) return true;
    if ((h[0]! & 0xff00) === 0xff00) return true;
    // 64:ff9b::/96 (NAT64), 2002::/16 (6to4), 2001:db8::/32 (docs)
    if (h[0] === 0x0064 && h[1] === 0xff9b) return true;
    if (h[0] === 0x2002) return true;
    if (h[0] === 0x2001 && h[1] === 0x0db8) return true;
    return false;
  }
  return true;
}

export async function assertSafePublicUrl(
  rawUrl: string,
): Promise<{ url: URL; pinnedIp: string; family: 4 | 6 }> {
  if (rawUrl.length > 1024) {
    throw new HttpError(400, 'INVALID_URL', 'URL is too long');
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new HttpError(400, 'INVALID_URL', 'Invalid URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new HttpError(400, 'INVALID_URL', 'Only http and https URLs are supported');
  }
  if (parsed.username || parsed.password) {
    throw new HttpError(400, 'INVALID_URL', 'URL credentials are not allowed');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new HttpError(400, 'BLOCKED_HOST', 'Private or local hosts are blocked');
  }
  const ipFamily = net.isIP(host);
  if (ipFamily === 4 || ipFamily === 6) {
    if (isBlockedIp(host)) {
      throw new HttpError(400, 'BLOCKED_HOST', 'Private or local hosts are blocked');
    }
    return { url: parsed, pinnedIp: host, family: ipFamily };
  }
  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new HttpError(400, 'DNS_FAILED', 'Could not resolve host');
  }
  if (!records || records.length === 0) {
    throw new HttpError(400, 'DNS_FAILED', 'Could not resolve host');
  }
  for (const rec of records) {
    if (isBlockedIp(rec.address)) {
      throw new HttpError(400, 'BLOCKED_HOST', 'Private or local hosts are blocked');
    }
  }
  const first = records[0]!;
  return {
    url: parsed,
    pinnedIp: first.address,
    family: first.family === 6 ? 6 : 4,
  };
}

function pinnedGet(
  url: URL,
  pinnedIp: string,
  family: 4 | 6,
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.request(
      url,
      {
        method: 'GET',
        timeout: 4500,
        headers: {
          'User-Agent': 'RelayBot/1.0 (+https://relay-two-woad.vercel.app)',
          Accept: 'text/html,application/xhtml+xml',
        },
        lookup: (_hostname, _opts, cb) => {
          cb(null, pinnedIp, family);
        },
      },
      (resp) => {
        const status = resp.statusCode ?? 0;
        const headers = resp.headers;
        if (status >= 300 && status < 400) {
          resp.resume();
          resolve({ status, headers, body: '' });
          return;
        }
        const ct = String(headers['content-type'] ?? '').toLowerCase();
        if (!ct.includes('text/html') && !ct.includes('application/xhtml+xml')) {
          resp.resume();
          resolve({ status, headers, body: '' });
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          resolve({ status, headers, body: Buffer.concat(chunks).toString('utf8') });
        };
        resp.on('data', (chunk: Buffer) => {
          if (done) return;
          const remaining = MAX_BYTES - total;
          if (remaining <= 0) {
            resp.destroy();
            finish();
            return;
          }
          const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
          chunks.push(slice);
          total += slice.length;
          if (slice.toString('utf8').toLowerCase().includes('</head>')) {
            resp.destroy();
            finish();
          }
        });
        resp.on('end', finish);
        resp.on('close', finish);
        resp.on('error', finish);
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number.parseInt(code, 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function readMetaTag(html: string, key: string): string | null {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']{1,600})["'][^>]*>`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']{1,600})["'][^>]+(?:property|name)=["']${escaped}["'][^>]*>`, 'i'),
  ];
  for (const re of patterns) {
    const match = re.exec(html);
    if (match?.[1]) return decodeHtmlEntities(match[1]);
  }
  return null;
}

export function extractPreviewFromHtml(html: string, finalUrl: URL): LinkPreviewDTO | null {
  const ogTitle = readMetaTag(html, 'og:title') ?? readMetaTag(html, 'twitter:title');
  const titleMatch = /<title[^>]*>([\s\S]{1,300}?)<\/title>/i.exec(html);
  const title = ogTitle ?? (titleMatch?.[1] ? decodeHtmlEntities(titleMatch[1]) : null);
  if (!title) return null;

  const description =
    readMetaTag(html, 'og:description') ??
    readMetaTag(html, 'twitter:description') ??
    readMetaTag(html, 'description');

  const rawImage = readMetaTag(html, 'og:image') ?? readMetaTag(html, 'twitter:image');
  let image: string | null = null;
  if (rawImage) {
    try {
      const resolved = new URL(rawImage, finalUrl);
      if (resolved.protocol === 'https:') {
        image = resolved.toString().slice(0, 1024);
      }
    } catch {
      image = null;
    }
  }

  const siteName = readMetaTag(html, 'og:site_name') ?? finalUrl.hostname.replace(/^www\./i, '');

  return {
    url: finalUrl.toString(),
    title: title.slice(0, 180),
    description: description ? description.slice(0, 280) : null,
    image,
    siteName: siteName ? siteName.slice(0, 80) : null,
  };
}

export function createLinkPreviewRouter({
  requireAuth,
  redis,
}: {
  requireAuth: RequestHandler;
  redis: Redis;
}): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    '/',
    asyncHandler(async (req, res) => {
      if (!req.userId) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication required');
      const rate = await consumeRateLimit(redis, `rl:linkprev:${req.userId}`, 30, 60);
      if (!rate.allowed) {
        throw new HttpError(429, 'RATE_LIMITED', 'Too many link preview requests');
      }

      const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
      if (!rawUrl) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Query parameter url is required');
      }

      let target = await assertSafePublicUrl(rawUrl);
      const cacheKey = `linkprev:${crypto.createHash('sha256').update(target.url.toString()).digest('hex')}`;
      const cached = await redis.get(cacheKey).catch(() => null);
      if (cached) {
        if (cached === 'NONE') {
          res.status(204).send();
          return;
        }
        try {
          res.status(200).json(JSON.parse(cached) as LinkPreviewDTO);
          return;
        } catch {
          // Ignore corrupted cache entry.
        }
      }

      let html = '';
      let ok = false;
      for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
        let resp: { status: number; headers: http.IncomingHttpHeaders; body: string };
        try {
          resp = await pinnedGet(target.url, target.pinnedIp, target.family);
        } catch {
          break;
        }
        if (resp.status >= 300 && resp.status < 400) {
          const loc = Array.isArray(resp.headers.location)
            ? resp.headers.location[0]
            : resp.headers.location;
          if (!loc || hop === MAX_REDIRECTS) break;
          let nextCandidate: string;
          try {
            nextCandidate = new URL(loc, target.url).toString();
          } catch {
            break;
          }
          target = await assertSafePublicUrl(nextCandidate);
          continue;
        }
        if (resp.status >= 200 && resp.status < 300) {
          html = resp.body;
          ok = true;
        }
        break;
      }

      if (!ok || !html) {
        await redis.set(cacheKey, 'NONE', 'EX', 600).catch(() => undefined);
        res.status(204).send();
        return;
      }

      const preview = extractPreviewFromHtml(html, target.url);
      if (!preview) {
        await redis.set(cacheKey, 'NONE', 'EX', 600).catch(() => undefined);
        res.status(204).send();
        return;
      }

      await redis.set(cacheKey, JSON.stringify(preview), 'EX', CACHE_TTL_SEC).catch(() => undefined);
      res.status(200).json(preview);
    }),
  );

  return router;
}
