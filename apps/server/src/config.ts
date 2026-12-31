import { z } from 'zod';

function parseBooleanEnv(defaultValue: boolean) {
  return z.preprocess((val) => {
    if (val === undefined || val === '') return defaultValue;
    if (typeof val === 'boolean') return val;
    if (typeof val === 'string') {
      const lower = val.trim().toLowerCase();
      if (lower === 'true') return true;
      if (lower === 'false') return false;
    }
    return val;
  }, z.boolean());
}

function parseTrustProxyEnv(defaultValue: number) {
  return z.preprocess((val) => {
    if (val === undefined || val === '') return defaultValue;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (!/^\d+$/.test(trimmed)) return val;
      return Number.parseInt(trimmed, 10);
    }
    return val;
  }, z.number().int().nonnegative('TRUST_PROXY must be a non-negative integer hop count'));
}

const optionalNonEmptyString = z.preprocess(
  (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
  z.string().trim().min(1).optional(),
);

const configSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    USE_IN_MEMORY_DB: parseBooleanEnv(false),
    MONGO_URL: optionalNonEmptyString,
    REDIS_URL: optionalNonEmptyString,
    JWT_ACCESS_SECRET: z
      .string({ required_error: 'JWT_ACCESS_SECRET is required' })
      .min(16, 'JWT_ACCESS_SECRET must be at least 16 characters'),
    JWT_REFRESH_SECRET: z
      .string({ required_error: 'JWT_REFRESH_SECRET is required' })
      .min(16, 'JWT_REFRESH_SECRET must be at least 16 characters'),
    WEB_ORIGIN: z
      .string({ required_error: 'WEB_ORIGIN is required' })
      .trim()
      .url('WEB_ORIGIN must be a valid URL'),
    DEMO_BOT_ENABLED: parseBooleanEnv(true),
    TRUST_PROXY: parseTrustProxyEnv(0),

    // Optional Phase 2: Cloudflare R2 (falls back to Mongo UploadBlob with HMAC-signed URLs when unset).
    R2_ENDPOINT: optionalNonEmptyString,
    R2_ACCESS_KEY_ID: optionalNonEmptyString,
    R2_SECRET_ACCESS_KEY: optionalNonEmptyString,
    R2_BUCKET: optionalNonEmptyString,
    R2_PUBLIC_URL: optionalNonEmptyString,
    SERVER_PUBLIC_URL: optionalNonEmptyString,

    // Optional Phase 3-4: Metered.ca or static TURN credentials (falls back to public STUN when unset).
    METERED_APP_NAME: optionalNonEmptyString,
    METERED_API_KEY: optionalNonEmptyString,
    TURN_URL: optionalNonEmptyString,
    TURN_USERNAME: optionalNonEmptyString,
    TURN_CREDENTIAL: optionalNonEmptyString,

    // Optional Phase 5: Web Push VAPID keys (notifications disabled gracefully when unset).
    VAPID_PUBLIC_KEY: optionalNonEmptyString,
    VAPID_PRIVATE_KEY: optionalNonEmptyString,
    VAPID_SUBJECT: optionalNonEmptyString,

    // Optional Native Android/iOS FCM HTTP v1 service account JSON (raw or base64).
    FIREBASE_SERVICE_ACCOUNT_JSON: optionalNonEmptyString,

    // Optional Google OAuth 2.0 Web Client ID (Google Sign-In returns 503 honestly when unset).
    GOOGLE_CLIENT_ID: optionalNonEmptyString,
  })
  .superRefine((val, ctx) => {
    if (val.USE_IN_MEMORY_DB && val.NODE_ENV === 'production') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['USE_IN_MEMORY_DB'],
        message: 'USE_IN_MEMORY_DB=true is strictly forbidden when NODE_ENV=production',
      });
    }

    if (!val.USE_IN_MEMORY_DB) {
      if (!val.MONGO_URL) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['MONGO_URL'],
          message: 'MONGO_URL is required when USE_IN_MEMORY_DB is false',
        });
      }
      if (!val.REDIS_URL) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['REDIS_URL'],
          message: 'REDIS_URL is required when USE_IN_MEMORY_DB is false',
        });
      }
    }
  });

export type AppConfig = z.infer<typeof configSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = configSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  if (
    parsed.data.NODE_ENV === 'production' &&
    (parsed.data.JWT_ACCESS_SECRET.length < 32 || parsed.data.JWT_REFRESH_SECRET.length < 32)
  ) {
    console.warn(
      '[security] JWT_ACCESS_SECRET / JWT_REFRESH_SECRET should be at least 32 characters in production',
    );
  }
  return parsed.data;
}
