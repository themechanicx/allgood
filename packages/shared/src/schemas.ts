import { z } from 'zod';

const nonEmptyId = z.string().trim().min(1);
const groupName = z.string().trim().min(1).max(50);

export const registerSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(50),
});

export const loginSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(1),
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

export const addMembersSchema = z.object({
  userIds: z.array(nonEmptyId).min(1).max(49),
});

export const sendMessageSchema = z.object({
  conversationId: nonEmptyId,
  clientId: z.string().uuid(),
  text: z.string().trim().min(1).max(4000),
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

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type CreateDirectInput = z.infer<typeof createDirectSchema>;
export type CreateGroupInput = z.infer<typeof createGroupSchema>;
export type RenameGroupInput = z.infer<typeof renameGroupSchema>;
export type AddMembersInput = z.infer<typeof addMembersSchema>;
export type SendMessageInput = z.infer<typeof sendMessageSchema>;
export type MessageDeliveredInput = z.infer<typeof messageDeliveredSchema>;
export type ReadInput = z.infer<typeof readSchema>;
export type TypingInput = z.infer<typeof typingSchema>;
export type DemoJoinInput = z.infer<typeof demoJoinSchema>;
