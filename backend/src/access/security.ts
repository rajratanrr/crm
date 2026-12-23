import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { TOTP, Secret } from 'otpauth';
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

function factorKey() {
  const key = process.env.ACCESS_MFA_KEY;
  if (!key || key.length < 32 || key === process.env.JWT_SECRET)
    throw ApiError.badRequest('Set a separate, random ACCESS_MFA_KEY on the server before enrolling.');
  return createHash('sha256').update(key).digest();
}

function seal(id: string, secret: string) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', factorKey(), nonce);
  cipher.setAAD(Buffer.from(id));
  const data = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), data]).toString('base64');
}
function open(id: string, value: string) {
  const bytes = Buffer.from(value, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', factorKey(), bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(id));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
}
const failed = () => ApiError.unauthorized('Enter a fresh authenticator code or your recovery code.');
function step(secret: string, token: string) {
  const now = Date.now();
  const offset = new TOTP({ secret }).validate({ token, timestamp: now, window: 1 });
  if (offset === null) throw failed();
  return Math.floor(now / 30000) + offset;
}
export async function confirmPassword(actor: Identity, password: unknown) {
  const user = await prisma.user.findUnique({ where: { id: actor.id } });
  if (
    !user?.isActive ||
    user.role !== 'OWNER' ||
    typeof password !== 'string' ||
    !(await bcrypt.compare(password, user.passwordHash))
  )
    throw ApiError.forbidden('Confirm your current owner password.');
}
export function beginEnrollment() {
  factorKey();
  return new Secret({ size: 20 }).base32;
}
export async function enroll(actor: Identity, secret: string, code: string, newPassword: string) {
  let lastStep: number;
  try {
    lastStep = step(secret, code);
  } catch {
    throw ApiError.badRequest('Enter the current six-digit code from your authenticator.');
  }
  const passwordHash = await bcrypt.hash(newPassword, 12);
  const recovery = randomBytes(16).toString('hex');
  const recoveryHash = await bcrypt.hash(recovery, 12);
  const user = await atomic(async (tx) => {
    await tx.ownerFactor.create({
      data: { userId: actor.id, secret: seal(actor.id, secret), lastStep, recoveryHash },
    });
    await log(tx, actor, actor.name, 'Enabled two-step sign-in');
    return tx.user.update({
      where: { id: actor.id },
      data: { passwordHash, sessionVersion: { increment: 1 } },
    });
  });
  return { recovery, user };
}

export async function verifyFactor(
  user: { id: string; role: string; name: string; email: string; sessionVersion: number },
  token?: string
) {
  const factor = await prisma.ownerFactor.findUnique({ where: { userId: user.id } });
  if (!factor) return user.sessionVersion;
  if (!token) throw failed();
  if (token.length === 32 && (await bcrypt.compare(token, factor.recoveryHash))) {
    return atomic(async (tx) => {
      const removed = await tx.ownerFactor.deleteMany({
        where: { userId: user.id, recoveryHash: factor.recoveryHash },
      });
      if (!removed.count) throw failed();
      await tx.accessSwitch.updateMany({ data: { enabled: false } });
      await revokePhones(tx);
      await tx.user.updateMany({
        where: { role: { not: 'OWNER' } },
        data: { sessionVersion: { increment: 1 } },
      });
      await log(tx, user, user.name, 'Recovered owner login and suspended employee access');
      const u = await tx.user.update({ where: { id: user.id }, data: { sessionVersion: { increment: 1 } } });
      return u.sessionVersion;
    });
  }
  const lastStep = step(open(user.id, factor.secret), token);
  const updated = await prisma.ownerFactor.updateMany({
    where: { userId: user.id, lastStep: { lt: lastStep }, secret: factor.secret },
    data: { lastStep },
  });
  if (!updated.count) throw failed();
  return user.sessionVersion;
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
