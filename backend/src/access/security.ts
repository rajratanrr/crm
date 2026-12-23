import bcrypt from 'bcryptjs';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { ApiError } from '../utils/ApiError';
import { AuthRequest } from '../middleware/auth';

export type DB = Prisma.TransactionClient;
export type Identity = NonNullable<AuthRequest['user']>;
export function log(tx: DB, actor: Identity, subject: string, action: string, details: any = {}) {
  return tx.accessLog.create({ data: { actorId: actor.id, actor: actor.name, subject, action, details } });
}
export const atomic = <T>(work: (tx: DB) => Promise<T>) =>
  prisma.$transaction(work, { isolationLevel: 'Serializable', timeout: 15000 });

// Employee passwords are set by an owner. Never let a staff login reuse that owner's password.
export async function checkStaffPassword(actor: Identity, password: string) {
  const owner = await prisma.user.findUnique({
    where: { id: actor.id },
    select: { role: true, isActive: true, sessionVersion: true, passwordHash: true },
  });
  if (!owner?.isActive || owner.role !== 'OWNER' || owner.sessionVersion !== actor.sessionVersion)
    throw ApiError.forbidden('Only owners can set employee passwords.');
  if (await bcrypt.compare(password, owner.passwordHash))
    throw ApiError.badRequest('Choose a separate employee password.');
}

export async function revokePhones(tx: DB, userId?: string) {
  await tx.phoneRequest.updateMany({
    where: { userId, status: { in: ['PENDING', 'APPROVED'] } },
    data: { status: 'REVOKED' },
  });
}
export async function toggleAccount(actor: Identity, id: string) {
  return atomic(async (tx) => {
    const user = await tx.user.findUnique({ where: { id } });
    if (!user) throw ApiError.notFound('Account not found');
    if (user.role === 'OWNER' || actor.id === user.id)
      throw ApiError.forbidden('Owner accounts cannot be paused here.');
    const updated = await tx.user.update({
      where: { id },
      data: { isActive: !user.isActive, sessionVersion: { increment: 1 } },
      select: { id: true, name: true, email: true, role: true, isActive: true },
    });
    await revokePhones(tx, id);
    await log(tx, actor, user.name, user.isActive ? 'Paused login' : 'Resumed login', { userId: id });
    return updated;
  });
}
