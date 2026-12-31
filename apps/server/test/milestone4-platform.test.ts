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

describe('Milestone 4: Bots, Sandboxed Mini Apps, Business Studio, OpenAPI & AI Hooks', () => {
  it('supports Bot API token auth, SSRF webhook rejection, sendMessage with inline buttons, getUpdates, and callback queries', async () => {
    const { app } = makeApp();
    const dev = await register(app, 'dev@bot.test', 'Dev');
    const user = await register(app, 'user@bot.test', 'User');

    // Reject SSRF localhost webhook
    await request(app)
      .post('/api/bots')
      .set('Authorization', `Bearer ${dev.token}`)
      .send({ name: 'Bad Bot', username: 'bad_bot', webhookUrl: 'http://127.0.0.1:9999/hook' })
      .expect(400);

    // Create bot (token shown once)
    const createRes = await request(app)
      .post('/api/bots')
      .set('Authorization', `Bearer ${dev.token}`)
      .send({
        name: 'Helper Bot',
        username: 'helper_bot',
        description: 'Assists in allgood?',
        commands: [{ command: 'help', description: 'Show help' }],
      });
    expect(createRes.status).toBe(201);
    const botId = createRes.body.bot.id as string;
    const rawToken = createRes.body.token as string;
    expect(rawToken).toMatch(/^rly_bot_/);

    // Token auth: getMe
    const meRes = await request(app)
      .get('/api/bot/v1/getMe')
      .set('Authorization', `Bot ${rawToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.username).toBe('helper_bot');

    // Start chat as user -> bot sends message w/ inline button
    const chatRes = await request(app)
      .post(`/api/bots/${botId}/start`)
      .set('Authorization', `Bearer ${user.token}`);
    expect(chatRes.status).toBe(200);
    const convId = chatRes.body.id as string;

    const sendRes = await request(app)
      .post('/api/bot/v1/sendMessage')
      .set('Authorization', `Bot ${rawToken}`)
      .send({
        conversationId: convId,
        text: 'Choose an option:',
        inlineButtons: [[{ text: 'Confirm', callbackData: 'confirm:1' }]],
      });
    expect(sendRes.status).toBe(201);
    const msgId = sendRes.body.id as string;
    expect(sendRes.body.inlineButtons[0][0].text).toBe('Confirm');

    // User clicks inline button -> bot polls update
    await request(app)
      .post('/api/bots/callback')
      .set('Authorization', `Bearer ${user.token}`)
      .send({ conversationId: convId, messageId: msgId, callbackData: 'confirm:1' })
      .expect(200);

    const updates = await request(app)
      .get('/api/bot/v1/getUpdates')
      .set('Authorization', `Bot ${rawToken}`);
    expect(updates.status).toBe(200);
    expect(updates.body).toHaveLength(1);
    expect(updates.body[0].kind).toBe('callback_query');
    expect(updates.body[0].payload.data).toBe('confirm:1');

    // Rotate token invalidates old token
    const rot = await request(app)
      .post(`/api/bots/${botId}/rotate-token`)
      .set('Authorization', `Bearer ${dev.token}`);
    expect(rot.status).toBe(200);
    await request(app)
      .get('/api/bot/v1/getMe')
      .set('Authorization', `Bot ${rawToken}`)
      .expect(401);
  });

  it('supports sandboxed Mini Apps with HMAC launch signing, Business catalog/inquiries/appointments, OpenAPI docs, and honest AI status', async () => {
    const { app } = makeApp();
    const owner = await register(app, 'shop@biz.test', 'Shop Owner');
    const buyer = await register(app, 'buyer@biz.test', 'Buyer');

    // Mini Apps built-ins + register + HMAC verify + tamper reject
    const listApps = await request(app)
      .get('/api/miniapps')
      .set('Authorization', `Bearer ${buyer.token}`);
    expect(listApps.status).toBe(200);
    expect(listApps.body.length).toBeGreaterThanOrEqual(2);
    const appId = listApps.body[0].id as string;

    const launch = await request(app)
      .post(`/api/miniapps/${appId}/launch`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ theme: 'dark' });
    expect(launch.status).toBe(200);
    const verifyOk = await request(app)
      .post('/api/miniapps/verify-launch')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send(launch.body.payload);
    expect(verifyOk.body.valid).toBe(true);

    const verifyTampered = await request(app)
      .post('/api/miniapps/verify-launch')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ ...launch.body.payload, userId: 'attacker' });
    expect(verifyTampered.body.valid).toBe(false);

    // Business profile + catalog + inquiry + appointment
    await request(app)
      .put('/api/business/me')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ enabled: true, businessName: 'Assam Brews', category: 'Coffee', greetingMessage: 'Welcome!' })
      .expect(200);

    const itemRes = await request(app)
      .post('/api/business/me/catalog')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Single Origin Roast', price: 450, currency: 'INR', inStock: true });
    expect(itemRes.status).toBe(201);

    const inqRes = await request(app)
      .post(`/api/business/${owner.id}/inquiries`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ items: [{ itemId: itemRes.body.id, qty: 2 }], note: 'Morning delivery' });
    expect(inqRes.status).toBe(201);
    expect(inqRes.body.message.text).toContain('900.00');

    const apptRes = await request(app)
      .post(`/api/business/${owner.id}/appointments`)
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ startsAt: new Date(Date.now() + 86400_000).toISOString(), note: 'Tasting' });
    expect(apptRes.status).toBe(201);

    const analytics = await request(app)
      .get('/api/business/me/analytics')
      .set('Authorization', `Bearer ${owner.token}`);
    expect(analytics.body.catalogCount).toBe(1);
    expect(analytics.body.inquiriesCount).toBe(1);
    expect(analytics.body.appointmentsCount).toBe(1);

    // OpenAPI spec
    const docs = await request(app).get('/api/docs');
    expect(docs.status).toBe(200);
    expect(docs.body.openapi).toBe('3.0.3');

    // Honest AI status (disabled without GEMINI_API_KEY)
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    const aiStatus = await request(app)
      .get('/api/ai/status')
      .set('Authorization', `Bearer ${buyer.token}`);
    expect(aiStatus.status).toBe(200);
    expect(aiStatus.body.enabled).toBe(false);
    await request(app)
      .post('/api/ai/summarize')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ text: 'hello' })
      .expect(503);
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  });
});
