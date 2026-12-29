export interface PdfJpegPage {
  jpegBytes: Uint8Array;
  width: number;
  height: number;
}

/**
 * Pure TypeScript PDF 1.4 builder that embeds one or more JPEG scans as DCTDecode XObjects.
 * Zero external dependencies — produces valid PDF bytes readable by browsers and desktop viewers.
 */
export function buildPdfFromJpegs(pages: PdfJpegPage[]): Uint8Array {
  if (pages.length === 0) {
    throw new Error('At least one page is required to build a PDF');
  }

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0]; // 1-indexed object offsets; slot 0 unused
  let byteLength = 0;

  const pushBytes = (data: Uint8Array) => {
    chunks.push(data);
    byteLength += data.byteLength;
  };

  const pushText = (text: string) => {
    pushBytes(encoder.encode(text));
  };

  const startObj = (objNum: number) => {
    offsets[objNum] = byteLength;
    pushText(`${objNum} 0 obj\n`);
  };

  const endObj = () => {
    pushText('\nendobj\n');
  };

  pushText('%PDF-1.4\n%\u00FF\u00FF\u00FF\u00FF\n');

  // Object numbering:
  // 1: Catalog, 2: Pages
  // For each page i (0-based):
  //   pageObj = 3 + i * 3
  //   contentObj = 4 + i * 3
  //   imgObj = 5 + i * 3
  const pageObjIds = pages.map((_, i) => 3 + i * 3);

  startObj(1);
  pushText('<< /Type /Catalog /Pages 2 0 R >>');
  endObj();

  startObj(2);
  pushText(`<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  endObj();

  for (let i = 0; i < pages.length; i += 1) {
    const page = pages[i]!;
    const pageObj = 3 + i * 3;
    const contentObj = 4 + i * 3;
    const imgObj = 5 + i * 3;

    // Fit scanned page inside standard A4 points (595 x 842) preserving aspect ratio
    const maxW = 595;
    const maxH = 842;
    const ratio = Math.min(maxW / Math.max(1, page.width), maxH / Math.max(1, page.height));
    const drawW = Math.round(page.width * ratio);
    const drawH = Math.round(page.height * ratio);
    const x = Math.round((maxW - drawW) / 2);
    const y = Math.round((maxH - drawH) / 2);

    const streamCmd = `q\n${drawW} 0 0 ${drawH} ${x} ${y} cm\n/Im${i} Do\nQ\n`;
    const streamBytes = encoder.encode(streamCmd);

    startObj(pageObj);
    pushText(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${maxW} ${maxH}] /Resources << /XObject << /Im${i} ${imgObj} 0 R >> >> /Contents ${contentObj} 0 R >>`,
    );
    endObj();

    startObj(contentObj);
    pushText(`<< /Length ${streamBytes.byteLength} >>\nstream\n`);
    pushBytes(streamBytes);
    pushText('endstream');
    endObj();

    startObj(imgObj);
    pushText(
      `<< /Type /XObject /Subtype /Image /Width ${Math.max(1, Math.round(page.width))} /Height ${Math.max(1, Math.round(page.height))} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpegBytes.byteLength} >>\nstream\n`,
    );
    pushBytes(page.jpegBytes);
    pushText('\nendstream');
    endObj();
  }

  const totalObjs = 2 + pages.length * 3;
  const xrefOffset = byteLength;
  pushText(`xref\n0 ${totalObjs + 1}\n`);
  pushText('0000000000 65535 f \n');
  for (let objNum = 1; objNum <= totalObjs; objNum += 1) {
    const off = String(offsets[objNum] ?? 0).padStart(10, '0');
    pushText(`${off} 00000 n \n`);
  }
  pushText(`trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const out = new Uint8Array(byteLength);
  let cursor = 0;
  for (const chunk of chunks) {
    out.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  return out;
}
