import crypto from 'node:crypto';
import type http from 'node:http';
import type { LinkPreviewDTO } from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { consumeRateLimit } from '../../lib/rateLimit.js';
import { assertSafePublicUrl, isBlockedIp, pinnedRequest } from '../../lib/ssrf.js';

export { assertSafePublicUrl, isBlockedIp };

const MAX_BYTES = 200 * 1024;
const CACHE_TTL_SEC = 3600;
const MAX_REDIRECTS = 2;

function pinnedGet(
  url: URL,
  pinnedIp: string,
  family: 4 | 6,
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return pinnedRequest(url, pinnedIp, family, {
    method: 'GET',
    timeoutMs: 4500,
    maxBytes: MAX_BYTES,
    requireHtml: true,
    headers: {
      'User-Agent': 'AllGoodBot/1.0 (+https://allgood-chat.vercel.app)',
      Accept: 'text/html,application/xhtml+xml',
    },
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
