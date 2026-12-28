import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { Message } from '../src/modules/messages/message.model.js';
import { makeApp } from './setup.js';

describe('chat persistence across sign-out/sign-in, cloud backup, export, and restore', () => {
  it('auto-saves texted peers to contacts and preserves conversations + contacts after logout and re-login', async () => {
    const { app } = makeApp();

    const uA = await request(app).post('/api/auth/register').send({
      phone: '9800011111',
      password: 'password-1234',
      name: 'User Alpha',
    });
    const uB = await request(app).post('/api/auth/register').send({
      phone: '9800022222',
      password: 'password-1234',
      name: 'User Beta',
    });
    expect(uA.status).toBe(201);
    expect(uB.status).toBe(201);

    const tokenA = uA.body.accessToken as string;
    const convRes = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ userId: uB.body.user.id });
    expect(convRes.status).toBe(201);

    // Log out and sign back in with the same phone number
    await request(app).post('/api/auth/logout');
    const relogin = await request(app).post('/api/auth/login').send({
      phone: '9800011111',
      password: 'password-1234',
    });
    expect(relogin.status).toBe(200);
    const freshToken = relogin.body.accessToken as string;

    const contacts = await request(app)
      .get('/api/contacts')
      .set('Authorization', `Bearer ${freshToken}`);
    expect(contacts.status).toBe(200);
    expect(contacts.body.map((c: { id: string }) => c.id)).toContain(uB.body.user.id);

    const convs = await request(app)
      .get('/api/conversations')
      .set('Authorization', `Bearer ${freshToken}`);
    expect(convs.status).toBe(200);
    expect(convs.body.some((c: { id: string }) => c.id === convRes.body.id)).toBe(true);
  });

  it('supports GET backup status, POST cloud backup, GET export, and POST restore', async () => {
    const { app } = makeApp();

    const uA = await request(app).post('/api/auth/register').send({
      phone: '9800033333',
      password: 'password-1234',
      name: 'Backup Owner',
    });
    const uB = await request(app).post('/api/auth/register').send({
      phone: '9800044444',
      password: 'password-1234',
      name: 'Backup Peer',
    });
    const tokenA = uA.body.accessToken as string;

    await request(app)
      .patch('/api/users/me')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ bio: 'Original bio', websiteLink: 'https://example.com' });

    const conv = await request(app)
      .post('/api/conversations/direct')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ userId: uB.body.user.id });

    const msg = await Message.create({
      conversationId: conv.body.id,
      senderId: uA.body.user.id,
      clientId: '11111111-1111-4111-8111-111111111111',
      type: 'text',
      text: 'Important message to back up',
    });

    await request(app)
      .post(`/api/conversations/${conv.body.id}/messages/${msg._id.toString()}/star`)
      .set('Authorization', `Bearer ${tokenA}`);

    await request(app)
      .post('/api/contacts/by-phone')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ phone: '9800055555', displayName: 'Unjoined Friend' });

    // 1. Initial backup status
    const st1 = await request(app)
      .get('/api/users/me/backup/status')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(st1.status).toBe(200);
    expect(st1.body.cloudSynced).toBe(true);
    expect(st1.body.lastBackupAt).toBeNull();
    expect(st1.body.counts.conversations).toBe(1);
    expect(st1.body.counts.messages).toBe(1);
    expect(st1.body.counts.contacts).toBe(1);
    expect(st1.body.counts.pendingInvites).toBe(1);
    expect(st1.body.counts.starredMessages).toBe(1);

    // 2. Run cloud backup
    const cloud = await request(app)
      .post('/api/users/me/backup/cloud')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ autoBackup: 'weekly' });
    expect(cloud.status).toBe(200);
    expect(cloud.body.autoBackup).toBe('weekly');
    expect(cloud.body.lastBackupAt).toEqual(expect.any(String));
    expect(cloud.body.sizeBytes).toBeGreaterThan(50);

    // 3. Export backup JSON
    const exported = await request(app)
      .get('/api/users/me/backup/export')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(exported.status).toBe(200);
    expect(exported.body.version).toBe(1);
    expect(exported.body.conversations[0].messages[0].text).toBe('Important message to back up');

    // 4. Delete contact/bio/star and restore from export JSON
    await request(app)
      .delete(`/api/contacts/${uB.body.user.id}`)
      .set('Authorization', `Bearer ${tokenA}`);
    await request(app)
      .patch('/api/users/me')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ bio: 'Cleared' });

    const restored = await request(app)
      .post('/api/users/me/backup/restore')
      .set('Authorization', `Bearer ${tokenA}`)
      .send(exported.body);
    expect(restored.status).toBe(200);
    expect(restored.body.ok).toBe(true);
    expect(restored.body.restoredContacts).toBe(1);
    expect(restored.body.profileUpdated).toBe(true);

    const meAfter = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(meAfter.body.user.bio).toBe('Original bio');
  });
});
