import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { DPDP_NOTICE_VERSION } from '@chat/shared';
import { AuditLog } from '../src/modules/safety/auditLog.model.js';
import { User } from '../src/modules/users/user.model.js';
import { makeApp } from './setup.js';

describe('India DPDP Rules 2025 compliance controls', () => {
  afterEach(() => {
    delete process.env.DPDP_BREACH_NOTICE;
    delete process.env.PRIVACY_CONTACT_EMAIL;
  });

  it('publishes DPDP policy metadata, subprocessors, 365-day retention, and breach notice hook', async () => {
    process.env.PRIVACY_CONTACT_EMAIL = 'dpo@relay.test';
    process.env.DPDP_BREACH_NOTICE = 'Investigating an upstream incident — reset passwords if alerted.';

    const { app } = makeApp();
    const res = await request(app).get('/api/dpdp/policy');
    expect(res.status).toBe(200);
    expect(res.body.noticeVersion).toBe(DPDP_NOTICE_VERSION);
    expect(res.body.privacyContact.email).toBe('dpo@relay.test');
    expect(res.body.retention.securityLogsDays).toBe(365);
    expect(res.body.retention.inactiveAccountYears).toBe(3);
    expect(res.body.retention.inactiveAccountNoticeHours).toBe(48);
    expect(Array.isArray(res.body.subprocessors)).toBe(true);
    expect(res.body.subprocessors.length).toBeGreaterThanOrEqual(5);
    expect(res.body.breachNotice).toContain('Investigating an upstream incident');

    const ready = await request(app).get('/api/health/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.breachNotice).toContain('Investigating an upstream incident');
  });

  it('records consent on signup, enforces AI & guardian withdrawal, tracks nominee & grievance tickets, and retains 1y audit logs on erasure', async () => {
    const { app } = makeApp();
    const suffix = Date.now().toString().slice(-6);

    const reg = await request(app).post('/api/auth/register').send({
      email: `dpdp-${suffix}@example.com`,
      password: 'strong-password-123',
      name: 'DPDP User',
      dpdpConsentAccepted: true,
      dpdpNoticeVersion: DPDP_NOTICE_VERSION,
      ageConfirmed18Plus: true,
    });
    expect(reg.status).toBe(201);
    const token = reg.body.accessToken as string;
    const userId = reg.body.user.id as string;

    const guardianReg = await request(app).post('/api/auth/register').send({
      email: `dpdp-guard-${suffix}@example.com`,
      password: 'strong-password-123',
      name: 'Guardian User',
    });
    expect(guardianReg.status).toBe(201);
    const guardianId = guardianReg.body.user.id as string;

    // Peer serialization must never leak private DPDP consent or nominee metadata.
    expect(reg.body.user.dpdpConsent).toBeUndefined();

    // Consent receipt persisted and 1-year TTL set on AuditLog entries.
    const consentRes = await request(app)
      .get('/api/dpdp/consent')
      .set('Authorization', `Bearer ${token}`);
    expect(consentRes.status).toBe(200);
    expect(consentRes.body.noticeVersion).toBe(DPDP_NOTICE_VERSION);
    expect(consentRes.body.ageConfirmed18Plus).toBe(true);
    expect(consentRes.body.consentedAt).toBeTruthy();

    const auditEntry = await AuditLog.findOne({ userId, action: 'dpdp_consent_granted' }).lean();
    expect(auditEntry).not.toBeNull();
    expect(auditEntry?.expiresAt).toBeInstanceOf(Date);
    const ttlDays = ((auditEntry!.expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
    expect(ttlDays).toBeGreaterThan(360);
    expect(ttlDays).toBeLessThan(370);

    // Link a Family Scam Shield guardian first, then withdraw consent -> guardian cleared.
    const setGuard = await request(app)
      .patch('/api/users/me/guardian')
      .set('Authorization', `Bearer ${token}`)
      .send({ guardianUserId: guardianId });
    expect(setGuard.status).toBe(200);

    const withdraw = await request(app)
      .patch('/api/dpdp/consent')
      .set('Authorization', `Bearer ${token}`)
      .send({ aiAndTranslation: false, scamShieldGuardian: false });
    expect(withdraw.status).toBe(200);
    expect(withdraw.body.optionalConsents.aiAndTranslation).toBe(false);
    expect(withdraw.body.optionalConsents.scamShieldGuardian).toBe(false);

    const afterGuard = await User.findById(userId, { guardianUserId: 1 }).lean();
    expect(afterGuard?.guardianUserId).toBeNull();

    // Withdrawing AI consent blocks /api/ai/translate with 403 CONSENT_WITHDRAWN.
    const blockedTr = await request(app)
      .post('/api/ai/translate')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'Hello world', sourceLang: 'en', targetLang: 'en' });
    expect(blockedTr.status).toBe(403);
    expect(blockedTr.body.error?.code).toBe('CONSENT_WITHDRAWN');

    // Re-enabling AI consent restores access cleanly.
    const regrant = await request(app)
      .patch('/api/dpdp/consent')
      .set('Authorization', `Bearer ${token}`)
      .send({ aiAndTranslation: true });
    expect(regrant.status).toBe(200);

    const okTr = await request(app)
      .post('/api/ai/translate')
      .set('Authorization', `Bearer ${token}`)
      .send({ text: 'Hello world', sourceLang: 'en', targetLang: 'en' });
    expect(okTr.status).toBe(200);

    // Nomination save & read.
    const badNominee = await request(app)
      .put('/api/dpdp/nominee')
      .set('Authorization', `Bearer ${token}`)
      .send({ nomineeName: 'Priya', nomineeContact: null });
    expect(badNominee.status).toBe(400);

    const goodNominee = await request(app)
      .put('/api/dpdp/nominee')
      .set('Authorization', `Bearer ${token}`)
      .send({ nomineeName: 'Priya Sharma', nomineeContact: 'priya@example.com' });
    expect(goodNominee.status).toBe(200);
    expect(goodNominee.body.nomineeName).toBe('Priya Sharma');
    expect(goodNominee.body.nomineeContact).toBe('priya@example.com');

    // Grievance ticket create & list.
    const reqCreate = await request(app)
      .post('/api/dpdp/requests')
      .set('Authorization', `Bearer ${token}`)
      .send({
        type: 'grievance',
        details: 'Please confirm when my archived backups are erased.',
        contactEmail: `dpdp-${suffix}@example.com`,
      });
    expect(reqCreate.status).toBe(201);
    expect(reqCreate.body.ticketId).toMatch(/^DPDP-\d{8}-[A-F0-9]{6}$/);

    const reqList = await request(app)
      .get('/api/dpdp/requests')
      .set('Authorization', `Bearer ${token}`);
    expect(reqList.status).toBe(200);
    expect(reqList.body.some((r: { ticketId: string }) => r.ticketId === reqCreate.body.ticketId)).toBe(true);

    // Account erasure deletes user PII while preserving 1-year security AuditLog records.
    const del = await request(app)
      .delete('/api/users/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ currentPassword: 'strong-password-123', confirmText: 'DELETE' });
    expect(del.status).toBe(200);
    expect(del.body.deleted).toBe(true);
    expect(del.body.retentionNotice).toContain('1 year');

    const goneUser = await User.findById(userId).lean();
    expect(goneUser).toBeNull();

    const retainedLogs = await AuditLog.find({ userId }).lean();
    expect(retainedLogs.length).toBeGreaterThanOrEqual(2);
    expect(retainedLogs.every((l) => l.expiresAt instanceof Date)).toBe(true);
  });
});
