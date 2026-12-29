import { describe, expect, it } from 'vitest';
import { buildPdfFromJpegs } from './pdfWriter';

describe('buildPdfFromJpegs', () => {
  it('emits a valid PDF-1.4 document embedding JPEG bytes', () => {
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
    const pdf = buildPdfFromJpegs([
      { jpegBytes: fakeJpeg, width: 600, height: 800 },
      { jpegBytes: fakeJpeg, width: 800, height: 600 },
    ]);
    const text = new TextDecoder('latin1').decode(pdf);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.includes('/Count 2')).toBe(true);
    expect(text.includes('/Filter /DCTDecode')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
  });

  it('rejects empty pages array', () => {
    expect(() => buildPdfFromJpegs([])).toThrow(/At least one page/);
  });
});
