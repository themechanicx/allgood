import {
  callActionSchema,
  callCollabSchema,
  callIceSchema,
  callInviteSchema,
  callMediaStateSchema,
  callRejectSchema,
  callSdpSchema,
  type CallAckResult,
} from '@chat/shared';
import type { Logger } from 'pino';
import type { CallService } from '../../modules/calls/call.service.js';
import type { SocketHandlerContext } from '../io.js';
import type { AppSocket } from '../types.js';

export interface CallHandlerContext extends SocketHandlerContext {
  callService: CallService;
  logger?: Logger;
}

export function registerCallHandlers(socket: AppSocket, ctx: CallHandlerContext): void {
  const { userId, emitter, conversationService, callService, logger } = ctx;

  socket.on('call:invite', (payload, ack) => {
    const safeAck = (res: CallAckResult) => {
      if (typeof ack === 'function') ack(res);
    };

    void (async () => {
      try {
        const parsed = callInviteSchema.safeParse(payload);
        if (!parsed.success) {
          safeAck({ ok: false, error: 'VALIDATION_ERROR' });
          return;
        }
        try {
          await conversationService.assertMember(parsed.data.conversationId, userId);
        } catch {
          safeAck({ ok: false, error: 'FORBIDDEN' });
          return;
        }

        const result = await callService.inviteOrJoin(
          userId,
          parsed.data.conversationId,
          parsed.data.kind,
        );
        if (!result.ok) {
          safeAck({ ok: false, error: result.error });
          return;
        }
        safeAck({ ok: true, call: result.call });
      } catch (err) {
        logger?.error({ err, userId }, 'Failed to handle call:invite');
        safeAck({ ok: false, error: 'INTERNAL_ERROR' });
      }
    })();
  });

  socket.on('call:accept', (payload, ack) => {
    const safeAck = (res: CallAckResult) => {
      if (typeof ack === 'function') ack(res);
    };

    void (async () => {
      try {
        const parsed = callActionSchema.safeParse(payload);
        if (!parsed.success) {
          safeAck({ ok: false, error: 'VALIDATION_ERROR' });
          return;
        }
        const activeCall = await callService.acceptOrJoin(userId, parsed.data.callId);
        if (!activeCall.ok) {
          safeAck({ ok: false, error: activeCall.error });
          return;
        }
        safeAck({ ok: true, call: activeCall.call });
      } catch (err) {
        logger?.error({ err, userId }, 'Failed to handle call:accept');
        safeAck({ ok: false, error: 'INTERNAL_ERROR' });
      }
    })();
  });

  socket.on('call:reject', (payload) => {
    void (async () => {
      const parsed = callRejectSchema.safeParse(payload);
      if (!parsed.success) return;
      await callService.reject(userId, parsed.data.callId).catch((err: unknown) => {
        logger?.error({ err, userId }, 'Failed to handle call:reject');
      });
    })();
  });

  socket.on('call:offer', (payload) => {
    const parsed = callSdpSchema.safeParse(payload);
    if (!parsed.success) return;
    const call = callService.assertParticipant(parsed.data.callId, userId, parsed.data.toUserId);
    if (!call) return;
    emitter.toUser(parsed.data.toUserId, 'call:offer', {
      callId: parsed.data.callId,
      fromUserId: userId,
      sdp: parsed.data.sdp,
    });
  });

  socket.on('call:answer', (payload) => {
    const parsed = callSdpSchema.safeParse(payload);
    if (!parsed.success) return;
    const call = callService.assertParticipant(parsed.data.callId, userId, parsed.data.toUserId);
    if (!call) return;
    emitter.toUser(parsed.data.toUserId, 'call:answer', {
      callId: parsed.data.callId,
      fromUserId: userId,
      sdp: parsed.data.sdp,
    });
  });

  socket.on('call:ice', (payload) => {
    const parsed = callIceSchema.safeParse(payload);
    if (!parsed.success) return;
    const call = callService.assertParticipant(parsed.data.callId, userId, parsed.data.toUserId);
    if (!call) return;
    emitter.toUser(parsed.data.toUserId, 'call:ice', {
      callId: parsed.data.callId,
      fromUserId: userId,
      candidate: parsed.data.candidate,
    });
  });

  socket.on('call:media-state', (payload) => {
    const parsed = callMediaStateSchema.safeParse(payload);
    if (!parsed.success) return;
    const mediaState = {
      audioEnabled: parsed.data.audioEnabled,
      videoEnabled: parsed.data.videoEnabled,
      screenSharing: parsed.data.screenSharing,
    };
    const updated = callService.updateMediaState(userId, parsed.data.callId, mediaState);
    if (!updated) return;
    for (const peerId of updated.recipients) {
      emitter.toUser(peerId, 'call:media-state', {
        callId: parsed.data.callId,
        userId,
        mediaState,
      });
    }
  });

  socket.on('call:collab', (payload) => {
    const parsed = callCollabSchema.safeParse(payload);
    if (!parsed.success) return;
    const recipients = callService.getCallRecipients(parsed.data.callId, userId);
    for (const peerId of recipients) {
      emitter.toUser(peerId, 'call:collab', {
        callId: parsed.data.callId,
        fromUserId: userId,
        kind: parsed.data.kind,
        payload: parsed.data.payload,
      });
    }
  });

  socket.on('call:end', (payload) => {
    void (async () => {
      const parsed = callActionSchema.safeParse(payload);
      if (!parsed.success) return;
      await callService.leave(userId, parsed.data.callId).catch((err: unknown) => {
        logger?.error({ err, userId }, 'Failed to handle call:end');
      });
    })();
  });
}
