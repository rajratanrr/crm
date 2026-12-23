import { accountSelect, agreementLinks, agreementTotals, monthlyReceipts, paymentLinks, projectTotals, receiptFields, summarizeAccounts } from '../lib/finance';
import { prisma } from "../lib/prisma";
import { Request, Response } from 'express';

import { asyncHandler } from '../utils/asyncHandler';



export const getStats = asyncHandler(async (req: Request, res: Response) => {
  const [
    totalCustomers,
    upcomingEvents,
    activeContracts,
    accounts,
    pendingDeliverables,
    weddingProjectsCount,
    fashionProjectsCount,
  ] = await Promise.all([
    prisma.customer.count(),
    prisma.event.count({ where: { status: 'UPCOMING', startDate: { gte: new Date() } } }),
    prisma.contract.count({ where: { status: { in: ['ACTIVE', 'SIGNED'] } } }),
    prisma.customer.findMany({ select: accountSelect }),
    prisma.deliverable.count({ where: { status: { in: ['PENDING', 'IN_PRODUCTION'] } } }),
    prisma.project.count({ where: { projectType: 'WEDDING' } }),
    prisma.project.count({ where: { projectType: 'FASHION' } }),
  ]);

  const { totalReceived: totalRevenue, totalPending: pendingPayments,
    weddingReceived: weddingRevenue, fashionReceived: fashionRevenue, generalReceived: generalRevenue } = summarizeAccounts(accounts);

  res.json({
    success: true,
    data: {
      totalCustomers,
      upcomingEvents,
      activeContracts,
      totalRevenue,
      pendingPayments,
      pendingDeliverables,
      weddingProjects: weddingProjectsCount,
      fashionProjects: fashionProjectsCount,
      weddingRevenue,
      fashionRevenue,
      generalRevenue,
      projectDistribution: {
        wedding: weddingProjectsCount,
        fashion: fashionProjectsCount,
        total: weddingProjectsCount + fashionProjectsCount,
      },
    },
  });
});

export const getRevenue = asyncHandler(async (req: Request, res: Response) => {
  const payments = await prisma.payment.findMany({
    select: { ...receiptFields, ...paymentLinks, paymentDate: true, domain: true },
  });
  res.json({ success: true, data: monthlyReceipts(payments) });
});

export const getRecentProjects = asyncHandler(async (req: Request, res: Response) => {
  const projects = await prisma.project.findMany({
    orderBy: { createdAt: 'desc' },
    take: 10,
    include: {
      customer: { select: { id: true, fullName: true, phone: true } },
      payments: { select: receiptFields },
      contracts: { select: { payments: { where: { projectId: null }, select: receiptFields } } },
    },
  });

  const formatted = projects.map(({ contracts, ...project }) => {
    const payments = [...project.payments, ...contracts.flatMap(c => c.payments)];
    return { ...project, payments, ...projectTotals({ ...project, payments }) };
  });

  res.json({ success: true, data: formatted });
});

export const getUpcomingEvents = asyncHandler(async (req: Request, res: Response) => {
  const events = await prisma.event.findMany({
    where: { startDate: { gte: new Date() }, status: { in: ['UPCOMING', 'IN_PROGRESS'] } },
    orderBy: { startDate: 'asc' },
    take: 10,
    include: { customer: { select: { id: true, fullName: true, phone: true } }, _count: { select: { assignments: true } } },
  });
  res.json({ success: true, data: events });
});

export const getRecentCustomers = asyncHandler(async (req: Request, res: Response) => {
  const customers = await prisma.customer.findMany({
    orderBy: { createdAt: 'desc' },
    take: 10,
    include: { _count: { select: { events: true, contracts: true, projects: true } } },
  });
  res.json({ success: true, data: customers });
});

export const getPaymentAlerts = asyncHandler(async (req: Request, res: Response) => {
  const contracts = await prisma.contract.findMany({
    where: { status: { in: ['ACTIVE', 'SIGNED'] } },
    include: {
      customer: { select: { id: true, fullName: true, phone: true } },
      event: { select: { id: true, eventName: true, startDate: true } },
      project: { select: agreementLinks },
      payments: { select: receiptFields },
    },
  });

  const alerts = contracts
    .map(c => ({ ...c, ...agreementTotals(c) }))
    .filter((c) => c.remainingAmount > 0)
    .sort((a, b) => {
      const aDate = a.event?.startDate ? new Date(a.event.startDate).getTime() : Infinity;
      const bDate = b.event?.startDate ? new Date(b.event.startDate).getTime() : Infinity;
      return aDate - bDate;
    })
    .slice(0, 10);

  res.json({ success: true, data: alerts });
});

export const getPendingTasks = asyncHandler(async (req: Request, res: Response) => {
  const tasks = await prisma.task.findMany({
    where: { status: { in: ['TODO', 'IN_PROGRESS'] } },
    orderBy: [{ priority: 'desc' }, { dueDate: 'asc' }],
    take: 10,
    include: {
      assignedEmployee: { select: { id: true, name: true } },
      event: { select: { id: true, eventName: true } },
      project: { select: { id: true, name: true, projectType: true } },
    },
  });
  res.json({ success: true, data: tasks });
});
