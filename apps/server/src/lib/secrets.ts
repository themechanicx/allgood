import crypto from 'node:crypto';

export function deriveSubKey(masterSecret: string, domain: string): string {
  return crypto.createHmac('sha256', masterSecret).update(domain).digest('hex');
}
