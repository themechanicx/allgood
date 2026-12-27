import { describe, expect, it } from 'vitest';
import {
  addMembersSchema,
  createDirectSchema,
  createGroupSchema,
  demoJoinSchema,
  loginSchema,
  messageDeliveredSchema,
  readSchema,
  registerSchema,
  renameGroupSchema,
  sendMessageSchema,
  typingSchema,
} from './schemas.js';

describe('@chat/shared schemas', () => {
  describe('registerSchema', () => {
    it('accepts valid registration input and trims name/email', () => {
      const parsed = registerSchema.parse({
        email: '  Alice@Example.com ',
        password: 'password123',
        name: '  Alice  ',
      });
      expect(parsed).toEqual({
        email: 'alice@example.com',
        password: 'password123',
        name: 'Alice',
      });
    });

    it('rejects a 7-character password', () => {
      const res = registerSchema.safeParse({
        email: 'alice@example.com',
        password: '1234567',
        name: 'Alice',
      });
      expect(res.success).toBe(false);
    });

    it('rejects empty or >50-char names', () => {
      expect(
        registerSchema.safeParse({
          email: 'alice@example.com',
          password: 'password123',
          name: '   ',
        }).success,
      ).toBe(false);
      expect(
        registerSchema.safeParse({
          email: 'alice@example.com',
          password: 'password123',
          name: 'a'.repeat(51),
        }).success,
      ).toBe(false);
    });
  });

  describe('loginSchema', () => {
    it('accepts valid credentials', () => {
      expect(
        loginSchema.parse({
          email: 'bob@example.com',
          password: 'secret',
        }),
      ).toEqual({ email: 'bob@example.com', password: 'secret' });
    });

    it('rejects invalid email or empty password', () => {
      expect(loginSchema.safeParse({ email: 'not-an-email', password: 'secret' }).success).toBe(
        false,
      );
      expect(loginSchema.safeParse({ email: 'bob@example.com', password: '' }).success).toBe(false);
    });
  });

  describe('createDirectSchema', () => {
    it('accepts non-empty userId and rejects empty', () => {
      expect(createDirectSchema.parse({ userId: 'user-1' })).toEqual({ userId: 'user-1' });
      expect(createDirectSchema.safeParse({ userId: '   ' }).success).toBe(false);
    });
  });

  describe('createGroupSchema', () => {
    it('accepts valid group payload', () => {
      expect(
        createGroupSchema.parse({
          name: '  Engineering ',
          memberIds: ['u1', 'u2'],
        }),
      ).toEqual({ name: 'Engineering', memberIds: ['u1', 'u2'] });
    });

    it('rejects 0 members', () => {
      const res = createGroupSchema.safeParse({
        name: 'Empty Group',
        memberIds: [],
      });
      expect(res.success).toBe(false);
    });

    it('rejects more than 49 members', () => {
      const res = createGroupSchema.safeParse({
        name: 'Huge Group',
        memberIds: Array.from({ length: 50 }, (_, i) => `u${i}`),
      });
      expect(res.success).toBe(false);
    });
  });

  describe('renameGroupSchema', () => {
    it('trims and validates 1..50 char group names', () => {
      expect(renameGroupSchema.parse({ name: '  Design Team  ' })).toEqual({
        name: 'Design Team',
      });
      expect(renameGroupSchema.safeParse({ name: '   ' }).success).toBe(false);
      expect(renameGroupSchema.safeParse({ name: 'x'.repeat(51) }).success).toBe(false);
    });
  });

  describe('addMembersSchema', () => {
    it('requires 1..49 userIds', () => {
      expect(addMembersSchema.parse({ userIds: ['u1'] })).toEqual({ userIds: ['u1'] });
      expect(addMembersSchema.safeParse({ userIds: [] }).success).toBe(false);
      expect(
        addMembersSchema.safeParse({ userIds: Array.from({ length: 50 }, (_, i) => `u${i}`) })
          .success,
      ).toBe(false);
    });
  });

  describe('sendMessageSchema', () => {
    const validUuid = '550e8400-e29b-41d4-a716-446655440000';

    it('rejects whitespace-only text', () => {
      const res = sendMessageSchema.safeParse({
        conversationId: 'conv-1',
        clientId: validUuid,
        text: '   ',
      });
      expect(res.success).toBe(false);
    });

    it('accepts and trims " hi " to "hi"', () => {
      const parsed = sendMessageSchema.parse({
        conversationId: 'conv-1',
        clientId: validUuid,
        text: ' hi ',
      });
      expect(parsed.text).toBe('hi');
    });

    it('rejects invalid uuid clientId and >4000-char text', () => {
      expect(
        sendMessageSchema.safeParse({
          conversationId: 'conv-1',
          clientId: 'not-a-uuid',
          text: 'hello',
        }).success,
      ).toBe(false);
      expect(
        sendMessageSchema.safeParse({
          conversationId: 'conv-1',
          clientId: validUuid,
          text: 'a'.repeat(4001),
        }).success,
      ).toBe(false);
    });
  });

  describe('messageDeliveredSchema', () => {
    it('requires 1..100 messageIds', () => {
      expect(
        messageDeliveredSchema.parse({ conversationId: 'c1', messageIds: ['m1', 'm2'] }),
      ).toEqual({ conversationId: 'c1', messageIds: ['m1', 'm2'] });
      expect(
        messageDeliveredSchema.safeParse({ conversationId: 'c1', messageIds: [] }).success,
      ).toBe(false);
      expect(
        messageDeliveredSchema.safeParse({
          conversationId: 'c1',
          messageIds: Array.from({ length: 101 }, (_, i) => `m${i}`),
        }).success,
      ).toBe(false);
    });
  });

  describe('readSchema', () => {
    it('validates conversationId and messageId', () => {
      expect(readSchema.parse({ conversationId: 'c1', messageId: 'm1' })).toEqual({
        conversationId: 'c1',
        messageId: 'm1',
      });
      expect(readSchema.safeParse({ conversationId: '', messageId: 'm1' }).success).toBe(false);
    });
  });

  describe('typingSchema', () => {
    it('validates conversationId and boolean isTyping', () => {
      expect(typingSchema.parse({ conversationId: 'c1', isTyping: true })).toEqual({
        conversationId: 'c1',
        isTyping: true,
      });
      expect(typingSchema.safeParse({ conversationId: 'c1', isTyping: 'yes' }).success).toBe(false);
    });
  });

  describe('demoJoinSchema', () => {
    it('validates token and optional setCookie', () => {
      expect(demoJoinSchema.parse({ token: 'demo-abc' })).toEqual({ token: 'demo-abc' });
      expect(demoJoinSchema.parse({ token: 'demo-abc', setCookie: true })).toEqual({
        token: 'demo-abc',
        setCookie: true,
      });
      expect(demoJoinSchema.safeParse({ token: '' }).success).toBe(false);
    });
  });
});
