import { prisma } from "../lib/prisma";
import { Request, Response } from 'express';
import { BusinessDomain, PaymentMethod, PaymentStatus, PaymentType, Prisma } from '@prisma/client';
import { asyncHandler } from '../utils/asyncHandler';
import { ApiError } from '../utils/ApiError';
import { accountBalance, accountFields, accountSelect, businessDate, money, paymentDomain, paymentLinks, paise, projectPrice, receiptPaise,
  receivedPaise, rupees, summarizeAccounts, validDomain } from '../lib/finance';

export const getPayments = asyncHandler(async (req: Request, res: Response) => {
  const { domain, projectId, contractId, customerId, search, page = '1', limit = '50' } = req.query as Record<string, string>;
  const skip = (parseInt(page) - 1) * parseInt(limit);
  const where: any = {};

  if (domain && (domain === 'WEDDING' || domain === 'FASHION' || domain === 'GENERAL')) {
    where.AND = [{ OR: [
      ...(domain === 'GENERAL' ? [] : [
        { project: { projectType: domain } },
        { projectId: null, contract: { project: { projectType: domain } } },
      ]),
      { projectId: null, contract: { projectId: null, customer: { clientType: domain } } },
      { projectId: null, contractId: null, domain },
    ] }];
  }
  if (projectId) where.AND = [...(where.AND || []), { OR: [
    { projectId }, { projectId: null, contract: { projectId } },
  ] }];
  if (contractId) where.contractId = contractId;
  if (customerId) where.customerId = customerId;

  if (search) {
    where.OR = [
      { customer: { fullName: { contains: search, mode: 'insensitive' } } },
      { project: { name: { contains: search, mode: 'insensitive' } } },
      { contract: { contractNumber: { contains: search, mode: 'insensitive' } } },
      { transactionId: { contains: search, mode: 'insensitive' } },
      { reference: { contains: search, mode: 'insensitive' } },
    ];
  }

  const [payments, total] = await Promise.all([
    prisma.payment.findMany({
      where,
      skip,
      take: parseInt(limit),
      orderBy: [{ paymentDate: 'desc' }, { id: 'desc' }],
      include: {
        customer: { select: { id: true, fullName: true, phone: true } },
        project: { select: { id: true, name: true, projectNumber: true, projectType: true, budget: true } },
        contract: { select: { ...paymentLinks.contract.select, id: true, contractNumber: true, finalAmount: true } },
      },
    }),
    prisma.payment.count({ where }),
  ]);

  res.json({
    success: true,
    data: payments.map(p => ({ ...p, domain: paymentDomain(p) })),
    pagination: {
      total,
      page: parseInt(page),
      limit: parseInt(limit),
      pages: Math.ceil(total / parseInt(limit)),
    },
  });
});
export const getPaymentsByClient = asyncHandler(async (req: Request, res: Response) => {
  const domain = validDomain(req.query.domain as string);
  const search = String(req.query.search || '').trim().toLowerCase();
  const clients = await prisma.customer.findMany({
    select: {
      ...accountSelect,
      payments: {
        orderBy: [{ paymentDate: 'desc' }, { id: 'desc' }],
        include: {
          project: { select: { id: true, name: true, projectNumber: true, projectType: true, budget: true } },
          contract: { select: { id: true, contractNumber: true, finalAmount: true } },
        },
      },
    },
  });
  const rows = clients.flatMap(client => {
    const { projects: _, contracts: __, payments: allPayments, ...customer } = client;
    const { totalContractValue, totalPaid, remainingAmount, byDomain } = accountBalance(client, domain);
    const projects = byDomain.flatMap(g => g.projects);
    const paymentDomains = new Map(byDomain.flatMap(g => g.payments.map(p => [p.id, g.domain] as const)));
    const payments = allPayments.filter(p => paymentDomains.has(p.id)).map(p => ({
      ...p, domain: paymentDomains.get(p.id),
    }));
    if (!projects.length && !payments.length && !byDomain.some(g => g.standaloneCount)) return [];
    if (search && ![customer.fullName, customer.phone, ...projects.map(p => p.name)]
      .some(s => s?.toLowerCase().includes(search))) return [];
    return [{
      customerId: customer.id, customer, projects, payments, paymentsCount: payments.length,
      totalAmount: totalContractValue, totalPaid, pendingAmount: remainingAmount,
      status: remainingAmount === 0 ? 'CLEARED' : totalPaid > 0 ? 'PARTIAL' : 'PENDING',
      balances: Object.fromEntries(byDomain.map(g => [g.domain, {
        totalAmount: rupees(g.billed), pendingAmount: rupees(g.due), directPaid: rupees(g.direct),
      }])),
    }];
  });
  res.json({ success: true, data: rows, summary: summarizeAccounts(clients, domain) });
});

export const getFinanceSummary = asyncHandler(async (req: Request, res: Response) => {
  const clients = await prisma.customer.findMany({ select: accountSelect });
  res.json({ success: true, data: summarizeAccounts(clients, validDomain(req.query.domain as string)) });
});

export const getPaymentStats = asyncHandler(async (_req: Request, res: Response) => {
  const clients = await prisma.customer.findMany({ select: accountSelect });
  const totals = summarizeAccounts(clients);
  const today = businessDate();
  const payments = clients.flatMap(c => c.payments);
  const collected = (prefix: string) => rupees(receivedPaise(payments.filter(p => p.paymentDate.toISOString().startsWith(prefix))));
  res.json({ success: true, data: {
    todayCollection: collected(today), monthCollection: collected(today.slice(0, 7)),
    totalRevenue: totals.totalReceived, pendingPayments: totals.totalPending,
  } });
});

export const getPayment = asyncHandler(async (req: Request, res: Response) => {
  const payment = await prisma.payment.findUnique({
    where: { id: req.params.id },
    include: { customer: true, contract: true, project: true },
  });
  if (!payment) throw ApiError.notFound('Payment not found');
  res.json({ success: true, data: payment });
});

const paymentInclude = {
  customer: { select: { id: true, fullName: true } },
  project: { select: { id: true, name: true, projectType: true } },
  contract: { select: { id: true, contractNumber: true } },
} as const;

// Recheck the balance inside the write transaction, including status-only edits.
// A competing payment can invalidate the check. Retry with a fresh snapshot.
async function writePayment(body: Record<string, any>, id?: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(async tx => {
        const current = id ? await tx.payment.findUnique({ where: { id } }) : null;
        if (id && !current) throw ApiError.notFound('Payment not found');
        const customerId = body.customerId ?? current?.customerId;
        if (!customerId || (current && current.customerId !== customerId)) {
          throw ApiError.badRequest('Select the original client for this payment');
        }
        const client = await tx.customer.findUnique({
          where: { id: customerId },
          select: { ...accountSelect, payments: { ...accountFields.payments, where: id ? { id: { not: id } } : {} } },
        });
        if (!client) throw ApiError.badRequest('Customer not found');

        let projectId = body.projectId !== undefined ? body.projectId || null : current?.projectId || null;
        const projectChanged = current && projectId !== current.projectId;
        let contractId = body.contractId !== undefined ? body.contractId || null : projectChanged ? null : current?.contractId || null;
        const contract = client.contracts.find(c => c.id === contractId);
        if (contractId && (!contract || (projectId && projectId !== contract.projectId))) {
          throw ApiError.badRequest('The contract does not belong to the selected client and project');
        }
        projectId = projectId || contract?.projectId || null;
        const project = client.projects.find(p => p.id === projectId);
        if (projectId && !project) throw ApiError.badRequest('The project does not belong to this client');
        if (project && !contractId) {
          const linked = client.contracts.filter(c => c.projectId === projectId && c.status !== 'CANCELLED');
          if (linked.length === 1) contractId = linked[0].id;
        }
        const domain: BusinessDomain = project?.projectType || (contract ? client.clientType : body.domain ?? current?.domain ?? client.clientType);
        if (!validDomain(domain)) throw ApiError.badRequest('Invalid payment domain');

        const amount = money(body.amount === undefined ? current?.amount.toString() : body.amount, 'Payment amount', true);
        const paymentMethod: PaymentMethod = body.paymentMethod ?? current?.paymentMethod ?? 'UPI';
        const paymentType: PaymentType = body.paymentType ?? current?.paymentType ?? (body.paymentStatus === 'DONE' ? 'INSTALLMENT' : 'ADVANCE');
        const paymentStatus: PaymentStatus = body.paymentStatus === undefined
          ? (current ? current.paymentStatus : paymentType === 'ADVANCE' ? 'ADVANCE' : 'DONE') : body.paymentStatus;
        if (!Object.values(PaymentMethod).includes(paymentMethod) || !Object.values(PaymentType).includes(paymentType) ||
            (!(current && body.paymentStatus === undefined && paymentStatus == null) && !Object.values(PaymentStatus).includes(paymentStatus))) {
          throw ApiError.badRequest('Invalid payment method, type or status');
        }
        const paymentDate = body.paymentDate === undefined ? current?.paymentDate ?? new Date(businessDate()) : new Date(body.paymentDate);
        if (!Number.isFinite(paymentDate.getTime()) || body.paymentDate === null) throw ApiError.badRequest('Invalid payment date');

        const group = accountBalance(client, domain).byDomain[0];
        const sameScope = current && current.projectId === projectId && current.contractId === contractId && current.domain === domain;
        const delta = receiptPaise({ amount, paymentType, paymentStatus });
        const old = sameScope ? receiptPaise(current) : 0;
        const linkedIds = new Set(client.contracts.filter(c => c.projectId === projectId).map(c => c.id));
        const prior = project ? receivedPaise(group.payments.filter(p => p.projectId === projectId ||
          (!p.projectId && linkedIds.has(p.contractId)))) : contract
          ? receivedPaise(group.payments.filter(p => p.contractId === contractId)) : group.direct;
        const price = project ? projectPrice(project) : contract ? paise(contract.finalAmount) : group.billed;
        if (delta > 0 && delta > old) {
          if (project?.status === 'CANCELLED' || contract?.status === 'CANCELLED') {
            throw ApiError.badRequest('Cannot collect against a cancelled booking');
          }
          const open = project || contract ? Math.max(0, price - prior) : group.due;
          const available = group.billed > 0 ? Math.min(open, group.due) : open;
          if ((price > 0 || group.billed > 0) && delta > available) {
            throw ApiError.badRequest('Payment exceeds the remaining balance of ₹' + rupees(available));
          }
        }
        if (delta < 0 && delta < old && -delta > prior) {
          throw ApiError.badRequest('Refund exceeds the amount received for this booking');
        }

        const data = {
          customerId, projectId, contractId, domain, amount, paymentMethod, paymentType, paymentStatus, paymentDate,
          transactionId: body.transactionId === undefined ? current?.transactionId : body.transactionId || null,
          reference: body.reference === undefined ? current?.reference : body.reference || null,
          notes: body.notes === undefined ? current?.notes : body.notes || null,
        };
        return id ? tx.payment.update({ where: { id }, data, include: paymentInclude })
          : tx.payment.create({ data, include: paymentInclude });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error.code !== 'P2034') throw error;
      if (attempt >= 2) throw ApiError.conflict('The balance changed. Refresh and try again.');
    }
  }
}

export const createPayment = asyncHandler(async (req: Request, res: Response) => {
  const payment = await writePayment(req.body);
  res.status(201).json({ success: true, data: payment });
});

export const updatePayment = asyncHandler(async (req: Request, res: Response) => {
  const payment = await writePayment(req.body, req.params.id);
  res.json({ success: true, data: payment });
});

export const patchPayment = updatePayment;

export const deletePayment = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const existing = await prisma.payment.findUnique({ where: { id } });
  if (!existing) throw ApiError.notFound('Payment not found');
  await prisma.payment.delete({ where: { id } });
  res.json({ success: true, message: 'Payment deleted successfully' });
});
