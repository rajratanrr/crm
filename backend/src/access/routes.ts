import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asyncHandler } from '../utils/asyncHandler';
import { ApiError } from '../utils/ApiError';
import { authorize } from '../middleware/auth';
import { loginLimiter } from '../middleware/rateLimiter';
import { atomic, log, checkStaffPassword, revokePhones, DB } from './security';
import {
  access,
  enabled,
  requireAccess,
  Section,
  domain,
  sections,
  preset,
  requiredForAdd,
  rules,
  check,
  parse,
  denied,
  empty,
  linkable,
  Policy,
  keys,
  eventDomain,
  assignedProjects,
} from './policy';
import { records, currentRequest, cutoff } from './records';
import { fieldsFor, modify, link } from './actions';

const router = Router();
const section = z
  .string()
  .refine((k) => keys.includes(k as Section))
  .transform((k) => k as Section);
const info = z.object({ domain, section });
const draft = z.object({ employeeId: z.string().min(1).nullable(), rules });
const id = z.string().min(1).max(128);
const profileSelect = { employeeId: true, revision: true, rules: true } as const;
const success = (res: any, data: any = true) => res.json({ success: true, data });

router.get(
  '/me',
  asyncHandler(async (req, res) => {
    const { who, state } = await access(prisma, req.user);
    success(res, { rules: who?.rules || empty(), sections, active: !!who, state });
  })
);
router.get(
  '/records',
  asyncHandler(async (req, res) => {
    const { domain: d, section: k } = parse(info, req.query);
    const exporting = req.query.export === '1';
    const rows = await atomic(async (tx) => {
      const who = await requireAccess(tx, req.user);
      const data = await records(tx, who, d, k, exporting);
      if (exporting) await log(tx, req.user, k, 'Exported', { domain: d, rows: data.length });
      return data;
    });
    success(res, rows);
  })
);
router.get(
  '/fields',
  asyncHandler(async (req, res) => {
    const {
      domain: d,
      section: k,
      action,
    } = parse(info.extend({ action: z.enum(['s', 'e', 'a']) }), req.query);
    success(res, await atomic(async (tx) => fieldsFor(tx, await requireAccess(tx, req.user), d, k, action)));
  })
);
router.post(
  '/records',
  asyncHandler(async (req, res) => {
    const input = parse(
      info
        .extend({ action: z.enum(['s', 'e', 'a']), id: id.optional(), values: z.record(z.unknown()) })
        .strict(),
      req.body
    );
    await atomic(async (tx) =>
      modify(
        tx,
        await requireAccess(tx, req.user),
        req.user,
        input.domain,
        input.section,
        input.action,
        input.id,
        input.values
      )
    );
    success(res);
  })
);

router.post(
  '/requests',
  asyncHandler(async (req, res) => {
    const {
      domain: d,
      eventId,
      reason,
    } = parse(
      z.object({ domain, eventId: id, reason: z.string().trim().min(3).max(250) }).strict(),
      req.body
    );
    await atomic(async (tx) => {
      const who = await requireAccess(tx, req.user);
      check(who, d, 'events', 'v');
      const item = await tx.eventAssignment.findFirst({
        where: {
          eventId,
          employeeId: who.employeeId,
          status: { in: ['ASSIGNED', 'CONFIRMED'] },
          event: { ...eventDomain(d), status: { in: ['UPCOMING', 'IN_PROGRESS'] } },
        },
        include: { event: true },
      });
      if (!item || cutoff(item.event.startDate) <= new Date()) throw denied();
      const { customerId, startDate: shootDate } = item.event;
      const target = { userId: who.userId, assignmentId: item.id, customerId, domain: d, shootDate };
      if (await tx.phoneRequest.findFirst({ where: { ...target, status: { in: ['PENDING', 'APPROVED'] } } }))
        throw ApiError.conflict('There is already a request for this shoot.');
      const request = await tx.phoneRequest.create({
        data: { ...target, expiresAt: cutoff(shootDate), reason },
      });
      await log(tx, req.user, item.event.eventName, 'Requested phone access', {
        requestId: request.id,
        eventId,
      });
    });
    success(res);
  })
);

// Everything below is exclusive to the owner, including preview and audit data.
router.use(authorize('OWNER'));
router.get(
  '/admin',
  asyncHandler(async (req, res) => {
    const [users, employees, active, requests, activity] = await Promise.all([
      prisma.user.findMany({
        where: { role: { not: 'OWNER' } },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          isActive: true,
          accessProfile: { select: profileSelect },
        },
        orderBy: { name: 'asc' },
      }),
      prisma.employee.findMany({
        where: { isActive: true },
        select: { id: true, name: true, role: true, domain: true, email: true },
        orderBy: { name: 'asc' },
      }),
      enabled(prisma),
      prisma.phoneRequest.findMany({
        where: { status: { in: ['PENDING', 'APPROVED'] }, expiresAt: { gt: new Date() } },
        include: {
          user: { select: { name: true } },
          assignment: {
            select: { event: { select: { eventName: true, customer: { select: { fullName: true } } } } },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.accessLog.findMany({ orderBy: { createdAt: 'desc' }, take: 150 }),
    ]);
    success(res, {
      users,
      employees,
      active,
      requests,
      activity,
      sections,
      preset,
      requiredForAdd,
      linkable,
      locked: process.env.ACCESS_LOCKDOWN === '1',
    });
  })
);
router.put(
  '/password/:userId',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const input = parse(
      z.object({
        newPassword: z
          .string()
          .min(14)
          .refine((s) => Buffer.byteLength(s) <= 72, 'Choose a password of up to 72 bytes.'),
      }),
      req.body
    );
    await checkStaffPassword(req.user, input.newPassword);
    const passwordHash = await bcrypt.hash(input.newPassword, 12);
    await atomic(async (tx) => {
      const userId = req.params.userId;
      const user = await tx.user.findUnique({ where: { id: userId }, select: { role: true, name: true } });
      if (!user || user.role === 'OWNER') throw denied();
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash, sessionVersion: { increment: 1 } },
      });
      await revokePhones(tx, userId);
      await log(tx, req.user, user.name, 'Reset staff password', { userId });
    });
    success(res);
  })
);
router.post(
  '/switch',
  asyncHandler(async (req, res) => {
    const next = parse(z.boolean(), req.body.enabled);
    await atomic(async (tx) => {
      if (next && process.env.ACCESS_LOCKDOWN === '1')
        throw ApiError.forbidden('Staff access is locked on the server.');
      await tx.accessSwitch.upsert({
        where: { id: 1 },
        create: { id: 1, enabled: next },
        update: { enabled: next },
      });
      if (!next) {
        await revokePhones(tx);
        await tx.user.updateMany({
          where: { role: { not: 'OWNER' } },
          data: { sessionVersion: { increment: 1 } },
        });
      }
      await log(
        tx,
        req.user,
        'All employees',
        next ? 'Activated reviewed permissions' : 'Suspended all staff access'
      );
    });
    success(res);
  })
);

router.post(
  '/preview',
  asyncHandler(async (req, res) => {
    const input = parse(draft.extend({ userId: id, domain, section }).strict(), req.body);
    const user = await prisma.user.findUnique({
      where: { id: input.userId },
      select: { role: true, isActive: true },
    });
    if (!user?.isActive || user.role === 'OWNER' || !input.employeeId) throw denied();
    await verifyEmployee(prisma, input.employeeId, input.userId);
    success(
      res,
      await records(
        prisma,
        { userId: input.userId, employeeId: input.employeeId, rules: input.rules as Policy },
        input.domain,
        input.section
      )
    );
  })
);
async function verifyEmployee(tx: DB, employeeId: string, userId: string) {
  const employee = await tx.employee.findFirst({
    where: { id: employeeId, isActive: true },
    include: { accessProfile: { select: { userId: true } } },
  });
  if (!employee || (employee.accessProfile && employee.accessProfile.userId !== userId))
    throw ApiError.conflict('Choose an active crew profile that is not linked to another login.');
}
router.put(
  '/profile/:userId',
  asyncHandler(async (req, res) => {
    const data = parse(
      draft
        .extend({
          revision: z.number().int().nonnegative(),
          reason: z.string().max(250).default(''),
        })
        .strip(),
      req.body
    );
    const userId = req.params.userId;
    const result = await atomic(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { role: true, name: true, accessProfile: { select: profileSelect } },
      });
      if (!user || user.role === 'OWNER') throw denied();
      if (data.employeeId) await verifyEmployee(tx, data.employeeId, userId);
      else if (Object.values(data.rules).some((r) => Object.keys(r).length))
        throw ApiError.badRequest('Link a crew profile before granting access.');
      const before = user.accessProfile || { employeeId: null, rules: empty(), revision: 0 };
      if (data.revision !== before.revision)
        throw ApiError.conflict('Someone changed these permissions. Reload before saving.');
      const patch = { employeeId: data.employeeId, rules: data.rules };
      const after = await tx.accessProfile.upsert({
        where: { userId },
        create: { userId, ...patch },
        update: { ...patch, revision: { increment: 1 } },
        select: profileSelect,
      });
      if (data.employeeId !== before.employeeId) {
        await revokePhones(tx, userId);
        await tx.user.update({ where: { id: userId }, data: { sessionVersion: { increment: 1 } } });
      } else {
        for (const d of ['WEDDING', 'FASHION'] as const)
          if (!data.rules[d].events) {
            await tx.phoneRequest.updateMany({
              where: { domain: d, userId, status: { in: ['PENDING', 'APPROVED'] } },
              data: { status: 'REVOKED' },
            });
          }
      }
      await log(tx, req.user, user.name, 'Updated permissions', {
        userId,
        before,
        after,
        reason: data.reason,
      });
      return after;
    });
    success(res, result);
  })
);

router.patch(
  '/requests/:id',
  asyncHandler(async (req, res) => {
    const status = parse(z.enum(['APPROVED', 'DECLINED', 'REVOKED']), req.body.status);
    await atomic(async (tx) => {
      const row = await tx.phoneRequest.findUnique({
        where: { id: req.params.id },
        include: { assignment: { include: { event: true } }, user: true },
      });
      if (!row || row.status !== (status === 'REVOKED' ? 'APPROVED' : 'PENDING'))
        throw ApiError.conflict('Request no longer available.');
      if (status === 'APPROVED') {
        const who = await requireAccess(tx, row.user);
        check(who, row.domain, 'events', 'v');
        const event = await tx.event.findFirst({
          where: { id: row.assignment.eventId, ...eventDomain(row.domain) },
        });
        if (
          !event ||
          row.assignment.employeeId !== who.employeeId ||
          !['ASSIGNED', 'CONFIRMED'].includes(row.assignment.status) ||
          !currentRequest(row, event, row.domain)
        )
          throw denied();
      }
      await tx.phoneRequest.update({ where: { id: row.id }, data: { status } });
      await log(tx, req.user, row.user.name, 'Phone access ' + status.toLowerCase(), {
        eventId: row.assignment.eventId,
        requestId: row.id,
        expiresAt: row.expiresAt.toISOString(),
      });
    });
    success(res);
  })
);

// Existing assignments continue to use employee IDs. Explicit links cover
// deliverables formerly tagged only by name and records with no assignee field.
const linkInput = info.extend({ employeeId: id });
async function linkOptions(tx: DB, employeeId: string, d: 'WEDDING' | 'FASHION', k: Section) {
  if (!linkable.includes(k) || !(await tx.employee.findFirst({ where: { id: employeeId, isActive: true } })))
    throw denied();
  const who = { employeeId, userId: '', rules: empty() };
  who.rules[d][k] = 'v*';
  const assigned = await tx.workLink.findMany({ where: { employeeId, domain: d, section: k } });
  const marked = new Set(assigned.map((r) => r.recordId));
  if (k === 'project') {
    // Direct links and assignments through work are independent. Removing a
    // direct link must not promise revocation if the employee is still booked.
    const throughWork = await tx.project.findMany({
      where: await assignedProjects(tx, who, d, false),
      select: { id: true },
    });
    const indirect = new Set(throughWork.map((r) => r.id));
    const projects = await tx.project.findMany({
      where: { projectType: d },
      select: { id: true, name: true, projectNumber: true, status: true },
      orderBy: [{ name: 'asc' }, { projectNumber: 'asc' }],
    });
    return projects.map((p) => ({
      id: p.id,
      label: p.name + ' · ' + p.projectNumber,
      assigned: marked.has(p.id),
      viaWork: indirect.has(p.id),
      cancelled: p.status === 'CANCELLED',
    }));
  }
  const rows = await records(tx, who, d, k);
  return rows.map((r: any) => ({
    id: r.id,
    label: [
      r.project,
      r.name || r.fullName || r.client || r.type || r.category,
      r.invoiceNumber,
      r.dueDate?.toISOString().slice(0, 10),
      r.amount,
      r.id.slice(-6),
    ]
      .filter(Boolean)
      .join(' · '),
    assigned: marked.has(r.id),
  }));
}
router.get(
  '/links',
  asyncHandler(async (req, res) => {
    const { employeeId, domain: d, section: k } = parse(linkInput, req.query);
    success(res, await linkOptions(prisma, employeeId, d, k));
  })
);
router.put(
  '/links',
  asyncHandler(async (req, res) => {
    const input = parse(linkInput.extend({ recordId: id, remove: z.boolean() }).strict(), req.body);
    const { employeeId, domain: d, section: k, recordId, remove } = input;
    await atomic(async (tx) => {
      const target = (await linkOptions(tx, employeeId, d, k)).find((r) => r.id === recordId);
      if (!target || (!remove && 'cancelled' in target && target.cancelled)) throw denied();
      await link(tx, d, k, recordId, employeeId, remove);
      await log(tx, req.user, k, remove ? 'Removed work link' : 'Linked work', input);
    });
    success(res);
  })
);
export default router;
