import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createCallService } from '../src/modules/calls/call.service.js';
import type { MessageService } from '../src/modules/messages/message.service.js';
import { User } from '../src/modules/users/user.model.js';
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

describe('WhatsApp Parity Wave 1 + Wave 2', () => {
  it('supports mute/favorite meta, disappearing timer, global search & media gallery', async () => {
    const { app } = makeApp();
    const alice = await register(app, 'alice@wp1.test', 'Alice');
    const bob = await register(app, 'bob@wp1.test', 'Bob');
    const carol = await register(app, 'carol@wp1.test', 'Carol');
    const messageService = app.locals.messageService as MessageService;

    const dmRes = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userId: bob.id });
    expect(dmRes.status).toBe(201);
    const dmId = dmRes.body.id as string;

    const groupRes = await request(app)
      .post('/api/conversations/group')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Team Parity', memberIds: [bob.id, carol.id] });
    expect(groupRes.status).toBe(201);
    const groupId = groupRes.body.id as string;

    // Favorite & Mute 8h
    const futureIso = new Date(Date.now() + 8 * 3600_000).toISOString();
    const metaRes = await request(app)
      .patch(`/api/conversations/${dmId}/meta`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ favorite: true, mutedUntil: futureIso });
    expect(metaRes.status).toBe(200);
    expect(metaRes.body.favorite).toBe(true);
    expect(metaRes.body.mutedUntil).toBeTruthy();

    // Unmute
    const unmuteRes = await request(app)
      .patch(`/api/conversations/${dmId}/meta`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ mutedUntil: null });
    expect(unmuteRes.status).toBe(200);
    expect(unmuteRes.body.mutedUntil).toBeNull();

    // Disappearing timer: non-admin in group rejected, admin succeeds
    await request(app)
      .patch(`/api/conversations/${groupId}/disappearing`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ ttlSeconds: 86400 })
      .expect(403);

    const timerRes = await request(app)
      .patch(`/api/conversations/${groupId}/disappearing`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ ttlSeconds: 86400 });
    expect(timerRes.status).toBe(200);
    expect(timerRes.body.disappearingTtlSec).toBe(86400);

    // New message in disappearing group automatically gets ephemeral expiration
    const ephemeralCreated = await messageService.create({
      conversationId: groupId,
      senderId: alice.id,
      clientId: 'wp1-disappear-1',
      type: 'text',
      text: 'This fades in 24h',
    });
    expect(ephemeralCreated.message.ephemeral?.ttlSeconds).toBe(86400);
    expect(ephemeralCreated.message.ephemeral?.expiresAt).toBeTruthy();

    // Seed messages for global search & media gallery in DM
    await messageService.create({
      conversationId: dmId,
      senderId: alice.id,
      clientId: 'wp1-link-1',
      type: 'text',
      text: 'Check out https://relay-two-woad.vercel.app for project notes',
    });
    await messageService.create({
      conversationId: dmId,
      senderId: bob.id,
      clientId: 'wp1-img-1',
      type: 'image',
      text: 'Holiday pic',
      skipOwnerCheck: true,
      attachment: {
        key: `attachments/${bob.id}/holiday.jpg`,
        name: 'holiday.jpg',
        size: 1234,
        mime: 'image/jpeg',
      },
    });
    await messageService.create({
      conversationId: dmId,
      senderId: alice.id,
      clientId: 'wp1-doc-1',
      type: 'file',
      text: '',
      skipOwnerCheck: true,
      attachment: {
        key: `attachments/${alice.id}/spec.pdf`,
        name: 'spec.pdf',
        size: 2048,
        mime: 'application/pdf',
      },
    });

    // Global cross-chat search
    const searchRes = await request(app)
      .get('/api/conversations/search-all?q=project')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.some((r: { message: { text: string } }) => r.message.text.includes('project notes'))).toBe(true);

    // Media / Docs / Links gallery
    const mediaRes = await request(app)
      .get(`/api/conversations/${dmId}/media?tab=media`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(mediaRes.status).toBe(200);
    expect(mediaRes.body).toHaveLength(1);
    expect(mediaRes.body[0].attachment?.name).toBe('holiday.jpg');

    const docsRes = await request(app)
      .get(`/api/conversations/${dmId}/media?tab=docs`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(docsRes.status).toBe(200);
    expect(docsRes.body).toHaveLength(1);
    expect(docsRes.body[0].attachment?.name).toBe('spec.pdf');

    const linksRes = await request(app)
      .get(`/api/conversations/${dmId}/media?tab=links`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(linksRes.status).toBe(200);
    expect(linksRes.body).toHaveLength(1);
  });

  it('enforces groupAdd, profilePhoto/about masking, silenceUnknownCallers & view-once audio', async () => {
    const { app, emitter, presence } = makeApp();
    const alice = await register(app, 'alice-priv@wp1.test', 'Alice');
    const bob = await register(app, 'bob-priv@wp1.test', 'Bob');
    const messageService = app.locals.messageService as MessageService;

    await User.updateOne(
      { _id: bob.id },
      { $set: { bio: 'Secret bio', avatarKey: `avatars/${bob.id}/pic.png` } },
    );

    const privRes = await request(app)
      .patch('/api/users/me')
      .set('Authorization', `Bearer ${bob.token}`)
      .send({
        privacy: {
          showLastSeen: 'nobody',
          sendReadReceipts: false,
          profilePhoto: 'nobody',
          about: 'nobody',
          groupAdd: 'nobody',
          silenceUnknownCallers: true,
          relayCallsOnly: true,
          disableLinkPreviews: true,
          hideMessagePreview: true,
          defaultSecretChats: true,
        },
      });
    expect(privRes.status).toBe(200);
    expect(privRes.body.privacy.groupAdd).toBe('nobody');
    expect(privRes.body.privacy.defaultSecretChats).toBe(true);

    await request(app)
      .post('/api/conversations/group')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Blocked Add', memberIds: [bob.id] })
      .expect(403);

    const dmRes = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userId: bob.id });
    expect(dmRes.status).toBe(201);
    const dmId = dmRes.body.id as string;
    const bobMember = dmRes.body.members.find((m: { user: { id: string } }) => m.user.id === bob.id);
    expect(bobMember.user.avatarUrl).toBeNull();
    expect(bobMember.user.bio).toBeNull();

    await User.updateOne({ _id: bob.id }, { $pull: { contactUserIds: alice.id } });
    const callService = createCallService({ emitter, presence, messageService });
    const silenced = await callService.inviteOrJoin(alice.id, dmId, 'audio');
    expect(silenced.ok).toBe(false);
    if (!silenced.ok) {
      expect(silenced.error).toMatch(/silences calls/i);
    }

    const voAudio = await messageService.create({
      conversationId: dmId,
      senderId: alice.id,
      clientId: 'wp1-vo-audio',
      type: 'audio',
      text: '',
      viewOnce: true,
      skipOwnerCheck: true,
      attachment: {
        key: `voices/${alice.id}/secret.webm`,
        name: 'secret.webm',
        size: 1000,
        mime: 'audio/webm',
        durationSec: 4,
      },
    });
    expect(voAudio.message.viewOnce).toBe(true);
    await request(app)
      .post(`/api/conversations/${dmId}/messages/${voAudio.message.id}/view-once`)
      .set('Authorization', `Bearer ${bob.token}`)
      .expect(200);
    await request(app)
      .post(`/api/conversations/${dmId}/messages/${voAudio.message.id}/view-once`)
      .set('Authorization', `Bearer ${bob.token}`)
      .expect(410);
  });

  it('supports voice status, contacts_except / only_share_with, mentions & status mute', async () => {
    const { app } = makeApp();
    const alice = await register(app, 'alice-st@wp1.test', 'Alice');
    const bob = await register(app, 'bob-st@wp1.test', 'Bob');
    const carol = await register(app, 'carol-st@wp1.test', 'Carol');

    await User.updateOne({ _id: alice.id }, { $addToSet: { contactUserIds: [bob.id, carol.id] } });
    await User.updateOne({ _id: bob.id }, { $addToSet: { contactUserIds: alice.id } });
    await User.updateOne({ _id: carol.id }, { $addToSet: { contactUserIds: alice.id } });

    const onlyRes = await request(app)
      .post('/api/stories')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        kind: 'audio',
        text: 'Quick voice update',
        mediaKey: `voices/${alice.id}/update.webm`,
        mediaMime: 'audio/webm',
        privacy: 'only_share_with',
        allowedUserIds: [bob.id],
        mentionedUserIds: [bob.id],
      });
    expect(onlyRes.status).toBe(201);
    expect(onlyRes.body.kind).toBe('audio');
    expect(onlyRes.body.mentionedUserIds).toContain(bob.id);

    const bobFeed1 = await request(app).get('/api/stories').set('Authorization', `Bearer ${bob.token}`);
    expect(bobFeed1.body).toHaveLength(1);

    const carolFeed1 = await request(app).get('/api/stories').set('Authorization', `Bearer ${carol.token}`);
    expect(carolFeed1.body).toHaveLength(0);

    await request(app)
      .post('/api/stories')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        kind: 'text',
        text: 'Everyone except Bob',
        privacy: 'contacts_except',
        excludedUserIds: [bob.id],
      })
      .expect(201);

    const bobFeed2 = await request(app).get('/api/stories').set('Authorization', `Bearer ${bob.token}`);
    expect(bobFeed2.body[0].stories).toHaveLength(1);

    await request(app).post(`/api/stories/mute/${alice.id}`).set('Authorization', `Bearer ${bob.token}`).expect(200);
    const mutedFeed = await request(app).get('/api/stories').set('Authorization', `Bearer ${bob.token}`);
    expect(mutedFeed.body[0].muted).toBe(true);

    await request(app).delete(`/api/stories/mute/${alice.id}`).set('Authorization', `Bearer ${bob.token}`).expect(204);
    const unmutedFeed = await request(app).get('/api/stories').set('Authorization', `Bearer ${bob.token}`);
    expect(unmutedFeed.body[0].muted).toBe(false);
  });

  it('supports Wave 2: self-chat, member tags, highlights, broadcasts, events +1, call links, lounge, categories, two-step PIN, passkeys & storage', async () => {
    const events: Array<{ event: string }> = [];
    const { app, emitter, presence } = makeApp({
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
    const alice = await register(app, 'alice-w2@wp2.test', 'Alice');
    const bob = await register(app, 'bob-w2@wp2.test', 'Bob');
    const messageService = app.locals.messageService as MessageService;

    // Self-chat
    const selfRes = await request(app)
      .post('/api/conversations/self')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(selfRes.status).toBe(201);
    expect(selfRes.body.members).toHaveLength(1);

    // Group + highlights-only + media visibility + member tag
    const groupRes = await request(app)
      .post('/api/conversations/group')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'Wave 2 Crew', memberIds: [bob.id] });
    expect(groupRes.status).toBe(201);
    const groupId = groupRes.body.id as string;

    const metaW2 = await request(app)
      .patch(`/api/conversations/${groupId}/meta`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ notifyMode: 'highlights', mediaVisibility: 'no' });
    expect(metaW2.status).toBe(200);
    expect(metaW2.body.notifyMode).toBe('highlights');
    expect(metaW2.body.mediaVisibility).toBe('no');

    const tagRes = await request(app)
      .patch(`/api/conversations/${groupId}/members/${bob.id}/tag`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ tag: 'Designer' });
    expect(tagRes.status).toBe(200);
    expect(
      tagRes.body.members.find((m: { user: { id: string } }) => m.user.id === bob.id).customTag,
    ).toBe('Designer');

    // Broadcast list -> send private DM blast
    const bcRes = await request(app)
      .post('/api/broadcasts')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ name: 'VIPs', recipientIds: [bob.id] });
    expect(bcRes.status).toBe(201);
    const sendBc = await request(app)
      .post(`/api/broadcasts/${bcRes.body.id}/send`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ text: 'Hello broadcast!' });
    expect(sendBc.status).toBe(200);
    expect(sendBc.body.sentCount).toBe(1);

    // Expanded event RSVP +1
    const evMsg = await messageService.create({
      conversationId: groupId,
      senderId: alice.id,
      clientId: 'wp2-ev-1',
      type: 'event',
      text: '',
      event: {
        title: 'Dinner',
        startsAt: new Date(Date.now() + 86400_000).toISOString(),
        endsAt: new Date(Date.now() + 90000_000).toISOString(),
        allowGuests: true,
      },
    });
    const rsvpRes = await request(app)
      .post(`/api/conversations/${groupId}/messages/${evMsg.message.id}/rsvp`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ status: 'going', withGuest: true });
    expect(rsvpRes.status).toBe(200);
    expect(rsvpRes.body.event.rsvps.plusOnes).toContain(bob.id);

    // Drop-in group voice lounge does NOT emit call:incoming
    const callService = createCallService({ emitter, presence, messageService });
    const loungeRes = await callService.inviteOrJoin(alice.id, groupId, 'audio', { lounge: true });
    expect(loungeRes.ok).toBe(true);
    expect(events.some((e) => e.event === 'call:incoming')).toBe(false);
    expect(events.some((e) => e.event === 'conversation:call-active')).toBe(true);

    // Scheduled call link + resolve
    const linkRes = await request(app)
      .post('/api/calls/links')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ title: 'Standup', kind: 'video' });
    expect(linkRes.status).toBe(201);
    const joinLink = await request(app)
      .get(`/api/calls/links/${linkRes.body.code}`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(joinLink.status).toBe(200);
    expect(joinLink.body.conversationId).toBeTruthy();

    // Channel category + voice update post
    const chRes = await request(app)
      .post('/api/channels')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ handle: 'tech_wave2', title: 'Tech News', category: 'tech' });
    expect(chRes.status).toBe(201);
    expect(chRes.body.category).toBe('tech');
    const chList = await request(app)
      .get('/api/channels?category=tech')
      .set('Authorization', `Bearer ${bob.token}`);
    expect(chList.status).toBe(200);
    expect(chList.body.some((c: { handle: string }) => c.handle === 'tech_wave2')).toBe(true);

    const chVoice = await request(app)
      .post(`/api/channels/${chRes.body.id}/posts`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        text: 'Audio note',
        mediaKey: `voices/${alice.id}/ch-note.webm`,
        mediaMime: 'audio/webm',
      });
    expect(chVoice.status).toBe(201);

    // Storage breakdown
    await messageService.create({
      conversationId: groupId,
      senderId: alice.id,
      clientId: 'wp2-storage-1',
      type: 'image',
      text: '',
      skipOwnerCheck: true,
      attachment: { key: `attachments/${alice.id}/st.jpg`, name: 'st.jpg', size: 4096, mime: 'image/jpeg' },
    });
    const stRes = await request(app)
      .get('/api/users/me/storage')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(stRes.status).toBe(200);
    expect(stRes.body.totalBytes).toBeGreaterThanOrEqual(4096);

    // Two-step verification PIN
    await request(app)
      .post('/api/users/me/two-step')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ pin: '123456', currentPassword: 'strong-password-123' })
      .expect(200);
    await request(app)
      .post('/api/auth/login')
      .send({ email: 'alice-w2@wp2.test', password: 'strong-password-123' })
      .expect(403);
    await request(app)
      .post('/api/auth/login')
      .send({ email: 'alice-w2@wp2.test', password: 'strong-password-123', twoStepPin: '123456' })
      .expect(200);

    // WebAuthn passkey register + login with real P-256 keypair
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const spkiB64 = publicKey.export({ format: 'der', type: 'spki' }).toString('base64');
    const regOpts = await request(app)
      .post('/api/auth/passkey/register-options')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(regOpts.status).toBe(200);
    await request(app)
      .post('/api/auth/passkey/register')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        challengeId: regOpts.body.challengeId,
        credentialId: 'cred-test-123456',
        publicKeySpki: spkiB64,
        label: 'Test EC Key',
      })
      .expect(201);

    const loginOpts = await request(app)
      .post('/api/auth/passkey/login-options')
      .send({ identifier: 'alice-w2@wp2.test' });
    expect(loginOpts.status).toBe(200);

    const clientDataBuf = Buffer.from(
      JSON.stringify({
        type: 'webauthn.get',
        challenge: loginOpts.body.challenge,
        origin: 'http://localhost:3000',
      }),
    );
    const authDataBuf = Buffer.alloc(37);
    crypto.createHash('sha256').update('localhost').digest().copy(authDataBuf, 0);
    authDataBuf[32] = 0x01; // UP flag
    authDataBuf.writeUInt32BE(1, 33); // signCount
    const clientDataHash = crypto.createHash('sha256').update(clientDataBuf).digest();
    const signature = crypto.sign('sha256', Buffer.concat([authDataBuf, clientDataHash]), privateKey);

    const pkLogin = await request(app)
      .post('/api/auth/passkey/login')
      .send({
        challengeId: loginOpts.body.challengeId,
        credentialId: 'cred-test-123456',
        authenticatorData: authDataBuf.toString('base64url'),
        clientDataJSON: clientDataBuf.toString('base64url'),
        signature: signature.toString('base64url'),
      });
    expect(pkLogin.status).toBe(200);
    expect(pkLogin.body.accessToken).toBeTruthy();

    // Honest GIF search status
    const gifRes = await request(app)
      .get('/api/gifs/search?q=hi')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(gifRes.status).toBe(200);
    expect(gifRes.body).toHaveProperty('configured');
  });
});
