import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

function buildRedirect(reqUrl: string, title: string, text: string, url: string) {
  const combined = [title, text, url].filter(Boolean).join('\n').trim().slice(0, 2000);
  const dest = new URL('/chat', reqUrl);
  if (combined) {
    dest.searchParams.set('shareText', combined);
  }
  return NextResponse.redirect(dest, 303);
}

export async function GET(req: Request) {
  const parsed = new URL(req.url);
  return buildRedirect(
    req.url,
    parsed.searchParams.get('title') ?? '',
    parsed.searchParams.get('text') ?? '',
    parsed.searchParams.get('url') ?? '',
  );
}

export async function POST(req: Request) {
  try {
    const form = await req.formData();
    return buildRedirect(
      req.url,
      String(form.get('title') ?? ''),
      String(form.get('text') ?? ''),
      String(form.get('url') ?? ''),
    );
  } catch {
    return NextResponse.redirect(new URL('/chat', req.url), 303);
  }
}
