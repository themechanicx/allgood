import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import type { MessageService } from '../src/modules/messages/message.service.js';
import { AuditLog } from '../src/modules/safety/auditLog.model.js';
import { makeApp } from './setup.js';

async function register(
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
  return { id: res.body.user.id as string, token: res.body.accessToken as string };
}

describe('King Feature Trio: Zero-Leak Vault, allgood? Live Dub, Family Scam Shield', () => {
  it('enforces Zero-Leak Vault view budgets, redacted URLs, no forwarding, capture lock & remote Kill Switch', async () => {
    const events: Array<{ event: string }> = [];
    const { app } = makeApp({
      emitter: {
        toUser(_u, ev, ..._args) {
          events.push({ event: ev });
        },
        toConversation(_c, ev, ..._args) {
          events.push({ event: ev });
        },
        async joinConversation() {},
        async leaveConversation() {},
      },
    });
    const alice = await register(app, 'alice-vault@king.test', 'Alice');
    const bob = await register(app, 'bob-vault@king.test', 'Bob');
    const messageService = app.locals.messageService as MessageService;

    const dmRes = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userId: bob.id });
    expect(dmRes.status).toBe(201);
    const dmId = dmRes.body.id as string;

    // 1) Create a Zero-Leak Vault image with maxViews = 1 and lockOnCapture = true
    const key = `attachments/${alice.id}/${crypto.randomUUID()}.png`;
    const created = await messageService.create({
      conversationId: dmId,
      senderId: alice.id,
      clientId: crypto.randomUUID(),
      type: 'image',
      text: '',
      attachment: {
        key,
        name: 'aadhaar-card.png',
        size: 12345,
        mime: 'image/png',
      },
      vault: {
        spotlightMode: true,
        watermark: true,
        maxViews: 1,
        ttlMinutes: 60,
        lockOnCapture: true,
      },
    });
    const vaultMsgId = created.message.id;
    expect(created.message.vault?.spotlightMode).toBe(true);
    expect(created.message.vault?.maxViews).toBe(1);

    // 2) History fetch MUST redact attachment.url so receivers cannot bypass /vault/access
    const historyRes = await request(app)
      .get(`/api/conversations/${dmId}/messages`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(historyRes.status).toBe(200);
    const bobMsg = historyRes.body.messages.find((m: { id: string }) => m.id === vaultMsgId);
    expect(bobMsg.attachment.url).toBe('');

    // 3) Forwarding a Zero-Leak Vault file MUST be rejected
    const fwdRes = await request(app)
      .post(`/api/conversations/${dmId}/messages/${vaultMsgId}/forward`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ targetConversationIds: [dmId] });
    expect(fwdRes.status).toBe(400);

    // 4) Bob opens inside Zero-Leak Vault -> receives watermarkText & viewCount increments to 1
    const access1 = await request(app)
      .post(`/api/conversations/${dmId}/messages/${vaultMsgId}/vault/access`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(access1.status).toBe(200);
    expect(access1.body.watermarkText).toContain('Bob');
    expect(access1.body.spotlightMode).toBe(true);
    expect(access1.body.message.vault.viewCount).toBe(1);

    // 5) Second receiver open exceeds maxViews=1 -> 410 VAULT_LIMIT_REACHED
    const access2 = await request(app)
      .post(`/api/conversations/${dmId}/messages/${vaultMsgId}/vault/access`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(access2.status).toBe(410);
    expect(access2.body.error.code).toBe('VAULT_LIMIT_REACHED');

    // 6) Capture alert auto-locks file and records alert entry
    const capRes = await request(app)
      .post(`/api/conversations/${dmId}/messages/${vaultMsgId}/vault/capture-alert`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ reason: 'screenshot_key' });
    expect(capRes.status).toBe(200);
    expect(capRes.body.vault.captureAlerts).toHaveLength(1);
    expect(capRes.body.vault.revokedReason).toBe('capture_locked');

    // 7) Sender-only Kill Switch test on a fresh vault file
    const key2 = `attachments/${alice.id}/${crypto.randomUUID()}.png`;
    const created2 = await messageService.create({
      conversationId: dmId,
      senderId: alice.id,
      clientId: crypto.randomUUID(),
      type: 'image',
      text: '',
      attachment: { key: key2, name: 'quote.png', size: 2222, mime: 'image/png' },
      vault: {
        spotlightMode: true,
        watermark: true,
        maxViews: 5,
        ttlMinutes: 60,
        lockOnCapture: false,
      },
    });
    const vaultMsg2 = created2.message.id;

    // Receiver cannot revoke sender's vault file
    await request(app)
      .post(`/api/conversations/${dmId}/messages/${vaultMsg2}/vault/revoke`)
      .set('Authorization', `Bearer ${bob.token}`)
      .expect(403);

    // Owner triggers Kill Switch -> subsequent receiver open returns 410 VAULT_REVOKED
    const revokeRes = await request(app)
      .post(`/api/conversations/${dmId}/messages/${vaultMsg2}/vault/revoke`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.body.vault.revokedReason).toBe('sender_revoked');

    const afterRevoke = await request(app)
      .post(`/api/conversations/${dmId}/messages/${vaultMsg2}/vault/access`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(afterRevoke.status).toBe(410);
    expect(afterRevoke.body.error.code).toBe('VAULT_REVOKED');
    expect(events.some((e) => e.event === 'message:updated')).toBe(true);
  });

  it('translates via zero-key backend with Redis caching, same-language noop, and graceful fallback', async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes('translate.googleapis.com')) {
        return {
          ok: true,
          json: async () => [[['Hello brother, meet tomorrow', 'नमस्ते भाई कल मिलते हैं']], null, 'hi'],
        };
      }
      return {
        ok: true,
        json: async () => ({
          responseStatus: 200,
          responseData: { translatedText: 'Hello brother, meet tomorrow' },
        }),
      };
    }) as unknown as typeof fetch;

    const { app } = makeApp({ fetchFn: fetchMock });
    const alice = await register(app, 'alice-dub@king.test', 'Alice');

    const status = await request(app)
      .get('/api/ai/status')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(status.status).toBe(200);
    expect(status.body.translateReady).toBe(true);

    // Same-language noop skips upstream fetch
    const noopRes = await request(app)
      .post('/api/ai/translate')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ text: 'Hello world', sourceLang: 'en', targetLang: 'en' });
    expect(noopRes.status).toBe(200);
    expect(noopRes.body.provider).toBe('noop');
    expect(fetchMock).not.toHaveBeenCalled();

    // First call hits zero-key provider
    const tr1 = await request(app)
      .post('/api/ai/translate')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ text: 'नमस्ते भाई कल मिलते हैं', sourceLang: 'auto', targetLang: 'en' });
    expect(tr1.status).toBe(200);
    expect(tr1.body.result).toBe('Hello brother, meet tomorrow');
    expect(tr1.body.cached).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Second identical call serves from Redis cache
    const tr2 = await request(app)
      .post('/api/ai/translate')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ text: 'नमस्ते भाई कल मिलते हैं', sourceLang: 'auto', targetLang: 'en' });
    expect(tr2.status).toBe(200);
    expect(tr2.body.cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Upstream failure across all providers returns graceful fallback instead of crashing call
    (fetchMock as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('network down'));
    const trFail = await request(app)
      .post('/api/ai/translate')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ text: 'Bonjour tout le monde', sourceLang: 'fr', targetLang: 'en' });
    expect(trFail.status).toBe(200);
    expect(trFail.body.unavailable).toBe(true);
    expect(trFail.body.result).toBe('Bonjour tout le monde');
  });

  it('configures Family Guardian and dispatches live scam alerts, audit logs & direct alert message', async () => {
    const emitted: Array<{ userId: string; event: string; payload: unknown }> = [];
    const { app } = makeApp({
      emitter: {
        toUser(userId, ev, ...args) {
          emitted.push({ userId, event: ev, payload: args[0] });
        },
        toConversation(_c, _ev, ..._args) {},
        async joinConversation() {},
        async leaveConversation() {},
      },
    });
    const mom = await register(app, 'mom@king.test', 'Mom');
    const son = await register(app, 'son@king.test', 'Son');

    // Cannot pick yourself as Family Guardian
    await request(app)
      .patch('/api/users/me/guardian')
      .set('Authorization', `Bearer ${mom.token}`)
      .send({ guardianUserId: mom.id })
      .expect(400);

    // Save Son as Mom's Family Guardian
    const saveG = await request(app)
      .patch('/api/users/me/guardian')
      .set('Authorization', `Bearer ${mom.token}`)
      .send({ guardianUserId: son.id });
    expect(saveG.status).toBe(200);
    expect(saveG.body.guardianName).toBe('Son');

    // Trigger high-risk Digital Arrest alert
    const alertRes = await request(app)
      .post('/api/safety/scam-alert')
      .set('Authorization', `Bearer ${mom.token}`)
      .send({
        source: 'call',
        category: 'digital_arrest',
        score: 90,
        signals: ['Mentions "digital arrest"'],
        excerpt: 'CBI officer stay on video call',
      });
    expect(alertRes.status).toBe(201);
    expect(alertRes.body.guardianNotified).toBe(true);
    expect(alertRes.body.guardianName).toBe('Son');

    // Audit log recorded + real-time socket alert emitted to Son
    const audit = await AuditLog.findOne({ action: 'scam_shield_alert' }).lean();
    expect(audit).toBeTruthy();
    expect(
      emitted.some((e) => e.userId === son.id && e.event === 'safety:scam-alert'),
    ).toBe(true);

    // Direct chat alert message created in Son's conversations
    const sonConvs = await request(app)
      .get('/api/conversations')
      .set('Authorization', `Bearer ${son.token}`);
    expect(sonConvs.status).toBe(200);
    expect(sonConvs.body.length).toBeGreaterThanOrEqual(1);
    expect(sonConvs.body[0].lastMessage.text).toContain('Family Scam Shield Alert');
  });
});
