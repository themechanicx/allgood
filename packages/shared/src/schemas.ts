import { z } from 'zod';

const nonEmptyId = z.string().trim().min(1);
const groupName = z.string().trim().min(1).max(50);

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export const registerSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(50),
});

export const loginSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(1),
});

export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(1).max(50).optional(),
    avatarKey: z.string().trim().min(1).max(512).nullable().optional(),
  })
  .refine((v) => v.name !== undefined || v.avatarKey !== undefined, {
    message: 'Provide name or avatarKey to update',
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
});

export const pollInputSchema = z.object({
  question: z.string().trim().min(1).max(200),
  options: z.array(z.string().trim().min(1).max(100)).min(2).max(8),
  allowMultiple: z.boolean().default(false),
});

export const sendMessageSchema = z
  .object({
    conversationId: nonEmptyId,
    clientId: z.string().uuid(),
    type: z.enum(['text', 'image', 'file', 'audio', 'poll']).default('text'),
    text: z.string().trim().max(4000).default(''),
    attachment: attachmentInputSchema.optional(),
    poll: pollInputSchema.optional(),
    replyToId: nonEmptyId.optional(),
    ephemeralTtlSec: z.union([z.literal(30), z.literal(300)]).optional(),
    silent: z.boolean().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.type === 'text' && val.text.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['text'],
        message: 'Message text is required',
      });
    }
    if ((val.type === 'image' || val.type === 'file' || val.type === 'audio') && !val.attachment) {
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
});

export const demoJoinSchema = z.object({
  token: nonEmptyId,
  setCookie: z.boolean().optional(),
});

export const callKindSchema = z.enum(['audio', 'video']);

export const callInviteSchema = z.object({
  conversationId: nonEmptyId,
  kind: callKindSchema,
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
    payload: z.record(z.unknown()).default({}),
  }),
  z.object({
    callId: nonEmptyId,
    kind: z.literal('note'),
    payload: z.object({
      text: z.string().max(20_000),
      language: z.string().max(24).default('ts'),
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
        const h = parsed.hostname.toLowerCase();
        if (
          h === 'localhost' ||
          h === '::1' ||
          h.startsWith('127.') ||
          h.startsWith('10.') ||
          h.startsWith('192.168.') ||
          h.startsWith('169.254.') ||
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

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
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
