import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { HttpError } from './errors.js';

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
    // Deprecated IPv4-compatible IPv6 (::/96, e.g., ::7f00:1)
    const isIpv4Compatible = h.slice(0, 6).every((g) => g === 0);
    if (isZero || isLoopback || isIpv4Compatible) return true;
    // fc00::/7 (ULA), fe80::/10 (link-local), ff00::/8 (multicast)
    if ((h[0]! & 0xfe00) === 0xfc00) return true;
    if ((h[0]! & 0xffc0) === 0xfe80) return true;
    if ((h[0]! & 0xff00) === 0xff00) return true;
    // 64:ff9b::/96 (NAT64), 2002::/16 (6to4), 2001:0000::/32 (Teredo), 2001:db8::/32 (docs)
    if (h[0] === 0x0064 && h[1] === 0xff9b) return true;
    if (h[0] === 0x2002) return true;
    if (h[0] === 0x2001 && h[1] === 0x0000) return true;
    if (h[0] === 0x2001 && h[1] === 0x0db8) return true;
    return false;
  }
  return true;
}

export interface AssertSafePublicUrlOptions {
  requireHttps?: boolean;
  skipDnsLookup?: boolean;
}

export async function assertSafePublicUrl(
  rawUrl: string,
  options: AssertSafePublicUrlOptions = {},
): Promise<{ url: URL; pinnedIp: string; family: 4 | 6 }> {
  if (rawUrl.length > 2048) {
    throw new HttpError(400, 'INVALID_URL', 'URL is too long');
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new HttpError(400, 'INVALID_URL', 'Invalid URL');
  }
  if (options.requireHttps) {
    if (parsed.protocol !== 'https:') {
      throw new HttpError(400, 'INVALID_URL', 'Only https URLs are supported');
    }
  } else if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new HttpError(400, 'INVALID_URL', 'Only http and https URLs are supported');
  }
  if (parsed.username || parsed.password) {
    throw new HttpError(400, 'INVALID_URL', 'URL credentials are not allowed');
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    throw new HttpError(400, 'BLOCKED_PORT', 'Non-standard destination ports are blocked');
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
  if (options.skipDnsLookup) {
    return { url: parsed, pinnedIp: '', family: 4 };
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

export function pinnedRequest(
  url: URL,
  pinnedIp: string,
  family: 4 | 6,
  options: {
    method: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
    maxBytes?: number;
    requireHtml?: boolean;
  },
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  const maxBytes = options.maxBytes ?? 200 * 1024;
  return new Promise((resolve, reject) => {
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.request(
      url,
      {
        method: options.method,
        timeout: options.timeoutMs ?? 4500,
        headers: options.headers,
        ...(pinnedIp
          ? {
              lookup: (_hostname, _opts, cb) => {
                cb(null, pinnedIp, family);
              },
            }
          : {}),
      },
      (resp) => {
        const status = resp.statusCode ?? 0;
        const headers = resp.headers;
        if (status >= 300 && status < 400) {
          resp.resume();
          resolve({ status, headers, body: '' });
          return;
        }
        if (options.requireHtml) {
          const ct = String(headers['content-type'] ?? '').toLowerCase();
          if (!ct.includes('text/html') && !ct.includes('application/xhtml+xml')) {
            resp.resume();
            resolve({ status, headers, body: '' });
            return;
          }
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
          const remaining = maxBytes - total;
          if (remaining <= 0) {
            resp.destroy();
            finish();
            return;
          }
          chunks.push(chunk.length > remaining ? chunk.subarray(0, remaining) : chunk);
          total += Math.min(chunk.length, remaining);
          if (total >= maxBytes) {
            resp.destroy();
            finish();
          }
        });
        resp.on('end', finish);
        resp.on('close', finish);
        resp.on('error', (err) => {
          if (!done) {
            done = true;
            reject(err);
          }
        });
      },
    );
    req.on('timeout', () => {
      req.destroy(new Error('timeout'));
    });
    req.on('error', reject);
    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}
