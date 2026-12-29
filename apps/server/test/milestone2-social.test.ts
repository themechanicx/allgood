import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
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

describe('Milestone 2: Stories, Channels, Communities, Events, Live Location, Contacts', () => {
  it('supports usernames, contacts, close friends, and stories with privacy/viewers/reactions/reply', async () => {
    const { app } = makeApp();
    const alice = await register(app, 'alice@m2.test', 'Alice');
    const bob = await register(app, 'bob@m2.test', 'Bob');
    const carol = await register(app, 'carol@m2.test', 'Carol');

    // Username + conflict check
    const u1 = await request(app)
      .patch('/api/users/me')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ username: 'alice_m2' });
    expect(u1.status).toBe(200);
    expect(u1.body.username).toBe('alice_m2');

    const clash = await request(app)
      .patch('/api/users/me')
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ username: 'alice_m2' });
    expect(clash.status).toBe(409);

    // Contacts + Close Friends
    const addContact = await request(app)
      .post('/api/contacts')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userId: bob.id });
    expect(addContact.status).toBe(201);

    const contacts = await request(app)
      .get('/api/contacts')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(contacts.body).toHaveLength(1);
    expect(contacts.body[0].id).toBe(bob.id);

    const cf = await request(app)
      .put('/api/users/me/close-friends')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userIds: [bob.id] });
    expect(cf.status).toBe(200);

    // Close-friends story: visible to Bob, hidden from Carol
    const storyRes = await request(app)
      .post('/api/stories')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ kind: 'text', text: 'VIP preview!', privacy: 'close_friends', ttlHours: 24 });
    expect(storyRes.status).toBe(201);
    const storyId = storyRes.body.id as string;

    const bobFeed = await request(app)
      .get('/api/stories')
      .set('Authorization', `Bearer ${bob.token}`);
    expect(bobFeed.status).toBe(200);
    expect(bobFeed.body).toHaveLength(1);
    expect(bobFeed.body[0].stories[0].text).toBe('VIP preview!');

    const carolFeed = await request(app)
      .get('/api/stories')
      .set('Authorization', `Bearer ${carol.token}`);
    expect(carolFeed.status).toBe(200);
    expect(carolFeed.body).toHaveLength(0);

    // View + viewer list + reaction + DM reply
    await request(app)
      .post(`/api/stories/${storyId}/view`)
      .set('Authorization', `Bearer ${bob.token}`)
      .expect(200);
    const viewers = await request(app)
      .get(`/api/stories/${storyId}/viewers`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(viewers.status).toBe(200);
    expect(viewers.body).toHaveLength(1);
    expect(viewers.body[0].user.id).toBe(bob.id);

    const reacted = await request(app)
      .post(`/api/stories/${storyId}/react`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ emoji: '🔥' });
    expect(reacted.status).toBe(200);
    expect(reacted.body.reactions[0].emoji).toBe('🔥');

    const reply = await request(app)
      .post(`/api/stories/${storyId}/reply`)
      .set('Authorization', `Bearer ${bob.token}`)
      .send({ text: 'Love this!' });
    expect(reply.status).toBe(201);
    expect(reply.body.message.text).toContain('Love this!');

    // Delete story
    await request(app)
      .delete(`/api/stories/${storyId}`)
      .set('Authorization', `Bearer ${alice.token}`)
      .expect(204);

    // WhatsApp-style contacts-only enforcement: strangers cannot see even legacy 'everyone' or 'contacts' status
    const publicAttempt = await request(app)
      .post('/api/stories')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ kind: 'text', text: 'Contacts only check', privacy: 'everyone', ttlHours: 24 });
    expect(publicAttempt.status).toBe(201);
    const pubId = publicAttempt.body.id as string;

    // One-way contact (Alice saved Dave, Dave did NOT save Alice, no DM) cannot see it
    const dave = await register(app, 'dave@m2.test', 'Dave');
    await request(app)
      .post('/api/contacts')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ userId: dave.id })
      .expect(201);
    const daveOneWay = await request(app)
      .get('/api/stories')
      .set('Authorization', `Bearer ${dave.token}`);
    expect(daveOneWay.body).toHaveLength(0);

    // Stranger (Carol) cannot see or interact with it
    const carolStranger = await request(app)
      .get('/api/stories')
      .set('Authorization', `Bearer ${carol.token}`);
    expect(carolStranger.body).toHaveLength(0);
    await request(app)
      .post(`/api/stories/${pubId}/view`)
      .set('Authorization', `Bearer ${carol.token}`)
      .expect(403);
    await request(app)
      .post(`/api/stories/${pubId}/react`)
      .set('Authorization', `Bearer ${carol.token}`)
      .send({ emoji: '❤️' })
      .expect(403);
    await request(app)
      .post(`/api/stories/${pubId}/reply`)
      .set('Authorization', `Bearer ${carol.token}`)
      .send({ text: 'Stranger reply' })
      .expect(403);

    // Default privacy is now 'contacts'; mutual contact (Dave adds Alice) CAN see both statuses
    const defaultStory = await request(app)
      .post('/api/stories')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ kind: 'text', text: 'Default mutual status', ttlHours: 24 });
    expect(defaultStory.status).toBe(201);
    expect(defaultStory.body.privacy).toBe('contacts');

    await request(app)
      .post('/api/contacts')
      .set('Authorization', `Bearer ${dave.token}`)
      .send({ userId: alice.id })
      .expect(201);
    const daveMutual = await request(app)
      .get('/api/stories')
      .set('Authorization', `Bearer ${dave.token}`);
    expect(daveMutual.body).toHaveLength(1);
    expect(daveMutual.body[0].stories).toHaveLength(2);
  });

  it('supports Broadcast Channels, polls, comments, analytics, and live broadcast room', async () => {
    const { app } = makeApp();
    const admin = await register(app, 'admin@ch.test', 'Admin');
    const reader = await register(app, 'reader@ch.test', 'Reader');

    const chRes = await request(app)
      .post('/api/channels')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        handle: 'relay_news',
        title: 'Relay News',
        description: 'Official announcements',
        isPublic: true,
        allowComments: true,
      });
    expect(chRes.status).toBe(201);
    const chId = chRes.body.id as string;

    // Non-admin cannot post
    await request(app)
      .post(`/api/channels/${chId}/posts`)
      .set('Authorization', `Bearer ${reader.token}`)
      .send({ text: 'Spam' })
      .expect(403);

    // Reader discovers and follows
    const disc = await request(app)
      .get('/api/channels?q=relay')
      .set('Authorization', `Bearer ${reader.token}`);
    expect(disc.body).toHaveLength(1);

    await request(app)
      .post(`/api/channels/${chId}/follow`)
      .set('Authorization', `Bearer ${reader.token}`)
      .expect(200);

    // Admin posts with poll
    const postRes = await request(app)
      .post(`/api/channels/${chId}/posts`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        text: 'Release v2 live!',
        poll: { question: 'Favorite feature?', options: ['Stories', 'Channels'], allowMultiple: false },
      });
    expect(postRes.status).toBe(201);
    const postId = postRes.body.id as string;
    const optionId = postRes.body.poll.options[0].id as string;

    // Reader views, reacts, votes, comments
    await request(app)
      .post(`/api/channels/${chId}/posts/${postId}/view`)
      .set('Authorization', `Bearer ${reader.token}`)
      .expect(200);
    await request(app)
      .post(`/api/channels/${chId}/posts/${postId}/react`)
      .set('Authorization', `Bearer ${reader.token}`)
      .send({ emoji: '🔥' })
      .expect(200);
    const voted = await request(app)
      .post(`/api/channels/${chId}/posts/${postId}/vote`)
      .set('Authorization', `Bearer ${reader.token}`)
      .send({ optionId });
    expect(voted.body.poll.options[0].voterIds).toContain(reader.id);

    await request(app)
      .post(`/api/channels/${chId}/posts/${postId}/comments`)
      .set('Authorization', `Bearer ${reader.token}`)
      .send({ text: 'Awesome release!' })
      .expect(201);

    // Analytics + live toggle
    const analytics = await request(app)
      .get(`/api/channels/${chId}/analytics`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(analytics.status).toBe(200);
    expect(analytics.body.followerCount).toBe(2);
    expect(analytics.body.totalViews).toBe(2);
    expect(analytics.body.totalReactions).toBe(1);
    expect(analytics.body.totalComments).toBe(1);

    const liveOn = await request(app)
      .post(`/api/channels/${chId}/live`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ active: true });
    expect(liveOn.status).toBe(200);
    expect(typeof liveOn.body.liveRoomCode).toBe('string');
  });

  it('supports Communities with Announcements + topics + approval, group invite links, message sequence, revisions, events & live location', async () => {
    const { app } = makeApp();
    const owner = await register(app, 'owner@comm.test', 'Owner');
    const member = await register(app, 'member@comm.test', 'Member');

    // Community creation auto-creates Announcements & General
    const commRes = await request(app)
      .post('/api/communities')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Builders Hub', description: 'Makers chat', isPublic: true, requireApproval: true });
    expect(commRes.status).toBe(201);
    const commId = commRes.body.id as string;
    const inviteCode = commRes.body.inviteCode as string;
    expect(commRes.body.topics).toHaveLength(2);

    // Join goes to pending queue
    const joinRes = await request(app)
      .post(`/api/communities/join/${inviteCode}`)
      .set('Authorization', `Bearer ${member.token}`);
    expect(joinRes.status).toBe(200);
    expect(joinRes.body.status).toBe('pending');

    // Owner approves member
    const approved = await request(app)
      .post(`/api/communities/${commId}/approve/${member.id}`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(approved.status).toBe(200);
    expect(approved.body.memberCount).toBe(2);

    // Owner creates new topic
    const topicRes = await request(app)
      .post(`/api/communities/${commId}/topics`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Releases' });
    expect(topicRes.status).toBe(201);
    expect(topicRes.body.topics).toHaveLength(3);

    // Message sequence, edit revisions, event RSVP, live location via messageService
    const generalConvId = commRes.body.topics[1].conversationId as string;
    const msgService = app.locals.messageService;
    const m1 = await msgService.create({
      conversationId: generalConvId,
      senderId: owner.id,
      clientId: crypto.randomUUID(),
      type: 'text',
      text: 'v1 text',
    });
    expect(typeof m1.message.sequence).toBe('number');
    const edited = await msgService.editMessage(owner.id, generalConvId, m1.message.id, 'v2 text');
    expect(edited.revisions).toHaveLength(1);
    expect(edited.revisions[0].text).toBe('v1 text');

    const ev = await msgService.create({
      conversationId: generalConvId,
      senderId: owner.id,
      clientId: crypto.randomUUID(),
      type: 'event',
      text: '',
      event: { title: 'Demo Day', startsAt: new Date(Date.now() + 86400_000).toISOString(), location: 'Online' },
    });
    const rsvpRes = await request(app)
      .post(`/api/conversations/${generalConvId}/messages/${ev.message.id}/rsvp`)
      .set('Authorization', `Bearer ${member.token}`)
      .send({ status: 'going' });
    expect(rsvpRes.status).toBe(200);
    expect(rsvpRes.body.event.rsvps.going).toContain(member.id);

    const loc = await msgService.create({
      conversationId: generalConvId,
      senderId: owner.id,
      clientId: crypto.randomUUID(),
      type: 'location',
      text: '',
      location: { latitude: 26.14, longitude: 91.73, label: 'Live', liveMinutes: 15 },
    });
    expect(loc.message.location.liveUntil).toBeTruthy();
    const moved = await request(app)
      .patch(`/api/conversations/${generalConvId}/messages/${loc.message.id}/location`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ latitude: 26.15, longitude: 91.74 });
    expect(moved.status).toBe(200);
    expect(moved.body.location.latitude).toBe(26.15);

    // Group invite + onlyAdminsCanPost
    const settingsRes = await request(app)
      .patch(`/api/conversations/${generalConvId}/settings`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ onlyAdminsCanPost: true, rotateInviteCode: true });
    expect(settingsRes.status).toBe(200);
    expect(settingsRes.body.onlyAdminsCanPost).toBe(true);
    expect(settingsRes.body.inviteCode).toBeTruthy();
  });
});
