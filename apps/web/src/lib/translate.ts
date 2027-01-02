'use client';

import { apiFetch } from './api';

const CLIENT_TRANSLATE_CACHE = new Map<string, string>();

interface TranslatorInstance {
  translate(input: string): Promise<string>;
  destroy?: () => void;
}

interface TranslatorGlobal {
  create(opts: { sourceLanguage: string; targetLanguage: string }): Promise<TranslatorInstance>;
}

async function translateDirectFromClient(
  text: string,
  source: string,
  target: string,
): Promise<{ result: string; provider: string } | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return null;

  // 1) Direct CORS-enabled Google Translate gtx from user's own IP (never blocked by shared Render NAT).
  try {
    const sl = source || 'auto';
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(target)}&dt=t&q=${encodeURIComponent(text.slice(0, 1500))}`;
    const resp = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (resp.ok) {
      const json: unknown = await resp.json();
      if (Array.isArray(json) && Array.isArray(json[0])) {
        const out = (json[0] as unknown[])
          .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
          .join('')
          .trim();
        if (out) return { result: out, provider: 'client-gtx' };
      }
    }
  } catch {
    // Try secondary CORS-enabled fallback below.
  }

  // 2) Direct MyMemory from user's own IP when explicit source differs from target.
  if (source !== 'auto' && source !== target) {
    try {
      const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 500))}&langpair=${encodeURIComponent(`${source}|${target}`)}&mt=1&de=support@allgoodchat.app`;
      const resp = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (resp.ok) {
        const json = (await resp.json()) as {
          responseData?: { translatedText?: string };
          responseStatus?: number;
        };
        const out = json.responseData?.translatedText?.trim() ?? '';
        if (out && json.responseStatus !== 403 && json.responseStatus !== 429) {
          return { result: out, provider: 'client-mymemory' };
        }
      }
    } catch {
      // Fall through to unavailable fallback.
    }
  }

  return null;
}

export async function translateText(
  text: string,
  targetLang: string,
  sourceLang = 'auto',
): Promise<{ result: string; provider: string; unavailable?: boolean }> {
  const trimmed = text.trim();
  if (!trimmed) return { result: '', provider: 'noop' };

  const target = targetLang.trim().toLowerCase().split(/[-_]/)[0] || 'en';
  const source = sourceLang.trim().toLowerCase().split(/[-_]/)[0] || 'auto';
  if (source !== 'auto' && source === target) {
    return { result: trimmed, provider: 'noop' };
  }

  const key = `${source}|${target}|${trimmed}`;
  const cached = CLIENT_TRANSLATE_CACHE.get(key);
  if (cached) return { result: cached, provider: 'memory' };

  // Prefer Chrome Built-in Translator API when available locally with explicit source.
  if (typeof window !== 'undefined' && source !== 'auto' && 'Translator' in window) {
    try {
      const api = (window as unknown as { Translator?: TranslatorGlobal }).Translator;
      if (api?.create) {
        const inst = await api.create({ sourceLanguage: source, targetLanguage: target });
        const out = await inst.translate(trimmed);
        inst.destroy?.();
        if (out?.trim()) {
          CLIENT_TRANSLATE_CACHE.set(key, out.trim());
          return { result: out.trim(), provider: 'on-device' };
        }
      }
    } catch {
      // Fall back to allgood? server zero-key translation route.
    }
  }

  let consentBlocked = false;
  try {
    const res = await apiFetch<{ result: string; provider?: string; unavailable?: boolean }>(
      '/api/ai/translate',
      {
        method: 'POST',
        body: JSON.stringify({ text: trimmed, sourceLang: source, targetLang: target }),
      },
    );
    const out = res.result?.trim() || trimmed;
    if (!res.unavailable && out) {
      CLIENT_TRANSLATE_CACHE.set(key, out);
      return {
        result: out,
        provider: res.provider ?? 'server',
        unavailable: false,
      };
    }
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : '';
    const status =
      typeof err === 'object' && err !== null && 'status' in err
        ? Number((err as { status?: unknown }).status ?? 0)
        : 0;
    if (code === 'CONSENT_WITHDRAWN' || status === 401 || status === 403) {
      consentBlocked = true;
    }
  }

  if (!consentBlocked) {
    const direct = await translateDirectFromClient(trimmed, source, target);
    if (direct?.result) {
      CLIENT_TRANSLATE_CACHE.set(key, direct.result);
      return { result: direct.result, provider: direct.provider, unavailable: false };
    }
  }

  return { result: trimmed, provider: 'fallback', unavailable: true };
}

let pendingSpeakTimer: ReturnType<typeof setTimeout> | null = null;

export function primeSpeechSynthesis(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    const synth = window.speechSynthesis;
    synth.getVoices?.();
    synth.resume?.();
  } catch {
    // Ignore speech synthesis errors on restricted browsers.
  }
}

export function stopSpeakingTranslated(): void {
  if (pendingSpeakTimer) {
    clearTimeout(pendingSpeakTimer);
    pendingSpeakTimer = null;
  }
  if (typeof window === 'undefined') return;
  try {
    window.RelayNative?.stopSpeaking?.();
  } catch {
    // Ignore native TTS cleanup errors.
  }
  if ('speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore browser TTS cleanup errors.
    }
  }
}

export function speakTranslated(text: string, bcp47Lang: string): void {
  if (typeof window === 'undefined') return;
  const trimmed = text.trim();
  if (!trimmed) return;
  // Android WebView does not expose window.speechSynthesis — use native Android TextToSpeech bridge.
  if (typeof window.RelayNative?.speakText === 'function') {
    try {
      window.RelayNative.speakText(trimmed, bcp47Lang);
      return;
    } catch {
      // Fall through to Web SpeechSynthesis if available.
    }
  }
  if (!('speechSynthesis' in window)) return;
  try {
    const synth = window.speechSynthesis;
    if (pendingSpeakTimer) {
      clearTimeout(pendingSpeakTimer);
      pendingSpeakTimer = null;
    }
    const doSpeak = () => {
      try {
        synth.resume?.();
        const utt = new SpeechSynthesisUtterance(trimmed);
        utt.lang = bcp47Lang;
        utt.rate = 1.05;
        const prefix = bcp47Lang.toLowerCase().split('-')[0] ?? 'en';
        const voices = synth.getVoices?.() ?? [];
        const matched =
          voices.find((v) => v.lang.toLowerCase() === bcp47Lang.toLowerCase()) ??
          voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
        if (matched) utt.voice = matched;
        synth.speak(utt);
      } catch {
        // Ignore speech synthesis errors on restricted browsers.
      }
    };
    const wasBusy = synth.speaking || synth.pending;
    if (wasBusy) {
      synth.cancel();
      // Chromium/Electron drops audio when speak() runs synchronously after cancel().
      pendingSpeakTimer = setTimeout(() => {
        pendingSpeakTimer = null;
        doSpeak();
      }, 40);
    } else {
      doSpeak();
    }
  } catch {
    // Ignore speech synthesis errors on restricted browsers.
  }
}
