import { atomic, log, toggleAccount, verifyFactor } from '../access/security';
import { prisma } from '../lib/prisma';
import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { UserRole } from '@prisma/client';

import { config } from '../config';
import { asyncHandler } from '../utils/asyncHandler';
import { ApiError } from '../utils/ApiError';
import { AuthRequest } from '../middleware/auth';

export const signToken = (userId: string, role: string, version: number): string => {
  return jwt.sign({ userId, role, version }, config.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: '7d' as any,
  });
};

export const login = asyncHandler(async (req: Request, res: Response) => {
  const { email, password } = req.body;
  if (!email || !password) throw ApiError.badRequest('Email and password are required');

  const normalizedEmail = String(email).toLowerCase().trim();
  const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (!user) throw ApiError.unauthorized('Invalid email or password');

  const isMatch = await bcrypt.compare(password, user.passwordHash);
  if (!isMatch) throw ApiError.unauthorized('Invalid email or password');

  if (!user.isActive)
    throw ApiError.forbidden('Account has been deactivated. Please contact an administrator.');

  const version = user.role === 'OWNER' ? await verifyFactor(user, req.body.code) : user.sessionVersion;
  const token = signToken(user.id, user.role, version);

  res.json({
    success: true,
    data: {
      token,
      user: { id: user.id, name: user.name, email: user.email, role: user.role, phone: user.phone },
    },
  });
});

export const register = asyncHandler(async (req: AuthRequest, res: Response) => {
  const { name, email, password, role = UserRole.SALES, phone } = req.body;
  if (!name || !email || !password) throw ApiError.badRequest('Name, email, and password are required');

  if (req.user?.role !== 'OWNER' || role === 'OWNER')
    throw ApiError.forbidden('Only owners can register staff logins.');
  const assignedRole = role as UserRole;
  const normalizedEmail = String(email).toLowerCase().trim();
  const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existing) throw ApiError.conflict('Email already registered');

  // Enforce strong password: minimum 8 characters
  if (String(password).length < 8) {
    throw ApiError.badRequest('Password must be at least 8 characters long');
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const user = await atomic(async (tx) => {
    const created = await tx.user.create({
      data: {
        name: String(name).trim(),
        email: normalizedEmail,
        passwordHash,
        role: assignedRole,
        phone: phone ? String(phone).trim() : null,
      },
      select: { id: true, name: true, email: true, role: true, phone: true, isActive: true, createdAt: true },
    });

    await log(tx, req.user!, created.name, 'Created login', { userId: created.id });
    return created;
  });
  res.status(201).json({ success: true, data: { user } });
});

export const getMe = asyncHandler(async (req: AuthRequest, res: Response) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.id },
    select: { id: true, name: true, email: true, role: true, phone: true, isActive: true, createdAt: true },
  });
  if (!user || !user.isActive) throw ApiError.unauthorized('User not found or deactivated');
  res.json({ success: true, data: user });
});

export const getUsers = asyncHandler(async (_req: Request, res: Response) => {
  const users = await prisma.user.findMany({
    select: { id: true, name: true, email: true, role: true, phone: true, isActive: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ success: true, data: users });
});

export const toggleUserStatus = asyncHandler(async (req: AuthRequest, res: Response) => {
  const user = await toggleAccount(req.user!, req.params.id as string);
  res.json({ success: true, data: user });
});

export const deleteUser = asyncHandler(async (req: AuthRequest, res: Response) => {
  const id = req.params.id as string;
  await atomic(async (tx) => {
    const user = await tx.user.findUnique({ where: { id } });
    if (!user) throw ApiError.notFound('User not found');
    if (user.role === 'OWNER') throw ApiError.forbidden('Owner accounts cannot be deleted here.');
    await tx.user.delete({ where: { id } });
    await log(tx, req.user!, user.name, 'Removed login', { userId: id });
  });
  res.json({ success: true, message: 'User deleted successfully' });
});

export const logout = asyncHandler(async (req: AuthRequest, res: Response) => {
  await prisma.user.updateMany({
    where: { id: req.user!.id, sessionVersion: req.user!.sessionVersion },
    data: { sessionVersion: { increment: 1 } },
  });
  res.json({ success: true, message: 'Signed out on all devices' });
});
