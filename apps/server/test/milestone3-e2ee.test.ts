import crypto from 'node:crypto';
import {
  encryptE2eeMessage,
  exportPublicKeyJwk,
  generateDeviceIdentityKeyPair,
} from '@chat/shared';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { Message } from '../src/modules/messages/message.model.js';
import { makeApp } from './setup.js';

async function register(app: ReturnType<typeof makeApp>['app'], email: string, name: string) {
  const res = await request(app).post('/api/auth/register').send({
    email,
    password: 'strong-password-123',
    name,
  });
  expect(res.status).toBe(201);
  return { id: res.body.user.id as string, token: res.body.accessToken as string };
}

describe('Milestone 3: True E2EE Secret Chats & Security Audit Log', () => {
  it('registers device public keys (rejects private d), enforces ciphertext-only storage, and logs security events', async () => {
    const { app } = makeApp();
    const alice = await register(app, 'alice@e2ee.test', 'Alice');
    const bob = await register(app, 'bob@e2ee.test', 'Bob');

    const alicePair = await generateDeviceIdentityKeyPair(true);
    const bobPair = await generateDeviceIdentityKeyPair(false);
    const alicePub = await exportPublicKeyJwk(alicePair.publicKey);
    const bobPub = await exportPublicKeyJwk(bobPair.publicKey);
    const alicePrivJwk = await globalThis.crypto.subtle.exportKey('jwk', alicePair.privateKey);

    // Reject private key material ('d')
    await request(app)
      .post('/api/keys/devices')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        deviceId: 'dev_bad_1',
        deviceLabel: 'Leak Attempt',
        publicKeyJwk: { ...alicePub, d: alicePrivJwk.d },
      })
      .expect(400);

    // Register valid public keys
    const k1 = await request(app)
      .post('/api/keys/devices')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ deviceId: 'dev_alice_1', deviceLabel: 'Alice Browser', publicKeyJwk: alicePub });
    expect(k1.status).toBe(201);
    expect(k1.body.fingerprint).toHaveLength(64);

    await request(app)
      .post('/api/keys/devices')
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ deviceId: 'dev_bob_1', deviceLabel: 'Bob Browser', publicKeyJwk: bobPub })
      .expect(201);

    // Create Secret Chat
    const secretRes = await request(app)
      .post('/api/conversations/secret')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userId: bob.id });
    expect(secretRes.status).toBe(201);
    expect(secretRes.body.isSecretChat).toBe(true);
    expect(secretRes.body.encryptionMode).toBe('e2ee');
    const convId = secretRes.body.id as string;

    // Server MUST reject plaintext messages in Secret Chat
    const msgService = app.locals.messageService;
    await expect(
      msgService.create({
        conversationId: convId,
        senderId: alice.id,
        clientId: crypto.randomUUID(),
        type: 'text',
        text: 'forbidden plaintext',
      }),
    ).rejects.toMatchObject({ code: 'PLAINTEXT_NOT_ALLOWED_IN_SECRET_CHAT' });

    await expect(
      msgService.create({
        conversationId: convId,
        senderId: alice.id,
        clientId: crypto.randomUUID(),
        type: 'text',
        text: '',
      }),
    ).rejects.toMatchObject({ code: 'ENCRYPTION_REQUIRED' });

    // Encrypt client-side and verify raw DB document holds ZERO plaintext
    const secretText = 'ULTRA_PRIVATE_OTP_984211';
    const clientId = crypto.randomUUID();
    const aad = `${convId}|${alice.id}|${clientId}|v1`;
    const blob = await encryptE2eeMessage({
      myPrivateKey: alicePair.privateKey,
      peerPublicKeyJwk: bobPub,
      plaintext: secretText,
      aad,
    });

    const created = await msgService.create({
      conversationId: convId,
      senderId: alice.id,
      clientId,
      type: 'text',
      text: '',
      encryptedPayload: {
        ...blob,
        senderDeviceId: 'dev_alice_1',
        senderPublicKeyJwk: alicePub,
        recipientDeviceId: 'dev_bob_1',
        recipientPublicKeyJwk: bobPub,
      },
    });
    expect(created.created).toBe(true);

    const rawDoc = await Message.findById(created.message.id).lean();
    expect(rawDoc?.text).toBe('');
    expect(JSON.stringify(rawDoc)).not.toContain(secretText);
    expect(rawDoc?.encryptedPayload?.ciphertextB64).toBe(blob.ciphertextB64);

    // Revoke key + inspect audit log
    await request(app)
      .delete('/api/keys/devices/dev_alice_1')
      .set('Authorization', `Bearer ${alice.token}`)
      .expect(200);

    const activeAfterRevoke = await request(app)
      .get(`/api/keys/users/${alice.id}`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(activeAfterRevoke.body).toHaveLength(0);

    const audit = await request(app)
      .get('/api/users/me/audit-log')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(audit.status).toBe(200);
    const actions = (audit.body as { action: string }[]).map((a) => a.action);
    expect(actions).toContain('key_registered');
    expect(actions).toContain('secret_chat_created');
    expect(actions).toContain('key_revoked');
  });
});
