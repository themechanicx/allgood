import crypto from 'node:crypto';
import { aiTextSchema, LIVE_DUB_LANGUAGES } from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import type { Redis } from 'ioredis';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { rateLimit } from '../../lib/rateLimit.js';
import { validate } from '../../lib/validate.js';

export interface AiRouterDeps {
  requireAuth: RequestHandler;
  redis?: Redis;
  fetchFn?: typeof fetch;
}

const LANG_NAME_TO_CODE = new Map<string, string>();
for (const lang of LIVE_DUB_LANGUAGES) {
  LANG_NAME_TO_CODE.set(lang.code.toLowerCase(), lang.code);
  LANG_NAME_TO_CODE.set(lang.label.toLowerCase(), lang.code);
  LANG_NAME_TO_CODE.set(lang.bcp47.toLowerCase(), lang.code);
}

function normalizeLangCode(raw: string | undefined, fallback: string): string {
  const clean = (raw ?? '').trim().toLowerCase();
  if (!clean) return fallback;
  const direct = LANG_NAME_TO_CODE.get(clean);
  if (direct) return direct;
  const prefix = clean.split(/[-_]/)[0] ?? '';
  if (/^[a-z]{2,3}$/.test(prefix)) return prefix;
  return fallback;
}

function detectScriptLang(text: string): string {
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
  if (/[\u0C00-\u0C7F]/.test(text)) return 'te';
  if (/[\u0980-\u09FF]/.test(text)) return 'bn';
  if (/[\u0A80-\u0AFF]/.test(text)) return 'gu';
  if (/[\u0A00-\u0A7F]/.test(text)) return 'pa';
  if (/[\u0600-\u06FF]/.test(text)) return 'ar';
  if (/[\u3040-\u30FF]/.test(text)) return 'ja';
  if (/[\uAC00-\uD7AF]/.test(text)) return 'ko';
  if (/[\u4E00-\u9FFF]/.test(text)) return 'zh';
  return 'en';
}

export function createAiRouter({
  requireAuth,
  redis,
  fetchFn = fetch,
}: AiRouterDeps): Router {
  const router = Router();
  router.use(requireAuth);

  const translateLimit = rateLimit(redis, 'translate', 120, 60, { scope: 'userOrIp' });
  const aiGenLimit = rateLimit(redis, 'ai:gen', 30, 60, { scope: 'userOrIp' });

  async function runGemini(prompt: string): Promise<string> {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new HttpError(
        503,
        'AI_NOT_CONFIGURED',
        'Optional AI helpers require GEMINI_API_KEY to be configured on the server',
      );
    }
    const resp = await fetchFn(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
        }),
        signal: AbortSignal.timeout(8000),
      },
    );
    if (!resp.ok) {
      throw new HttpError(502, 'AI_PROVIDER_ERROR', 'AI provider request failed');
    }
    const data = (await resp.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    return data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '';
  }

  router.get('/status', (_req, res) => {
    const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
    const hasLibre = Boolean(process.env.LIBRETRANSLATE_URL?.trim());
    res.status(200).json({
      enabled: hasGemini,
      translateReady: true,
      provider: hasGemini ? 'gemini' : hasLibre ? 'libretranslate' : 'mymemory',
    });
  });

  router.post(
    '/summarize',
    aiGenLimit,
    validate(aiTextSchema),
    asyncHandler(async (req, res) => {
      const { text } = req.body as { text: string };
      const result = await runGemini(`Summarize this chat text concisely in 2-3 bullet points:\n\n${text}`);
      res.status(200).json({ result });
    }),
  );

  router.post(
    '/translate',
    translateLimit,
    validate(aiTextSchema),
    asyncHandler(async (req, res) => {
      const { text, sourceLang, targetLang = 'en' } = req.body as {
        text: string;
        sourceLang?: string;
        targetLang?: string;
      };
      const target = normalizeLangCode(targetLang, 'en');
      const source =
        !sourceLang || sourceLang.trim().toLowerCase() === 'auto'
          ? detectScriptLang(text)
          : normalizeLangCode(sourceLang, detectScriptLang(text));

      if (source === target) {
        res.status(200).json({ result: text, provider: 'noop', cached: false });
        return;
      }

      const hash = crypto
        .createHash('sha256')
        .update(`${source}|${target}|${text}`)
        .digest('hex')
        .slice(0, 32);
      const cacheKey = `tr:${hash}`;

      if (redis) {
        try {
          const cached = await redis.get(cacheKey);
          if (cached) {
            res.status(200).json({ result: cached, provider: 'cache', cached: true });
            return;
          }
        } catch {
          // Ignore transient Redis cache read errors.
        }
      }

      let translated = '';
      let provider = 'fallback';
      const targetLabel =
        LIVE_DUB_LANGUAGES.find((l) => l.code === target)?.label ?? targetLang;

      // 1) Optional Gemini key if configured.
      if (process.env.GEMINI_API_KEY?.trim()) {
        try {
          translated = await runGemini(
            `Translate the following text to ${targetLabel}. Output only the translation:\n\n${text}`,
          );
          if (translated) provider = 'gemini';
        } catch {
          translated = '';
        }
      }

      // 2) Optional self-hosted LibreTranslate instance if configured.
      const libreUrl = process.env.LIBRETRANSLATE_URL?.trim();
      if (!translated && libreUrl) {
        try {
          const resp = await fetchFn(`${libreUrl.replace(/\/$/, '')}/translate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              q: text,
              source: sourceLang && sourceLang !== 'auto' ? source : 'auto',
              target,
              format: 'text',
            }),
            signal: AbortSignal.timeout(5000),
          });
          if (resp.ok) {
            const json = (await resp.json()) as { translatedText?: string };
            if (json.translatedText?.trim()) {
              translated = json.translatedText.trim();
              provider = 'libretranslate';
            }
          }
        } catch {
          translated = '';
        }
      }

      // 3) Zero-key public MyMemory fallback so Live Dub works out-of-the-box.
      if (!translated) {
        try {
          const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 500))}&langpair=${encodeURIComponent(`${source}|${target}`)}`;
          const resp = await fetchFn(url, { signal: AbortSignal.timeout(5000) });
          if (resp.ok) {
            const json = (await resp.json()) as {
              responseData?: { translatedText?: string };
              responseStatus?: number;
            };
            const candidate = json.responseData?.translatedText?.trim() ?? '';
            if (candidate && json.responseStatus !== 403 && json.responseStatus !== 429) {
              translated = candidate;
              provider = 'mymemory';
            }
          }
        } catch {
          translated = '';
        }
      }

      if (translated) {
        if (redis) {
          void redis.set(cacheKey, translated, 'EX', 86400).catch(() => undefined);
        }
        res.status(200).json({ result: translated, provider, cached: false });
        return;
      }

      // Never break a live call when external translation is temporarily unreachable.
      res.status(200).json({ result: text, provider: 'fallback', unavailable: true });
    }),
  );

  router.post(
    '/assist',
    aiGenLimit,
    validate(aiTextSchema),
    asyncHandler(async (req, res) => {
      const { text, instruction = 'Polish grammar and tone concisely' } = req.body as {
        text: string;
        instruction?: string;
      };
      const result = await runGemini(`${instruction}:\n\n${text}`);
      res.status(200).json({ result });
    }),
  );

  return router;
}
