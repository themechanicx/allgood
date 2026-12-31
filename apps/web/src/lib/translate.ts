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
    }
    return {
      result: out,
      provider: res.provider ?? 'server',
      unavailable: res.unavailable,
    };
  } catch {
    return { result: trimmed, provider: 'fallback', unavailable: true };
  }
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

export function speakTranslated(text: string, bcp47Lang: string): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  const trimmed = text.trim();
  if (!trimmed) return;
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
