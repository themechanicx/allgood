import mongoose from 'mongoose';
import { User } from '../users/user.model.js';

export async function areUsersBlocked(userA: string, userB: string): Promise<boolean> {
  if (!mongoose.isValidObjectId(userA) || !mongoose.isValidObjectId(userB)) {
    return false;
  }
  const hit = await User.exists({
    $or: [
      { _id: userA, blockedUserIds: userB },
      { _id: userB, blockedUserIds: userA },
    ],
  });
  return Boolean(hit);
}
