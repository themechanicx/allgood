import crypto from 'node:crypto';
import type { MessageDTO, MessageType } from '@chat/shared';
import mongoose, { type Types } from 'mongoose';
import { HttpError } from '../../lib/errors.js';
import { Conversation } from '../conversations/conversation.model.js';
import { Message } from './message.model.js';

const HEX_OBJECT_ID = /^[a-fA-F0-9]{24}$/;
const BEFORE_PAGE_SIZE = 30;
const AFTER_PAGE_CAP = 100;

export function parseObjectId(id: string, label = 'ID'): Types.ObjectId {
  if (!HEX_OBJECT_ID.test(id) || !mongoose.isValidObjectId(id)) {
    throw new HttpError(400, 'INVALID_ID', `Invalid ${label}`);
  }
  return new mongoose.Types.ObjectId(id);
}

export function isDuplicateKeyError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 11000;
}

export interface CreateMessageInput {
  conversationId: string;
  senderId: string | null;
  clientId: string;
  text: string;
  type: MessageType;
}

export interface CreateMessageResult {
  message: MessageDTO;
  created: boolean;
}

export interface ListMessagesOptions {
  before?: string;
  after?: string;
}

export interface ListMessagesResult {
  messages: MessageDTO[];
  hasMore: boolean;
}

export interface MessageService {
  create(input: CreateMessageInput): Promise<CreateMessageResult>;
  addSystemMessage(conversationId: string, text: string): Promise<MessageDTO>;
  listMessages(conversationId: string, options?: ListMessagesOptions): Promise<ListMessagesResult>;
}

export function createMessageService(): MessageService {
  async function create(input: CreateMessageInput): Promise<CreateMessageResult> {
    const convOid = parseObjectId(input.conversationId, 'conversation ID');
    const senderOid = input.senderId === null ? null : parseObjectId(input.senderId, 'sender ID');

    let message;
    try {
      message = await Message.create({
        conversationId: convOid,
        senderId: senderOid,
        type: input.type,
        text: input.text,
        clientId: input.clientId,
        deliveredTo: [],
      });
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        const existing = await Message.findOne({
          senderId: senderOid,
          clientId: input.clientId,
        });
        if (!existing) {
          throw err;
        }
        if (existing.conversationId.toString() !== convOid.toString()) {
          throw new HttpError(409, 'CONFLICT', 'clientId already used in another conversation');
        }
        return { message: existing.toDTO(), created: false };
      }
      throw err;
    }

    await Conversation.updateOne(
      {
        _id: convOid,
        $or: [
          { lastMessage: null },
          { lastMessage: { $exists: false } },
          { 'lastMessage.id': { $lte: message._id } },
        ],
      },
      {
        $set: {
          lastMessage: {
            id: message._id,
            senderId: message.senderId,
            type: message.type,
            text: message.text,
            clientId: message.clientId,
            createdAt: message.createdAt,
            deliveredTo: message.deliveredTo,
          },
          updatedAt: message.createdAt,
        },
      },
      { timestamps: false },
    );

    return { message: message.toDTO(), created: true };
  }

  async function addSystemMessage(conversationId: string, text: string): Promise<MessageDTO> {
    const result = await create({
      conversationId,
      senderId: null,
      clientId: crypto.randomUUID(),
      text,
      type: 'system',
    });
    return result.message;
  }

  async function listMessages(
    conversationId: string,
    options: ListMessagesOptions = {},
  ): Promise<ListMessagesResult> {
    const convOid = parseObjectId(conversationId, 'conversation ID');

    if (options.before !== undefined && options.after !== undefined) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'Cannot specify both before and after');
    }

    if (options.after !== undefined) {
      const afterOid = parseObjectId(options.after, 'after cursor');
      const docs = await Message.find({ conversationId: convOid, _id: { $gt: afterOid } })
        .sort({ _id: 1 })
        .limit(AFTER_PAGE_CAP + 1)
        .exec();

      const hasMore = docs.length > AFTER_PAGE_CAP;
      const page = hasMore ? docs.slice(0, AFTER_PAGE_CAP) : docs;
      return {
        messages: page.map((doc) => doc.toDTO()),
        hasMore,
      };
    }

    const filter =
      options.before !== undefined
        ? { conversationId: convOid, _id: { $lt: parseObjectId(options.before, 'before cursor') } }
        : { conversationId: convOid };

    const docs = await Message.find(filter)
      .sort({ _id: -1 })
      .limit(BEFORE_PAGE_SIZE + 1)
      .exec();

    const hasMore = docs.length > BEFORE_PAGE_SIZE;
    const page = (hasMore ? docs.slice(0, BEFORE_PAGE_SIZE) : docs).reverse();
    return {
      messages: page.map((doc) => doc.toDTO()),
      hasMore,
    };
  }

  return {
    create,
    addSystemMessage,
    listMessages,
  };
}
