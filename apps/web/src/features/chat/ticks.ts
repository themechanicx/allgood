import type { ConversationDTO, MessageDTO } from '@chat/shared';

export type MessageDeliveryStatus = 'pending' | 'sent' | 'delivered' | 'read' | 'failed';

export interface LocalMessage extends MessageDTO {
  pending?: boolean;
  failed?: boolean;
}

const HEX_OBJECT_ID = /^[a-fA-F0-9]{24}$/;

export function isObjectId(value: string): boolean {
  return HEX_OBJECT_ID.test(value);
}

/**
 * Compares two 24-character hex MongoDB ObjectId strings case-insensitively.
 * ObjectIds begin with a 4-byte timestamp followed by random/counter bytes,
 * so lexicographical comparison matches server ordering.
 */
export function compareObjectIds(a: string, b: string): number {
  const normA = a.toLowerCase();
  const normB = b.toLowerCase();
  if (normA < normB) return -1;
  if (normA > normB) return 1;
  return 0;
}

export function messageStatus(
  msg: LocalMessage,
  conv: ConversationDTO,
  meId: string,
): MessageDeliveryStatus {
  if (msg.failed) return 'failed';
  if (msg.pending) return 'pending';

  const others = conv.members.filter((member) => member.user.id !== meId);
  if (others.length === 0) return 'sent';

  const allRead = others.every(
    (member) =>
      member.lastReadMessageId !== null &&
      compareObjectIds(member.lastReadMessageId, msg.id) >= 0,
  );
  if (allRead) return 'read';

  const deliveredSet = new Set(msg.deliveredTo);
  const allDelivered = others.every((member) => deliveredSet.has(member.user.id));
  if (allDelivered) return 'delivered';

  return 'sent';
}
