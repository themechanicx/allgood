import { z } from 'zod';

const nonEmptyId = z.string().trim().min(1);
const groupName = z.string().trim().min(1).max(50);

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export function normalizePhone(raw: string): string | null {
  const cleaned = raw.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return null;
  if (cleaned.startsWith('00')) {
    const rest = cleaned.slice(2);
    return /^[1-9]\d{7,14}$/.test(rest) ? `+${rest}` : null;
  }
  if (cleaned.startsWith('+')) {
    const rest = cleaned.slice(1);
    return /^[1-9]\d{7,14}$/.test(rest) ? `+${rest}` : null;
  }
  if (/^0[1-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned.slice(1)}`;
  }
  if (/^[1-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }
  if (/^[1-9]\d{10,14}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  return null;
}

export function combineCountryAndPhone(countryCode: string, rawInput: string): string {
  const trimmed = rawInput.trim();
  if (trimmed.startsWith('+') || trimmed.startsWith('00')) {
    return trimmed;
  }
  const digits = trimmed.replace(/\D/g, '').replace(/^0+/, '');
  return digits ? `${countryCode}${digits}` : '';
}

export const phoneSchema = z
  .string()
  .trim()
  .transform((val, ctx) => {
    const norm = normalizePhone(val);
    if (!norm) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Enter a valid phone number (with country code or 10-digit Indian mobile)',
      });
      return z.NEVER;
    }
    return norm;
  });

const optionalEmail = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  z.string().trim().email().toLowerCase().optional(),
);

const optionalPhone = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  phoneSchema.optional(),
);

export const DPDP_NOTICE_VERSION = 'dpdp-2025-v1';

export const registerSchema = z
  .object({
    email: optionalEmail,
    phone: optionalPhone,
    password: z.string().min(8).max(128),
    name: z.string().trim().min(1).max(50),
    dpdpConsentAccepted: z.boolean().optional(),
    dpdpNoticeVersion: z.string().trim().min(1).max(32).optional(),
    ageConfirmed18Plus: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
    if (!v.email && !v.phone) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['phone'],
        message: 'Provide a phone number or email address',
      });
    }
  });

export const loginSchema = z
  .object({
    email: optionalEmail,
    phone: optionalPhone,
    identifier: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().trim().min(1).max(160).optional(),
    ),
    password: z.string().min(1),
    twoStepPin: z
      .string()
      .regex(/^\d{6}$/)
      .optional(),
  })
  .superRefine((v, ctx) => {
    if (!v.email && !v.phone && !v.identifier) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['phone'],
        message: 'Enter your phone number or email address',
      });
    }
  });

export const twoStepEnableSchema = z.object({
  pin: z.string().regex(/^\d{6}$/, 'PIN must be exactly 6 digits'),
  currentPassword: z.string().min(1),
});

export const twoStepDisableSchema = z.object({
  currentPassword: z.string().min(1),
});

export const passkeyRegisterSchema = z.object({
  challengeId: nonEmptyId,
  credentialId: z.string().trim().min(8).max(1024),
  publicKeySpki: z.string().trim().min(16).max(4096),
  label: z.string().trim().min(1).max(60).default('Passkey'),
});

export const passkeyLoginOptionsSchema = z.object({
  identifier: z.string().trim().min(1).max(160),
});

export const passkeyLoginSchema = z.object({
  challengeId: nonEmptyId,
  credentialId: z.string().trim().min(8).max(1024),
  authenticatorData: z.string().min(16).max(4096),
  clientDataJSON: z.string().min(16).max(8192),
  signature: z.string().min(16).max(2048),
});

export const googleAuthSchema = z.object({
  idToken: z.string().trim().min(20).max(8192),
});

export const phoneLookupSchema = z.object({
  phones: z.array(z.string().trim().min(4).max(32)).min(1).max(200),
});

export const addContactByPhoneSchema = z.object({
  phone: phoneSchema,
  displayName: z.string().trim().max(60).optional(),
});

export const privacySettingsSchema = z.object({
  showLastSeen: z.enum(['everyone', 'contacts', 'nobody']).optional(),
  sendReadReceipts: z.boolean().optional(),
  profilePhoto: z.enum(['everyone', 'contacts', 'nobody']).optional(),
  about: z.enum(['everyone', 'contacts', 'nobody']).optional(),
  groupAdd: z.enum(['everyone', 'contacts', 'nobody']).optional(),
  silenceUnknownCallers: z.boolean().optional(),
  relayCallsOnly: z.boolean().optional(),
  disableLinkPreviews: z.boolean().optional(),
  hideMessagePreview: z.boolean().optional(),
  defaultSecretChats: z.boolean().optional(),
  scamShieldEnabled: z.boolean().optional(),
  blockUnknownScreenShare: z.boolean().optional(),
});

export const setGuardianSchema = z.object({
  guardianUserId: nonEmptyId.nullable(),
});

export const scamAlertSchema = z.object({
  source: z.enum(['call', 'message']),
  category: z.enum([
    'digital_arrest',
    'otp_remote_access',
    'upi_payment_trap',
    'malicious_link',
  ]),
  score: z.number().int().min(1).max(100),
  signals: z.array(z.string().trim().min(1).max(140)).max(6).default([]),
  excerpt: z.string().trim().max(400).default(''),
  suspectUserId: nonEmptyId.optional(),
  conversationId: nonEmptyId.optional(),
  callId: z.string().trim().min(1).max(120).optional(),
});

export const autoBackupModeSchema = z.enum(['off', 'daily', 'weekly']);

export const cloudBackupInputSchema = z.object({
  autoBackup: autoBackupModeSchema.optional(),
});

export const backupContactSchema = z.object({
  userId: z.string().trim().min(1),
  name: z.string().trim().min(1).max(80),
  phone: z.string().trim().max(32).nullable().optional(),
  email: z.string().trim().max(160).nullable().optional(),
  username: z.string().trim().max(40).nullable().optional(),
});

export const backupInviteSchema = z.object({
  phone: z.string().trim().min(4).max(32),
  displayName: z.string().trim().max(60).nullable().optional(),
  status: z.enum(['pending', 'accepted']).default('pending'),
});

export const backupConversationSchema = z.object({
  conversationId: z.string().trim().min(1).max(64),
  type: z.enum(['direct', 'group']),
  name: z.string().max(120).nullable().optional(),
  memberIds: z.array(z.string().max(64)).max(60),
  updatedAt: z.string().max(40),
  messages: z
    .array(
      z.object({
        id: z.string().max(64),
        senderId: z.string().max(64).nullable(),
        type: z.string().max(32),
        text: z.string().max(4000),
        createdAt: z.string().max(40),
      }),
    )
    .max(500),
});

export const restoreBackupSchema = z.object({
  version: z.literal(1),
  exportedAt: z.string().max(40),
  profile: z
    .object({
      name: z.string().trim().min(1).max(50).optional(),
      bio: z.string().trim().max(160).nullable().optional(),
      websiteLink: z
        .string()
        .trim()
        .max(240)
        .refine((u) => u === '' || /^https?:\/\//i.test(u), 'Website link must use http:// or https://')
        .nullable()
        .optional(),
      privacy: privacySettingsSchema.optional(),
    })
    .optional(),
  contacts: z.array(backupContactSchema).max(500).default([]),
  pendingInvites: z.array(backupInviteSchema).max(500).default([]),
  starredMessageIds: z.array(z.string().trim().min(1)).max(500).default([]),
  conversations: z.array(backupConversationSchema).max(200).optional(),
});

export const locationInputSchema = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  label: z.string().trim().max(120).nullable().optional(),
  liveMinutes: z.union([z.literal(15), z.literal(60)]).optional(),
});

export const liveLocationUpdateSchema = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
});

export const eventInputSchema = z.object({
  title: z.string().trim().min(1).max(100),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime().nullable().optional(),
  allowGuests: z.boolean().optional(),
  location: z.string().trim().max(120).nullable().optional(),
  description: z.string().trim().max(400).nullable().optional(),
});

export const rsvpSchema = z.object({
  status: z.enum(['going', 'maybe', 'declined']),
  withGuest: z.boolean().optional(),
});

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]{3,24}$/, 'Username must be 3-24 lowercase letters, numbers, or underscores');

export const contactCardInputSchema = z.object({
  userId: nonEmptyId,
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().max(160).nullable().optional(),
  avatarUrl: z.string().trim().max(1024).nullable().optional(),
});

export const stickerInputSchema = z.object({
  packId: z.string().trim().min(1).max(40),
  stickerId: z.string().trim().min(1).max(60),
  emoji: z.string().trim().min(1).max(16),
  label: z.string().trim().min(1).max(60),
});

export const forwardMessageSchema = z.object({
  targetConversationIds: z.array(nonEmptyId).min(1).max(5),
});

export const markUnreadSchema = z.object({
  unread: z.boolean(),
});

export const createReportSchema = z.object({
  targetType: z.enum(['user', 'message', 'conversation', 'story', 'channel']),
  targetId: nonEmptyId,
  reason: z.enum(['spam', 'harassment', 'inappropriate', 'scam', 'other']),
  details: z.string().trim().max(500).default(''),
});

export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(1).max(50).optional(),
    username: usernameSchema.nullable().optional(),
    email: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z
        .string()
        .trim()
        .toLowerCase()
        .email('Enter a valid email address')
        .max(254)
        .refine((e) => !e.endsWith('@phone.relay.local'), 'Enter a valid personal email address')
        .optional(),
    ),
    phone: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
      phoneSchema.nullable().optional(),
    ),
    websiteLink: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
      z
        .string()
        .trim()
        .url()
        .max(240)
        .refine((u) => /^https?:\/\//i.test(u), 'Website link must use http:// or https://')
        .nullable()
        .optional(),
    ),
    avatarKey: z.string().trim().min(1).max(512).nullable().optional(),
    bio: z.string().trim().max(160).nullable().optional(),
    privacy: privacySettingsSchema.optional(),
  })
  .refine(
    (v) =>
      v.name !== undefined ||
      v.username !== undefined ||
      v.email !== undefined ||
      v.phone !== undefined ||
      v.websiteLink !== undefined ||
      v.avatarKey !== undefined ||
      v.bio !== undefined ||
      v.privacy !== undefined,
    {
      message: 'Provide at least one profile field to update',
    },
  );

export const mergeAccountSchema = z
  .object({
    identifier: z.string().trim().min(1).max(254).optional(),
    password: z.string().min(1).max(128).optional(),
    twoStepPin: z
      .string()
      .regex(/^\d{6}$/, 'PIN must be exactly 6 digits')
      .optional(),
    googleIdToken: z.string().min(10).max(4096).optional(),
  })
  .superRefine((v, ctx) => {
    const hasCreds = Boolean(v.identifier && v.password);
    const hasGoogle = Boolean(v.googleIdToken);
    if (!hasCreds && !hasGoogle) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide either the other account email/phone + password or a Google sign-in token',
      });
    }
  });

export const groupSettingsSchema = z
  .object({
    onlyAdminsCanPost: z.boolean().optional(),
    requireApproval: z.boolean().optional(),
    rotateInviteCode: z.boolean().optional(),
  })
  .refine(
    (v) =>
      v.onlyAdminsCanPost !== undefined ||
      v.requireApproval !== undefined ||
      v.rotateInviteCode !== undefined,
    { message: 'Provide at least one group setting to update' },
  );

export const contactInputSchema = z.object({
  userId: nonEmptyId,
});

export const closeFriendsSchema = z.object({
  userIds: z.array(nonEmptyId).max(200),
});

export const createStorySchema = z
  .object({
    kind: z.enum(['text', 'image', 'video', 'audio']),
    text: z.string().trim().max(500).default(''),
    backgroundGradient: z.string().trim().min(1).max(160).default('from-emerald-600 to-teal-700'),
    mediaKey: z.string().trim().min(1).max(512).optional(),
    mediaMime: z.string().trim().min(1).max(128).optional(),
    stickerOverlay: z.string().trim().max(16).optional(),
    musicLabel: z.string().trim().max(80).optional(),
    privacy: z
      .enum(['everyone', 'contacts', 'contacts_except', 'only_share_with', 'close_friends'])
      .default('contacts'),
    excludedUserIds: z.array(nonEmptyId).max(200).optional(),
    allowedUserIds: z.array(nonEmptyId).max(200).optional(),
    mentionedUserIds: z.array(nonEmptyId).max(20).optional(),
    albumName: z.string().trim().max(40).optional(),
    ttlHours: z.union([z.literal(6), z.literal(12), z.literal(24), z.literal(48)]).default(24),
    publishAt: z.string().datetime().optional(),
    channelId: nonEmptyId.optional(),
  })
  .superRefine((v, ctx) => {
    if (v.kind === 'text' && v.text.length === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['text'], message: 'Story text is required' });
    }
    if ((v.kind === 'image' || v.kind === 'video' || v.kind === 'audio') && !v.mediaKey) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['mediaKey'],
        message: 'Media is required for image, video, or voice stories',
      });
    }
  });

export const storyReactSchema = z.object({
  emoji: z.string().trim().min(1).max(16),
});

export const storyReplySchema = z.object({
  text: z.string().trim().min(1).max(1000),
});

export const channelCategorySchema = z.enum([
  'general',
  'news',
  'tech',
  'sports',
  'entertainment',
  'education',
  'lifestyle',
]);

export const createChannelSchema = z.object({
  handle: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{3,30}$/, 'Handle must be 3-30 lowercase letters, numbers, or underscores'),
  title: z.string().trim().min(1).max(60),
  description: z.string().trim().max(300).default(''),
  category: channelCategorySchema.default('general'),
  isPublic: z.boolean().default(true),
  allowComments: z.boolean().default(true),
});

export const updateChannelSchema = z.object({
  title: z.string().trim().min(1).max(60).optional(),
  description: z.string().trim().max(300).optional(),
  category: channelCategorySchema.optional(),
  isPublic: z.boolean().optional(),
  allowComments: z.boolean().optional(),
});

export const channelCommentSchema = z.object({
  text: z.string().trim().min(1).max(500),
});

export const createCommunitySchema = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(300).default(''),
  isPublic: z.boolean().default(false),
  requireApproval: z.boolean().default(false),
});

export const createTopicSchema = z.object({
  name: z.string().trim().min(1).max(40),
  description: z.string().trim().max(160).optional(),
});

export const createDirectSchema = z.object({
  userId: nonEmptyId,
});

export const createGroupSchema = z.object({
  name: groupName,
  memberIds: z.array(nonEmptyId).min(1).max(49),
});

export const renameGroupSchema = z.object({
  name: groupName,
});

export const updateGroupSchema = z
  .object({
    name: groupName.optional(),
    avatarKey: z.string().trim().min(1).max(512).nullable().optional(),
  })
  .refine((v) => v.name !== undefined || v.avatarKey !== undefined, {
    message: 'Provide name or avatarKey to update',
  });

export const addMembersSchema = z.object({
  userIds: z.array(nonEmptyId).min(1).max(49),
});

export const pinMessageSchema = z.object({
  messageId: nonEmptyId.nullable(),
});

export const uploadKindSchema = z.enum(['attachment', 'avatar', 'voice']);

export const presignUploadSchema = z.object({
  kind: uploadKindSchema,
  fileName: z.string().trim().min(1).max(255),
  mime: z.string().trim().min(1).max(128),
  size: z.number().int().positive().max(MAX_UPLOAD_BYTES),
});

export const attachmentInputSchema = z.object({
  key: z.string().trim().min(1).max(512),
  name: z.string().trim().min(1).max(255),
  size: z.number().int().positive().max(MAX_UPLOAD_BYTES),
  mime: z.string().trim().min(1).max(128),
  durationSec: z.number().finite().min(0).max(3600).optional(),
  isVideoNote: z.boolean().optional(),
  transcript: z.string().trim().max(2000).nullable().optional(),
});

export const pollInputSchema = z.object({
  question: z.string().trim().min(1).max(200),
  options: z.array(z.string().trim().min(1).max(100)).min(2).max(8),
  allowMultiple: z.boolean().default(false),
});

export const checklistInputSchema = z.object({
  title: z.string().trim().min(1).max(120),
  items: z.array(z.string().trim().min(1).max(140)).min(1).max(30),
});

export const checklistActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('toggle'),
    itemId: nonEmptyId,
  }),
  z.object({
    action: z.literal('add'),
    text: z.string().trim().min(1).max(140),
  }),
  z.object({
    action: z.literal('remove'),
    itemId: nonEmptyId,
  }),
]);

export const conversationMetaSchema = z
  .object({
    pinned: z.boolean().optional(),
    archived: z.boolean().optional(),
    folder: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
      z.string().trim().min(1).max(24).nullable().optional(),
    ),
    locked: z.boolean().optional(),
    mutedUntil: z.string().datetime().nullable().optional(),
    favorite: z.boolean().optional(),
    notifyMode: z.enum(['all', 'highlights']).optional(),
    mediaVisibility: z.enum(['default', 'yes', 'no']).optional(),
  })
  .refine(
    (v) =>
      v.pinned !== undefined ||
      v.archived !== undefined ||
      v.folder !== undefined ||
      v.locked !== undefined ||
      v.mutedUntil !== undefined ||
      v.favorite !== undefined ||
      v.notifyMode !== undefined ||
      v.mediaVisibility !== undefined,
    { message: 'Provide at least one conversation meta field to update' },
  );

export const memberTagSchema = z.object({
  tag: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().max(24).nullable(),
  ),
});

export const createBroadcastSchema = z.object({
  name: z.string().trim().min(1).max(60),
  recipientIds: z.array(nonEmptyId).min(1).max(50),
});

export const sendBroadcastSchema = z.object({
  text: z.string().trim().min(1).max(4000),
});

export const createCallLinkSchema = z.object({
  title: z.string().trim().min(1).max(80),
  kind: z.enum(['audio', 'video']).default('video'),
  scheduledFor: z.string().datetime().nullable().optional(),
  conversationId: nonEmptyId.nullable().optional(),
});

export const disappearingTimerSchema = z.object({
  ttlSeconds: z.union([z.literal(0), z.literal(86400), z.literal(604800), z.literal(7776000)]).nullable(),
});

export const updateFoldersSchema = z.object({
  folders: z.array(z.string().trim().min(1).max(24)).max(10),
});

export const createReminderSchema = z.object({
  remindAt: z.string().datetime(),
  note: z.string().trim().max(160).default(''),
});

export const publicEcJwkSchema = z
  .object({
    kty: z.literal('EC'),
    crv: z.literal('P-256'),
    x: z.string().min(10).max(200),
    y: z.string().min(10).max(200),
  })
  .strict();

export const registerDeviceKeySchema = z.object({
  deviceId: z.string().trim().min(4).max(120),
  deviceLabel: z.string().trim().min(1).max(80).default('Browser'),
  publicKeyJwk: publicEcJwkSchema,
});

export const encryptedPayloadSchema = z.object({
  version: z.literal(1),
  alg: z.literal('ECDH-P256-HKDF-AES256GCM'),
  senderDeviceId: z.string().trim().min(1).max(120),
  senderPublicKeyJwk: publicEcJwkSchema,
  recipientDeviceId: z.string().trim().min(1).max(120),
  recipientPublicKeyJwk: publicEcJwkSchema,
  saltB64: z.string().min(16).max(200),
  ivB64: z.string().min(12).max(100),
  ciphertextB64: z.string().min(16).max(60_000),
});

export const vaultInputSchema = z.object({
  spotlightMode: z.boolean().default(true),
  watermark: z.boolean().default(true),
  maxViews: z.number().int().min(1).max(20).nullable().optional(),
  ttlMinutes: z.number().int().min(1).max(43_200).nullable().optional(),
  lockOnCapture: z.boolean().default(true),
});

export const vaultCaptureAlertSchema = z.object({
  reason: z
    .enum(['screenshot_key', 'visibility_hidden', 'context_menu', 'copy_attempt'])
    .default('screenshot_key'),
});

export const sendMessageSchema = z
  .object({
    conversationId: nonEmptyId,
    clientId: z.string().uuid(),
    type: z
      .enum([
        'text',
        'image',
        'video',
        'file',
        'audio',
        'poll',
        'checklist',
        'event',
        'location',
        'contact',
        'sticker',
      ])
      .default('text'),
    text: z.string().trim().max(4000).default(''),
    attachment: attachmentInputSchema.optional(),
    poll: pollInputSchema.optional(),
    checklist: checklistInputSchema.optional(),
    viewOnce: z.boolean().optional(),
    vault: vaultInputSchema.optional(),
    event: eventInputSchema.optional(),
    location: locationInputSchema.optional(),
    contactCard: contactCardInputSchema.optional(),
    sticker: stickerInputSchema.optional(),
    encryptedPayload: encryptedPayloadSchema.optional(),
    replyToId: nonEmptyId.optional(),
    ephemeralTtlSec: z.union([z.literal(30), z.literal(300)]).optional(),
    silent: z.boolean().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.type === 'text' && val.text.length === 0 && !val.encryptedPayload) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['text'],
        message: 'Message text is required',
      });
    }
    if (
      (val.type === 'image' || val.type === 'video' || val.type === 'file' || val.type === 'audio') &&
      !val.attachment
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['attachment'],
        message: 'Attachment metadata is required for media messages',
      });
    }
    if (val.type === 'poll' && !val.poll) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['poll'],
        message: 'Poll payload is required for poll messages',
      });
    }
    if (val.type === 'checklist' && !val.checklist) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['checklist'],
        message: 'Checklist payload is required for checklist messages',
      });
    }
    if (val.viewOnce && val.type !== 'image' && val.type !== 'video' && val.type !== 'audio') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['viewOnce'],
        message: 'View-once is only supported for image, video, and voice messages',
      });
    }
    if (val.vault) {
      if (val.type !== 'image' && val.type !== 'file' && val.type !== 'video') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['vault'],
          message: 'Zero-Leak Vault is only supported for image, video, and document files',
        });
      }
      if (val.viewOnce) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['vault'],
          message: 'Cannot combine Zero-Leak Vault with view-once mode',
        });
      }
    }
    if (val.type === 'event' && !val.event) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['event'],
        message: 'Event payload is required for event messages',
      });
    }
    if (val.type === 'location' && !val.location) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['location'],
        message: 'Location payload is required for location messages',
      });
    }
    if (val.type === 'contact' && !val.contactCard) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['contactCard'],
        message: 'Contact card payload is required for contact messages',
      });
    }
    if (val.type === 'sticker' && !val.sticker) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sticker'],
        message: 'Sticker payload is required for sticker messages',
      });
    }
  });

export const editMessageSchema = z.object({
  conversationId: nonEmptyId,
  messageId: nonEmptyId,
  text: z.string().trim().min(1).max(4000),
});

export const deleteMessageSchema = z.object({
  conversationId: nonEmptyId,
  messageId: nonEmptyId,
});

export const reactMessageSchema = z.object({
  conversationId: nonEmptyId,
  messageId: nonEmptyId,
  emoji: z.string().trim().min(1).max(16),
});

export const pollVoteSchema = z.object({
  conversationId: nonEmptyId,
  messageId: nonEmptyId,
  optionId: nonEmptyId,
});

export const revealMessageSchema = z.object({
  conversationId: nonEmptyId,
  messageId: nonEmptyId,
});

export const scheduleMessageSchema = z.object({
  text: z.string().trim().min(1).max(4000),
  scheduledFor: z.string().datetime(),
  silent: z.boolean().optional(),
});

export const messageDeliveredSchema = z.object({
  conversationId: nonEmptyId,
  messageIds: z.array(nonEmptyId).min(1).max(100),
});

export const readSchema = z.object({
  conversationId: nonEmptyId,
  messageId: nonEmptyId,
});

export const typingSchema = z.object({
  conversationId: nonEmptyId,
  isTyping: z.boolean(),
  mode: z.enum(['typing', 'recording']).optional(),
});

export const demoJoinSchema = z.object({
  token: nonEmptyId,
  setCookie: z.boolean().optional(),
});

export const callKindSchema = z.enum(['audio', 'video']);

export const callInviteSchema = z.object({
  conversationId: nonEmptyId,
  kind: callKindSchema,
  lounge: z.boolean().optional(),
});

export const callActionSchema = z.object({
  callId: nonEmptyId,
});

export const callRejectSchema = z.object({
  callId: nonEmptyId,
  reason: z.enum(['declined', 'busy']).optional(),
});

export const callSdpSchema = z.object({
  callId: nonEmptyId,
  toUserId: nonEmptyId,
  sdp: z.object({
    type: z.enum(['offer', 'answer', 'pranswer', 'rollback']),
    sdp: z.string().max(100_000).optional(),
  }),
});

export const callIceSchema = z.object({
  callId: nonEmptyId,
  toUserId: nonEmptyId,
  candidate: z.object({
    candidate: z.string().max(4096),
    sdpMid: z.string().nullable().optional(),
    sdpMLineIndex: z.number().int().nullable().optional(),
    usernameFragment: z.string().nullable().optional(),
  }),
});

export const callMediaStateSchema = z.object({
  callId: nonEmptyId,
  audioEnabled: z.boolean(),
  videoEnabled: z.boolean(),
  screenSharing: z.boolean(),
});

export const callCollabSchema = z.discriminatedUnion('kind', [
  z.object({
    callId: nonEmptyId,
    kind: z.literal('stroke'),
    payload: z.object({
      points: z
        .array(
          z.object({
            x: z.number().finite().min(0).max(1),
            y: z.number().finite().min(0).max(1),
          }),
        )
        .min(2)
        .max(250),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      width: z.number().finite().min(1).max(40),
    }),
  }),
  z.object({
    callId: nonEmptyId,
    kind: z.literal('clear'),
    payload: z.object({}).strict().default({}),
  }),
  z.object({
    callId: nonEmptyId,
    kind: z.literal('note'),
    payload: z.object({
      text: z.string().max(20_000),
      language: z.string().max(24).default('ts'),
    }),
  }),
  z.object({
    callId: nonEmptyId,
    kind: z.literal('reaction'),
    payload: z.object({
      emoji: z.string().trim().min(1).max(16),
    }),
  }),
  z.object({
    callId: nonEmptyId,
    kind: z.literal('hand'),
    payload: z.object({
      raised: z.boolean(),
    }),
  }),
  z.object({
    callId: nonEmptyId,
    kind: z.literal('caption'),
    payload: z.object({
      id: z.string().trim().min(1).max(64),
      text: z.string().trim().min(1).max(600),
      lang: z.string().trim().min(2).max(16).default('en'),
      isFinal: z.boolean().default(true),
    }),
  }),
]);

export const createRoomSchema = z.object({
  name: z.string().trim().min(1).max(50),
  ttlHours: z.union([z.literal(1), z.literal(24)]).default(1),
  passcode: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().min(4).max(32).optional(),
  ),
});

export const joinRoomSchema = z.object({
  displayName: z.string().trim().min(1).max(50).optional(),
  passcode: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().max(32).optional(),
  ),
  setCookie: z.boolean().optional(),
});

export const pushSubscriptionSchema = z.object({
  endpoint: z
    .string()
    .url()
    .max(2048)
    .refine((u) => {
      try {
        const parsed = new URL(u);
        if (parsed.protocol !== 'https:') return false;
        const h = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
        const isIpv6 = h.includes(':');
        if (
          !h ||
          h === 'localhost' ||
          h.endsWith('.local') ||
          h.endsWith('.internal') ||
          (isIpv6 &&
            (h === '::1' ||
              h === '::' ||
              h.startsWith('::ffff:') ||
              h.startsWith('fc') ||
              h.startsWith('fd') ||
              /^fe[89ab]/.test(h) ||
              h.startsWith('ff'))) ||
          h.startsWith('0.') ||
          h.startsWith('127.') ||
          h.startsWith('10.') ||
          h.startsWith('192.168.') ||
          h.startsWith('169.254.') ||
          /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h) ||
          /^172\.(1[6-9]|2\d|3[01])\./.test(h)
        ) {
          return false;
        }
        return true;
      } catch {
        return false;
      }
    }, 'Push endpoint must be a public HTTPS URL'),
  keys: z.object({
    p256dh: z.string().min(1).max(512),
    auth: z.string().min(1).max(256),
  }),
});

export const deletePushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(2048),
});

export const fcmTokenSchema = z.object({
  token: z.string().trim().min(16).max(512),
  platform: z.enum(['android', 'ios']).default('android'),
});

export const deleteFcmTokenSchema = z.object({
  token: z.string().trim().min(16).max(512),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type GoogleAuthInput = z.infer<typeof googleAuthSchema>;
export type PhoneLookupInput = z.infer<typeof phoneLookupSchema>;
export type AddContactByPhoneInput = z.infer<typeof addContactByPhoneSchema>;
export type AutoBackupMode = z.infer<typeof autoBackupModeSchema>;
export type CloudBackupInput = z.infer<typeof cloudBackupInputSchema>;
export type RestoreBackupInput = z.infer<typeof restoreBackupSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type CreateDirectInput = z.infer<typeof createDirectSchema>;
export type CreateGroupInput = z.infer<typeof createGroupSchema>;
export type RenameGroupInput = z.infer<typeof renameGroupSchema>;
export type UpdateGroupInput = z.infer<typeof updateGroupSchema>;
export type AddMembersInput = z.infer<typeof addMembersSchema>;
export type PinMessageInput = z.infer<typeof pinMessageSchema>;
export type UploadKind = z.infer<typeof uploadKindSchema>;
export type PresignUploadInput = z.infer<typeof presignUploadSchema>;
export type AttachmentInput = z.infer<typeof attachmentInputSchema>;
export type PollInput = z.infer<typeof pollInputSchema>;
export type ChecklistInput = z.infer<typeof checklistInputSchema>;
export type ChecklistActionInput = z.infer<typeof checklistActionSchema>;
export type ConversationMetaInput = z.infer<typeof conversationMetaSchema>;
export type MemberTagInput = z.infer<typeof memberTagSchema>;
export type CreateBroadcastInput = z.infer<typeof createBroadcastSchema>;
export type SendBroadcastInput = z.infer<typeof sendBroadcastSchema>;
export type CreateCallLinkInput = z.infer<typeof createCallLinkSchema>;
export type TwoStepEnableInput = z.infer<typeof twoStepEnableSchema>;
export type TwoStepDisableInput = z.infer<typeof twoStepDisableSchema>;
export type PasskeyRegisterInput = z.infer<typeof passkeyRegisterSchema>;
export type PasskeyLoginOptionsInput = z.infer<typeof passkeyLoginOptionsSchema>;
export type PasskeyLoginInput = z.infer<typeof passkeyLoginSchema>;
export type ChannelCategory = z.infer<typeof channelCategorySchema>;
export type DisappearingTimerInput = z.infer<typeof disappearingTimerSchema>;
export type UpdateFoldersInput = z.infer<typeof updateFoldersSchema>;
export type CreateReminderInput = z.infer<typeof createReminderSchema>;
export type SendMessageInput = z.input<typeof sendMessageSchema>;
export type EditMessageInput = z.infer<typeof editMessageSchema>;
export type DeleteMessageInput = z.infer<typeof deleteMessageSchema>;
export type ReactMessageInput = z.infer<typeof reactMessageSchema>;
export type PollVoteInput = z.infer<typeof pollVoteSchema>;
export type RevealMessageInput = z.infer<typeof revealMessageSchema>;
export type ScheduleMessageInput = z.infer<typeof scheduleMessageSchema>;
export type MessageDeliveredInput = z.infer<typeof messageDeliveredSchema>;
export type ReadInput = z.infer<typeof readSchema>;
export type TypingInput = z.infer<typeof typingSchema>;
export type DemoJoinInput = z.infer<typeof demoJoinSchema>;
export type CallKind = z.infer<typeof callKindSchema>;
export type CallInviteInput = z.infer<typeof callInviteSchema>;
export type CallActionInput = z.infer<typeof callActionSchema>;
export type CallRejectInput = z.infer<typeof callRejectSchema>;
export type CallSdpInput = z.infer<typeof callSdpSchema>;
export type CallIceInput = z.infer<typeof callIceSchema>;
export type CallMediaStateInput = z.infer<typeof callMediaStateSchema>;
export type CallCollabInput = z.infer<typeof callCollabSchema>;
export type CreateRoomInput = z.infer<typeof createRoomSchema>;
export type JoinRoomInput = z.infer<typeof joinRoomSchema>;
export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;
export type FcmTokenInput = z.infer<typeof fcmTokenSchema>;
export type PrivacySettingsInput = z.infer<typeof privacySettingsSchema>;
export type LocationInput = z.infer<typeof locationInputSchema>;
export type ContactCardInput = z.infer<typeof contactCardInputSchema>;
export type StickerInput = z.infer<typeof stickerInputSchema>;
export type ForwardMessageInput = z.infer<typeof forwardMessageSchema>;
export type MarkUnreadInput = z.infer<typeof markUnreadSchema>;
export const createChannelPostSchema = z
  .object({
    text: z.string().trim().max(4000).default(''),
    mediaKey: z.string().trim().min(1).max(512).optional(),
    mediaMime: z.string().trim().min(1).max(128).optional(),
    mediaName: z.string().trim().max(255).optional(),
    poll: pollInputSchema.optional(),
    publishAt: z.string().datetime().optional(),
  })
  .superRefine((v, ctx) => {
    if (!v.text && !v.mediaKey && !v.poll) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['text'],
        message: 'Post needs text, media, or a poll',
      });
    }
  });

export type CreateReportInput = z.infer<typeof createReportSchema>;
export type EventInput = z.infer<typeof eventInputSchema>;
export type RsvpInput = z.infer<typeof rsvpSchema>;
export type LiveLocationUpdateInput = z.infer<typeof liveLocationUpdateSchema>;
export type GroupSettingsInput = z.infer<typeof groupSettingsSchema>;
export type MergeAccountInput = z.infer<typeof mergeAccountSchema>;
export type CreateStoryInput = z.infer<typeof createStorySchema>;
export type CreateChannelInput = z.infer<typeof createChannelSchema>;
export type UpdateChannelInput = z.infer<typeof updateChannelSchema>;
export type CreateChannelPostInput = z.infer<typeof createChannelPostSchema>;
export type CreateCommunityInput = z.infer<typeof createCommunitySchema>;
export type CreateTopicInput = z.infer<typeof createTopicSchema>;
export const inlineButtonSchema = z.object({
  text: z.string().trim().min(1).max(40),
  callbackData: z.string().trim().min(1).max(120).optional(),
  url: z
    .string()
    .url()
    .refine((u) => /^https?:\/\//i.test(u), 'URL must use http or https')
    .optional(),
});

export const createBotSchema = z.object({
  name: z.string().trim().min(1).max(50),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_]{3,28}$/, 'Bot username must be 3-28 lowercase chars/numbers/_'),
  description: z.string().trim().max(240).default(''),
  webhookUrl: z.string().trim().max(512).nullable().optional(),
  commands: z
    .array(
      z.object({
        command: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{1,24}$/),
        description: z.string().trim().min(1).max(80),
      }),
    )
    .max(20)
    .default([]),
  permissions: z.array(z.enum(['send_messages', 'read_commands', 'inline_buttons'])).default(['send_messages', 'read_commands']),
  isPublic: z.boolean().default(true),
});

export const updateBotSchema = z.object({
  name: z.string().trim().min(1).max(50).optional(),
  description: z.string().trim().max(240).optional(),
  webhookUrl: z.string().trim().max(512).nullable().optional(),
  commands: z
    .array(
      z.object({
        command: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{1,24}$/),
        description: z.string().trim().min(1).max(80),
      }),
    )
    .max(20)
    .optional(),
  isPublic: z.boolean().optional(),
  isSuspended: z.boolean().optional(),
});

export const botSendMessageSchema = z.object({
  conversationId: nonEmptyId,
  text: z.string().trim().min(1).max(4000),
  inlineButtons: z.array(z.array(inlineButtonSchema).min(1).max(4)).max(5).optional(),
});

export const botCallbackSchema = z.object({
  messageId: nonEmptyId,
  conversationId: nonEmptyId,
  callbackData: z.string().trim().min(1).max(120),
});

export const createMiniAppSchema = z.object({
  name: z.string().trim().min(1).max(50),
  description: z.string().trim().max(200).default(''),
  url: z
    .string()
    .trim()
    .min(1)
    .max(512)
    .refine(
      (u) =>
        (u.startsWith('/mini-apps/') && !u.includes('..') && !u.includes('\\')) ||
        /^https:\/\//i.test(u),
      'Mini App URL must be https:// or a safe local /mini-apps/ path',
    ),
  permissions: z.array(z.enum(['profile', 'theme'])).default(['theme']),
});

export const miniAppLaunchSchema = z.object({
  theme: z.enum(['light', 'dark']).default('light'),
});

export const callRejectPushSchema = z.object({
  userId: z.string().trim().min(1).max(64),
  rejectToken: z.string().trim().min(1).max(512),
});

export const businessProfileUpdateSchema = z.object({
  enabled: z.boolean().optional(),
  businessName: z.string().trim().max(80).optional(),
  category: z.string().trim().max(60).optional(),
  description: z.string().trim().max(300).optional(),
  website: z
    .string()
    .trim()
    .max(200)
    .refine((v) => !v || /^https?:\/\//i.test(v), 'Website must use http:// or https://')
    .optional(),
  hours: z.string().trim().max(120).optional(),
  greetingMessage: z.string().trim().max(400).optional(),
  awayMessage: z.string().trim().max(400).optional(),
  awayMode: z.boolean().optional(),
  quickReplies: z
    .array(
      z.object({
        shortcut: z.string().trim().min(1).max(24),
        text: z.string().trim().min(1).max(400),
      }),
    )
    .max(20)
    .optional(),
  labels: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(40),
        name: z.string().trim().min(1).max(30),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      }),
    )
    .max(12)
    .optional(),
});

export const catalogItemInputSchema = z.object({
  title: z.string().trim().min(1).max(80),
  description: z.string().trim().max(240).default(''),
  price: z.number().finite().min(0).max(1_000_000),
  currency: z.string().trim().min(3).max(4).default('INR'),
  inStock: z.boolean().default(true),
});

export const orderInquirySchema = z.object({
  items: z
    .array(
      z.object({
        itemId: nonEmptyId,
        qty: z.number().int().min(1).max(50),
      }),
    )
    .min(1)
    .max(20),
  note: z.string().trim().max(300).default(''),
});

export const appointmentInputSchema = z.object({
  startsAt: z.string().datetime(),
  note: z.string().trim().max(240).default(''),
});

export const aiTextSchema = z.object({
  text: z.string().trim().min(1).max(8000),
  sourceLang: z.string().trim().min(2).max(16).optional(),
  targetLang: z.string().trim().min(2).max(40).optional(),
  instruction: z.string().trim().max(200).optional(),
});

export const deleteAccountSchema = z.object({
  currentPassword: z.string().min(1).max(200).optional(),
  twoStepPin: z
    .string()
    .regex(/^\d{6}$/, 'PIN must be exactly 6 digits')
    .optional(),
  googleIdToken: z.string().min(10).max(4096).optional(),
  confirmText: z.literal('DELETE'),
});

export const dpdpConsentUpdateSchema = z.object({
  aiAndTranslation: z.boolean().optional(),
  pushNotifications: z.boolean().optional(),
  scamShieldGuardian: z.boolean().optional(),
});

export const dpdpNomineeSchema = z.object({
  nomineeName: z.string().trim().max(80).nullable(),
  nomineeContact: z.string().trim().max(160).nullable(),
});

export const dpdpRequestTypeSchema = z.enum([
  'access',
  'correction',
  'erasure',
  'withdraw_consent',
  'nomination',
  'grievance',
]);

export const dpdpRequestSchema = z.object({
  type: dpdpRequestTypeSchema,
  details: z.string().trim().min(5).max(1500),
  contactEmail: optionalEmail,
});

export interface DpdpOptionalConsentsDTO {
  aiAndTranslation: boolean;
  pushNotifications: boolean;
  scamShieldGuardian: boolean;
}

export interface DpdpConsentDTO {
  noticeVersion: string;
  consentedAt: string | null;
  ageConfirmed18Plus: boolean;
  optionalConsents: DpdpOptionalConsentsDTO;
  nomineeName: string | null;
  nomineeContact: string | null;
}

export type DpdpRequestType = z.infer<typeof dpdpRequestTypeSchema>;

export interface DpdpRequestDTO {
  id: string;
  ticketId: string;
  type: DpdpRequestType;
  details: string;
  contactEmail: string | null;
  status: 'submitted' | 'in_review' | 'resolved';
  createdAt: string;
}

export interface DpdpPolicyDTO {
  noticeVersion: string;
  privacyContact: {
    name: string;
    email: string;
    grievanceSlaDays: number;
  };
  retention: {
    securityLogsDays: number;
    inactiveAccountNoticeHours: number;
    inactiveAccountYears: number;
  };
  subprocessors: Array<{
    name: string;
    purpose: string;
    region: string;
    optional: boolean;
  }>;
  breachNotice: string | null;
}

export type DpdpConsentUpdateInput = z.infer<typeof dpdpConsentUpdateSchema>;
export type DpdpNomineeInput = z.infer<typeof dpdpNomineeSchema>;
export type DpdpRequestInput = z.infer<typeof dpdpRequestSchema>;

export type VaultInput = z.infer<typeof vaultInputSchema>;
export type VaultCaptureAlertInput = z.infer<typeof vaultCaptureAlertSchema>;
export type SetGuardianInput = z.infer<typeof setGuardianSchema>;
export type ScamAlertInput = z.infer<typeof scamAlertSchema>;
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;

export type CreateBotInput = z.infer<typeof createBotSchema>;
export type UpdateBotInput = z.infer<typeof updateBotSchema>;
export type CreateMiniAppInput = z.infer<typeof createMiniAppSchema>;
export type BusinessProfileUpdateInput = z.infer<typeof businessProfileUpdateSchema>;
export type CatalogItemInput = z.infer<typeof catalogItemInputSchema>;
export type RegisterDeviceKeyInput = z.infer<typeof registerDeviceKeySchema>;
export type EncryptedPayloadInput = z.infer<typeof encryptedPayloadSchema>;
