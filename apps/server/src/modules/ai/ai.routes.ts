import { aiTextSchema } from '@chat/shared';
import { Router, type RequestHandler } from 'express';
import { asyncHandler, HttpError } from '../../lib/errors.js';
import { validate } from '../../lib/validate.js';

export function createAiRouter({ requireAuth }: { requireAuth: RequestHandler }): Router {
  const router = Router();
  router.use(requireAuth);

  async function runGemini(prompt: string): Promise<string> {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new HttpError(
        503,
        'AI_NOT_CONFIGURED',
        'Optional AI helpers require GEMINI_API_KEY to be configured on the server',
      );
    }
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
        }),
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
    res.status(200).json({
      enabled: Boolean(process.env.GEMINI_API_KEY?.trim()),
      provider: 'gemini',
    });
  });

  router.post(
    '/summarize',
    validate(aiTextSchema),
    asyncHandler(async (req, res) => {
      const { text } = req.body as { text: string };
      const result = await runGemini(`Summarize this chat text concisely in 2-3 bullet points:\n\n${text}`);
      res.status(200).json({ result });
    }),
  );

  router.post(
    '/translate',
    validate(aiTextSchema),
    asyncHandler(async (req, res) => {
      const { text, targetLang = 'English' } = req.body as { text: string; targetLang?: string };
      const result = await runGemini(`Translate the following text to ${targetLang}. Output only the translation:\n\n${text}`);
      res.status(200).json({ result });
    }),
  );

  router.post(
    '/assist',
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
