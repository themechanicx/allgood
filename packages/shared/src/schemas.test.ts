import { describe, expect, it } from 'vitest';
import {
  addMembersSchema,
  combineCountryAndPhone,
  createDirectSchema,
  createGroupSchema,
  demoJoinSchema,
  loginSchema,
  messageDeliveredSchema,
  normalizePhone,
  pushSubscriptionSchema,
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

  describe('pushSubscriptionSchema', () => {
    const validKeys = { p256dh: 'test-p256dh-key', auth: 'test-auth-key' };

    it('accepts major browser push service endpoints including fcm.googleapis.com', () => {
      for (const endpoint of [
        'https://fcm.googleapis.com/fcm/send/abc123',
        'https://web.push.apple.com/xyz789',
        'https://updates.push.services.mozilla.com/wpush/v2/abc',
        'https://wns2-pn1p.notify.windows.com/abc',
      ]) {
        expect(pushSubscriptionSchema.safeParse({ endpoint, keys: validKeys }).success).toBe(true);
      }
    });

    it('rejects non-HTTPS, localhost, and private IPv4/IPv6 endpoints', () => {
      for (const endpoint of [
        'http://fcm.googleapis.com/fcm/send/abc123',
        'https://localhost/push',
        'https://127.0.0.1/push',
        'https://[fc00::1]/push',
        'https://[fe80::1]/push',
        'https://[::1]/push',
      ]) {
        expect(pushSubscriptionSchema.safeParse({ endpoint, keys: validKeys }).success).toBe(false);
      }
    });
  });

  describe('normalizePhone and combineCountryAndPhone', () => {
    it('strips trunk 0 for UAE/India and preserves explicit international numbers', () => {
      expect(combineCountryAndPhone('+971', '050 123 4567')).toBe('+971501234567');
      expect(combineCountryAndPhone('+91', '09876543210')).toBe('+919876543210');
      expect(combineCountryAndPhone('+91', '+971501234567')).toBe('+971501234567');
      expect(normalizePhone('09876543210')).toBe('+919876543210');
      expect(normalizePhone(combineCountryAndPhone('+971', '050 123 4567'))).toBe('+971501234567');
    });
  });
});
