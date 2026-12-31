import mongoose from 'mongoose';
import type { Logger } from 'pino';
import { recordAuditLog } from '../modules/safety/auditLog.model.js';

export interface SecurityAuditEvent {
  actorId?: string | null;
  action: string;
  targetId?: string | null;
  ip?: string | null;
  outcome: 'success' | 'failure' | 'blocked';
  meta?: Record<string, string | number | boolean | null>;
  log?: Logger;
}

export function recordSecurityAudit(event: SecurityAuditEvent): void {
  const safeActor = typeof event.actorId === 'string' && event.actorId ? event.actorId : null;
  event.log?.info(
    {
      securityAudit: true,
      action: event.action,
      actorId: safeActor,
      targetId: event.targetId ?? null,
      ip: event.ip ?? null,
      outcome: event.outcome,
      ...(event.meta ? { meta: event.meta } : {}),
    },
    `security:${event.action}:${event.outcome}`,
  );

  if (safeActor && /^[a-fA-F0-9]{24}$/.test(safeActor) && mongoose.isValidObjectId(safeActor)) {
    void recordAuditLog(safeActor, event.action, {
      outcome: event.outcome,
      ...(event.targetId ? { targetId: event.targetId } : {}),
      ...(event.ip ? { ip: event.ip } : {}),
      ...(event.meta ?? {}),
    });
  }
}
