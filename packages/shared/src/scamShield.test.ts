import { describe, expect, it } from 'vitest';
import { analyzeScamText } from './scamShield.js';

describe('analyzeScamText', () => {
  it('detects English and Hinglish digital arrest scams', () => {
    const en = analyzeScamText(
      'This is CBI cyber crime officer. You are under digital arrest for a seized FedEx parcel. Stay on video call.',
    );
    expect(en.level).toBe('danger');
    expect(en.category).toBe('digital_arrest');
    expect(en.score).toBeGreaterThanOrEqual(55);

    const hi = analyzeScamText(
      'Aapka parcel pakda gaya hai, giraftari warrant nikla hai. Video call mat katna kisi ko mat batana.',
    );
    expect(hi.level).toBe('danger');
    expect(hi.category).toBe('digital_arrest');
  });

  it('detects OTP and remote-access takeover attempts', () => {
    const otp = analyzeScamText('Please share the 6-digit OTP immediately, your KYC expired and bank account blocked');
    expect(otp.level).toBe('danger');
    expect(otp.category).toBe('otp_remote_access');

    const remote = analyzeScamText('Install AnyDesk and screen share karo, otp batao fast');
    expect(remote.level).toBe('danger');
    expect(remote.category).toBe('otp_remote_access');
  });

  it('detects UPI payment traps and malicious links', () => {
    const upi = analyzeScamText('Enter your UPI PIN to receive your cashback refund of 5000 rupees');
    expect(upi.level).toBe('danger');
    expect(upi.category).toBe('upi_payment_trap');

    const apk = analyzeScamText('Download urgent update https://bank-update.example/hdfc-kyc.apk');
    expect(apk.level).toBe('danger');
    expect(apk.category).toBe('malicious_link');

    const shortBait = analyzeScamText('Your KYC is blocked, click https://bit.ly/fake123 to verify');
    expect(shortBait.level).toBe('danger');
    expect(shortBait.category).toBe('malicious_link');
  });

  it('returns safe with score 0 on normal everyday messages', () => {
    for (const msg of [
      'hello from A',
      'Let us meet at 5pm near the metro station',
      'Did you send the project PDF for tomorrow?',
      'Happy birthday! Call me when you are free.',
      'Bhai kal dinner pe milte hain',
    ]) {
      const res = analyzeScamText(msg);
      expect(res.level).toBe('safe');
      expect(res.score).toBe(0);
      expect(res.category).toBeNull();
    }
  });
});
