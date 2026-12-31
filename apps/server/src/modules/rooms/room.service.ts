import crypto from 'node:crypto';
import type {
  ConversationDTO,
  CreateRoomInput,
  JoinRoomInput,
  PublicUser,
  RoomInfoDTO,
} from '@chat/shared';
import bcrypt from 'bcryptjs';
import type { Response } from 'express';
import { HttpError } from '../../lib/errors.js';
import type { RealtimeEmitter } from '../../realtime/types.js';
import type { TokenService } from '../auth/tokens.js';
import { Conversation } from '../conversations/conversation.model.js';
import type { ConversationService } from '../conversations/conversation.service.js';
import type { MessageService } from '../messages/message.service.js';
import { User } from '../users/user.model.js';

const ROOM_CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const ROOM_BCRYPT_COST = 10;

function generateRoomCode(): string {
  const bytes = crypto.randomBytes(8);
  let raw = '';
  for (let i = 0; i < 8; i += 1) {
    raw += ROOM_CODE_ALPHABET[bytes[i]! % ROOM_CODE_ALPHABET.length]!;
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

export interface RoomServiceDeps {
  tokens: TokenService;
  conversationService: ConversationService;
  messageService: MessageService;
  emitter: RealtimeEmitter;
  webOrigin: string;
}

export interface CreateRoomResult {
  room: RoomInfoDTO;
  conversation: ConversationDTO;
  joinUrl: string;
  user?: PublicUser;
  accessToken?: string;
}

export interface JoinRoomResult {
  room: RoomInfoDTO;
  conversationId: string;
  user: PublicUser;
  accessToken: string;
}

export interface RoomService {
  createRoom(
    res: Response,
    input: CreateRoomInput,
    actorUserId?: string,
  ): Promise<CreateRoomResult>;
  getRoomInfo(code: string): Promise<RoomInfoDTO>;
  joinRoom(
    res: Response,
    code: string,
    input: JoinRoomInput,
    actorUserId?: string,
    onPasscodeFailure?: (code: string) => Promise<void>,
  ): Promise<JoinRoomResult>;
}

export function createRoomService({
  tokens,
  conversationService,
  messageService,
  emitter,
  webOrigin,
}: RoomServiceDeps): RoomService {
  const baseOrigin = webOrigin.replace(/\/$/, '');

  async function createGuestUser(name: string, roomCode: string, expiresAt: Date) {
    const id = crypto.randomBytes(6).toString('hex');
    const passwordHash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), ROOM_BCRYPT_COST);
    return User.create({
      email: `guest-${roomCode}-${id}@room.local`,
      passwordHash,
      name: name.trim().slice(0, 50) || 'Guest',
      isDemo: true,
      isBot: false,
      isGuest: true,
      demoPairId: `room:${roomCode}`,
      expiresAt,
    });
  }

  async function createRoom(
    res: Response,
    input: CreateRoomInput,
    actorUserId?: string,
  ): Promise<CreateRoomResult> {
    const roomCode = generateRoomCode();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + input.ttlHours * 60 * 60 * 1000);
    const passcodeHash = input.passcode
      ? await bcrypt.hash(input.passcode, ROOM_BCRYPT_COST)
      : undefined;

    let ownerUser = actorUserId ? await User.findById(actorUserId).exec() : null;
    if (ownerUser && ownerUser.isDemo) {
      throw new HttpError(403, 'FORBIDDEN', 'Demo or guest accounts cannot create rooms');
    }

    let mintedToken: string | undefined;
    let mintedUser: PublicUser | undefined;

    if (!ownerUser) {
      ownerUser = await createGuestUser('Host', roomCode, expiresAt);
      const ownerId = ownerUser._id.toString();
      await tokens.issueRefresh(res, ownerId);
      mintedToken = tokens.signAccess(ownerId);
      mintedUser = ownerUser.toPublic();
    }

    const conv = await Conversation.create({
      type: 'group',
      name: input.name,
      isEphemeralRoom: true,
      roomCode,
      roomPasscodeHash: passcodeHash,
      expiresAt,
      members: [{ userId: ownerUser._id, role: 'admin', joinedAt: now }],
    });

    const convId = conv._id.toString();
    await messageService.addSystemMessage(
      convId,
      `${ownerUser.name} created instant room "${input.name}" (expires in ${input.ttlHours}h)`,
    );
    const refreshed = (await Conversation.findById(conv._id).exec()) ?? conv;
    await emitter.joinConversation([ownerUser._id.toString()], convId);
    const dto = await conversationService.toDTO(refreshed, ownerUser._id.toString());
    emitter.toUser(ownerUser._id.toString(), 'conversation:new', dto);

    return {
      room: {
        code: roomCode,
        name: input.name,
        memberCount: refreshed.members.length,
        requiresPasscode: Boolean(passcodeHash),
        expiresAt: expiresAt.toISOString(),
      },
      conversation: dto,
      joinUrl: `${baseOrigin}/room/${roomCode}`,
      user: mintedUser,
      accessToken: mintedToken,
    };
  }

  async function findActiveRoom(code: string) {
    const normalized = code.trim().toLowerCase();
    const conv = await Conversation.findOne({
      isEphemeralRoom: true,
      roomCode: normalized,
    }).exec();
    if (!conv) {
      throw new HttpError(404, 'NOT_FOUND', 'Room not found');
    }
    if (conv.expiresAt && conv.expiresAt.getTime() <= Date.now()) {
      throw new HttpError(410, 'ROOM_EXPIRED', 'This allgood? Room has expired');
    }
    return conv;
  }

  async function getRoomInfo(code: string): Promise<RoomInfoDTO> {
    const conv = await findActiveRoom(code);
    return {
      code: conv.roomCode!,
      name: conv.name ?? 'allgood? Room',
      memberCount: conv.members.length,
      requiresPasscode: Boolean(conv.roomPasscodeHash),
      expiresAt: conv.expiresAt!.toISOString(),
    };
  }

  async function joinRoom(
    res: Response,
    code: string,
    input: JoinRoomInput,
    actorUserId?: string,
    onPasscodeFailure?: (roomCode: string) => Promise<void>,
  ): Promise<JoinRoomResult> {
    const conv = await findActiveRoom(code);

    if (conv.roomPasscodeHash) {
      const ok = input.passcode
        ? await bcrypt.compare(input.passcode, conv.roomPasscodeHash)
        : false;
      if (!ok) {
        if (onPasscodeFailure) await onPasscodeFailure(conv.roomCode!);
        throw new HttpError(403, 'INVALID_PASSCODE', 'Incorrect room passcode');
      }
    }

    let user = actorUserId ? await User.findById(actorUserId).exec() : null;
    if (user && user.isDemo && user.demoPairId !== `room:${conv.roomCode}`) {
      throw new HttpError(403, 'FORBIDDEN', 'Demo accounts cannot join external rooms');
    }

    const createdGuest = !user;
    if (!user) {
      const name = input.displayName?.trim();
      if (!name) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Enter a display name to join');
      }
      user = await createGuestUser(name, conv.roomCode!, conv.expiresAt!);
    }

    const userId = user._id.toString();
    const convId = conv._id.toString();

    // Atomic conditional $push avoids duplicate members under concurrent joins.
    const joinedConv = await Conversation.findOneAndUpdate(
      { _id: conv._id, 'members.userId': { $ne: user._id } },
      { $push: { members: { userId: user._id, role: 'member', joinedAt: new Date() } } },
      { new: true },
    ).exec();

    let finalConv = joinedConv ?? conv;
    if (joinedConv) {
      const sysMsg = await messageService.addSystemMessage(convId, `${user.name} joined the room`);
      await emitter.joinConversation([userId], convId);

      finalConv = (await Conversation.findById(conv._id).exec()) ?? joinedConv;
      for (const m of finalConv.members) {
        const mid = m.userId.toString();
        const dto = await conversationService.toDTO(finalConv, mid);
        emitter.toUser(mid, mid === userId ? 'conversation:new' : 'conversation:updated', dto);
      }
      emitter.toConversation(convId, 'message:new', sysMsg);
    }

    if (input.setCookie !== false && createdGuest) {
      await tokens.issueRefresh(res, userId);
    }
    const accessToken = tokens.signAccess(userId);

    return {
      room: {
        code: finalConv.roomCode!,
        name: finalConv.name ?? 'allgood? Room',
        memberCount: finalConv.members.length,
        requiresPasscode: Boolean(finalConv.roomPasscodeHash),
        expiresAt: finalConv.expiresAt!.toISOString(),
      },
      conversationId: convId,
      user: user.toPublic(),
      accessToken,
    };
  }

  return {
    createRoom,
    getRoomInfo,
    joinRoom,
  };
}
