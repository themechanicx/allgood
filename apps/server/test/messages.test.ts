import crypto from 'node:crypto';
import type { MessageDTO } from '@chat/shared';
import mongoose from 'mongoose';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { Conversation } from '../src/modules/conversations/conversation.model.js';
import { createConversationService } from '../src/modules/conversations/conversation.service.js';
import { Message } from '../src/modules/messages/message.model.js';
import { createMessageService } from '../src/modules/messages/message.service.js';
import { createNoopEmitter, createNoopPresence } from '../src/realtime/types.js';
import { makeApp } from './setup.js';

async function registerUser(
  app: ReturnType<typeof makeApp>['app'],
  email: string,
  name: string,
) {
  const res = await request(app).post('/api/auth/register').send({
    email,
    password: 'strong-password-123',
    name,
  });
  expect(res.status).toBe(201);
  return {
    id: res.body.user.id as string,
    token: res.body.accessToken as string,
  };
}

describe('messages service and REST pagination', () => {
  it('messageService.create is idempotent on (senderId, clientId) and does not double-update lastMessage', async () => {
    const { app } = makeApp();
    const alice = await registerUser(app, 'alice@example.com', 'Alice');
    const bob = await registerUser(app, 'bob@example.com', 'Bob');

    const convRes = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userId: bob.id });
    const convId = convRes.body.id as string;

    const messageService = createMessageService();
    const clientId = crypto.randomUUID();

    const first = await messageService.create({
      conversationId: convId,
      senderId: alice.id,
      clientId,
      text: 'Hello once',
      type: 'text',
    });
    expect(first.created).toBe(true);
    expect(first.message.senderId).toBe(alice.id);
    expect(first.message.text).toBe('Hello once');

    const secondMsg = await messageService.create({
      conversationId: convId,
      senderId: alice.id,
      clientId: crypto.randomUUID(),
      text: 'Second message',
      type: 'text',
    });
    expect(secondMsg.created).toBe(true);

    // Retry first message with same (senderId, clientId)
    const duplicate = await messageService.create({
      conversationId: convId,
      senderId: alice.id,
      clientId,
      text: 'Hello once',
      type: 'text',
    });
    expect(duplicate.created).toBe(false);
    expect(duplicate.message.id).toBe(first.message.id);

    expect(await Message.countDocuments({ conversationId: convId })).toBe(2);
    const conv = await Conversation.findById(convId).lean();
    expect(conv?.lastMessage?.id.toString()).toBe(secondMsg.message.id);
    expect(conv?.lastMessage?.text).toBe('Second message');
  });

  it('messageService.addSystemMessage stores multiple system messages with senderId null', async () => {
    const { app } = makeApp();
    const alice = await registerUser(app, 'alice@example.com', 'Alice');
    const bob = await registerUser(app, 'bob@example.com', 'Bob');

    const convRes = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userId: bob.id });
    const convId = convRes.body.id as string;

    const messageService = createMessageService();
    const s1 = await messageService.addSystemMessage(convId, 'System one');
    const s2 = await messageService.addSystemMessage(convId, 'System two');

    expect(s1.senderId).toBeNull();
    expect(s1.type).toBe('system');
    expect(s2.senderId).toBeNull();
    expect(s2.id).not.toBe(s1.id);
    expect(s2.clientId).not.toBe(s1.clientId);

    const conv = await Conversation.findById(convId).lean();
    expect(conv?.lastMessage?.text).toBe('System two');
  });

  it('paginates with before (30 per page, oldest->newest, hasMore) and after (ascending, capped at 100)', async () => {
    const { app } = makeApp();
    const alice = await registerUser(app, 'alice@example.com', 'Alice');
    const bob = await registerUser(app, 'bob@example.com', 'Bob');
    const charlie = await registerUser(app, 'charlie@example.com', 'Charlie');

    const convRes = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userId: bob.id });
    const convId = convRes.body.id as string;

    // Insert 110 messages in deterministic order
    const createdIds: string[] = [];
    for (let i = 1; i <= 110; i++) {
      const doc = await Message.create({
        conversationId: convId,
        senderId: i % 2 === 0 ? bob.id : alice.id,
        type: 'text',
        text: `msg-${i}`,
        clientId: crypto.randomUUID(),
      });
      createdIds.push(doc._id.toString());
    }

    // Initial fetch -> latest 30 (81..110), oldest -> newest, hasMore: true
    const page1Res = await request(app)
      .get(`/api/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(page1Res.status).toBe(200);
    const page1 = page1Res.body as { messages: MessageDTO[]; hasMore: boolean };
    expect(page1.hasMore).toBe(true);
    expect(page1.messages).toHaveLength(30);
    expect(page1.messages[0]?.text).toBe('msg-81');
    expect(page1.messages[29]?.text).toBe('msg-110');

    // before=<msg-81> -> next older 30 (51..80), hasMore: true
    const page2Res = await request(app)
      .get(`/api/conversations/${convId}/messages?before=${page1.messages[0]!.id}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(page2Res.status).toBe(200);
    const page2 = page2Res.body as { messages: MessageDTO[]; hasMore: boolean };
    expect(page2.hasMore).toBe(true);
    expect(page2.messages).toHaveLength(30);
    expect(page2.messages[0]?.text).toBe('msg-51');
    expect(page2.messages[29]?.text).toBe('msg-80');

    // before=<msg-25> -> remaining 24 (1..24), hasMore: false
    const tailRes = await request(app)
      .get(`/api/conversations/${convId}/messages?before=${createdIds[24]}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(tailRes.status).toBe(200);
    const tail = tailRes.body as { messages: MessageDTO[]; hasMore: boolean };
    expect(tail.hasMore).toBe(false);
    expect(tail.messages).toHaveLength(24);
    expect(tail.messages[0]?.text).toBe('msg-1');
    expect(tail.messages[23]?.text).toBe('msg-24');

    // after=<msg-5> -> capped at 100 ascending (6..105), hasMore: true
    const afterCappedRes = await request(app)
      .get(`/api/conversations/${convId}/messages?after=${createdIds[4]}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(afterCappedRes.status).toBe(200);
    const afterCapped = afterCappedRes.body as { messages: MessageDTO[]; hasMore: boolean };
    expect(afterCapped.hasMore).toBe(true);
    expect(afterCapped.messages).toHaveLength(100);
    expect(afterCapped.messages[0]?.text).toBe('msg-6');
    expect(afterCapped.messages[99]?.text).toBe('msg-105');

    // after=<msg-105> -> remaining 5 ascending (106..110), hasMore: false
    const afterEndRes = await request(app)
      .get(`/api/conversations/${convId}/messages?after=${createdIds[104]}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(afterEndRes.status).toBe(200);
    const afterEnd = afterEndRes.body as { messages: MessageDTO[]; hasMore: boolean };
    expect(afterEnd.hasMore).toBe(false);
    expect(afterEnd.messages).toHaveLength(5);
    expect(afterEnd.messages[0]?.text).toBe('msg-106');
    expect(afterEnd.messages[4]?.text).toBe('msg-110');

    // Conflicting before + after -> 400
    const conflictRes = await request(app)
      .get(`/api/conversations/${convId}/messages?before=${createdIds[10]}&after=${createdIds[5]}`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(conflictRes.status).toBe(400);

    // Invalid ObjectId query / param -> 400 INVALID_ID
    const badBefore = await request(app)
      .get(`/api/conversations/${convId}/messages?before=123456789012`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(badBefore.status).toBe(400);
    expect(badBefore.body.error.code).toBe('INVALID_ID');

    const badAfter = await request(app)
      .get(`/api/conversations/${convId}/messages?after=not-an-id`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(badAfter.status).toBe(400);
    expect(badAfter.body.error.code).toBe('INVALID_ID');

    const badConv = await request(app)
      .get('/api/conversations/not-an-id/messages')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(badConv.status).toBe(400);
    expect(badConv.body.error.code).toBe('INVALID_ID');

    // Non-member -> 404
    const nonMember = await request(app)
      .get(`/api/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${charlie.token}`);
    expect(nonMember.status).toBe(404);

    // Unknown conversation -> 404
    const missingConv = await request(app)
      .get(`/api/conversations/${new mongoose.Types.ObjectId().toString()}/messages`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(missingConv.status).toBe(404);

    // conversationService.getPeerUserIds works for Task 5 presence broadcasts
    const messageService = createMessageService();
    const conversationService = createConversationService({
      messageService,
      emitter: createNoopEmitter(),
      presence: createNoopPresence(),
    });
    expect(await conversationService.getPeerUserIds(alice.id)).toEqual([bob.id]);
    expect(await conversationService.getPeerUserIds(charlie.id)).toEqual([]);
  });
});
