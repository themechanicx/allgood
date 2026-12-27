import pino, { type DestinationStream, type Logger } from 'pino';
import { stdSerializers } from 'pino-http';

export const LOG_REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
];

const SENSITIVE_HEADERS = new Set(['authorization', 'cookie', 'set-cookie']);

function redactHeaderMap(
  headers: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!headers) return headers;
  const redacted: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(headers)) {
    redacted[key] = SENSITIVE_HEADERS.has(key.toLowerCase()) ? '[REDACTED]' : value;
  }
  return redacted;
}

export interface CreateLoggerOptions {
  level?: string;
  destination?: DestinationStream;
}

export function createLogger(options: CreateLoggerOptions = {}): Logger {
  const pinoOptions = {
    level: options.level ?? 'info',
    redact: {
      paths: LOG_REDACT_PATHS,
      censor: '[REDACTED]',
    },
  };

  if (options.destination) {
    return pino(pinoOptions, options.destination);
  }
  return pino(pinoOptions);
}

export const httpLogSerializers = {
  req(req: Parameters<typeof stdSerializers.req>[0]) {
    const serialized = stdSerializers.req(req);
    const url =
      typeof serialized.url === 'string' && serialized.url.startsWith('/api/uploads/local/')
        ? `${serialized.url.split('?')[0]}?[REDACTED]`
        : serialized.url;
    return {
      ...serialized,
      url,
      headers: redactHeaderMap(serialized.headers),
    };
  },
  res(res: Parameters<typeof stdSerializers.res>[0]) {
    const serialized = stdSerializers.res(res);
    return {
      ...serialized,
      headers: redactHeaderMap(serialized.headers),
    };
  },
};
