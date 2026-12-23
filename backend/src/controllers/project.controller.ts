import { prisma } from "../lib/prisma";
import { Request, Response } from 'express';

import { asyncHandler } from '../utils/asyncHandler';
import { ApiError } from '../utils/ApiError';
import { saveProject } from '../services/projectSave';
import { legacyPayments, projectFinancials, withTotals } from '../utils/projectFinance';
import { receiptFields } from '../lib/finance';

export const getProjects = asyncHandler(async (req: Request, res: Response) => {
  const { type, projectType, status, customerId, search } = req.query as Record<string, string>;

  const where: any = {};
  const filterType = type || projectType;
  if (filterType && (filterType === 'WEDDING' || filterType === 'FASHION')) {
    where.projectType = filterType;
  }
  if (status) {
    where.status = status;
  }
  if (customerId) {
    where.customerId = customerId;
  }
  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { projectNumber: { contains: search, mode: 'insensitive' } },
      { customer: { fullName: { contains: search, mode: 'insensitive' } } },
      { brand: { contains: search, mode: 'insensitive' } },
    ];
  }

  const projects = await prisma.project.findMany({
    where,
    include: {
      customer: { select: { id: true, fullName: true, phone: true, email: true, clientType: true } },
      payments: { select: { id: true, amount: true, paymentDate: true, paymentMethod: true, paymentStatus: true, paymentType: true } },
      contracts: { select: { id: true, contractNumber: true, finalAmount: true, subtotal: true, tax: true, discount: true, status: true, payments: legacyPayments } },
      tasks: { select: { id: true, status: true } },
      deliverables: { select: { id: true, status: true, type: true, notes: true, dueDate: true, deliveryLink: true } },
      events: { include: { assignments: { include: { employee: true } } } },
      garmentRequirements: true,
      modelAssignments: {
        include: {
          model: { select: { id: true, name: true, phone: true, gender: true } },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  const formatted = projects.map(withTotals);
  res.json({ success: true, data: formatted });
});

export const getProject = asyncHandler(async (req: Request, res: Response) => {
  const id = req.params.id as string;
  const project = await prisma.project.findUnique({
    where: { id },
    include: {
      customer: true,
      events: { include: { subEvents: true, assignments: { include: { employee: true } } } },
      contracts: { include: { items: true, payments: legacyPayments } },
      payments: { orderBy: { paymentDate: 'desc' } },
      tasks: { include: { assignedEmployee: true } },
      deliverables: true,
      studioBookings: true,
      garmentRequirements: { orderBy: { createdAt: 'asc' } },
      modelAssignments: {
        include: {
          model: { select: { id: true, name: true, phone: true, email: true, gender: true } },
        },
        orderBy: { createdAt: 'asc' },
      },
    },
  });

  if (!project) throw new ApiError(404, 'Project not found');

  const studioBookings = project.studioBookings.filter(b => !b.customerId || b.customerId === project.customerId);
  res.json({ success: true, data: withTotals({ ...project, studioBookings }) });
});

export const getProjectFinancialSummary = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const project = await prisma.project.findUnique({
    where: { id },
    include: {
      payments: { select: receiptFields },
      contracts: { select: { status: true, subtotal: true, tax: true, discount: true, finalAmount: true, payments: legacyPayments } },
      modelAssignments: { select: { modelRate: true } },
    },
  });
  if (!project) throw ApiError.notFound('Project not found');
  const payments = [...project.payments, ...project.contracts.flatMap(c => c.payments)];
  res.json({ success: true, data: { projectId: id, ...projectFinancials({ ...project, payments }) } });
});

export const createProject = asyncHandler(async (req: Request, res: Response) => {
  const project = await saveProject(req.body);
  res.status(201).json({ success: true, data: project });
});

export const updateProject = asyncHandler(async (req: Request, res: Response) => {
  const project = await saveProject(req.body, req.params.id);
  res.json({ success: true, data: project });
});

export const deleteProject = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  await prisma.$transaction(async tx => {
    const existing = await tx.project.findUnique({ where: { id } });
    if (!existing) throw new ApiError(404, "Project not found");

    // 1. Find all contracts linked to this project
    const contracts = await tx.contract.findMany({ where: { projectId: id }, select: { id: true } });
    const contractIds = contracts.map(c => c.id);

    // 2. Delete deliverables linked to this project or its contracts (avoids FK error on contractId)
    await tx.deliverable.deleteMany({
      where: {
        OR: [
          { projectId: id },
          ...(contractIds.length > 0 ? [{ contractId: { in: contractIds } }] : []),
        ],
      },
    });

    // 3. Delete payments linked to this project or its contracts
    await tx.payment.deleteMany({
      where: {
        OR: [
          { projectId: id },
          ...(contractIds.length > 0 ? [{ contractId: { in: contractIds } }] : []),
        ],
      },
    });

    // 4. Delete contracts & items
    if (contractIds.length > 0) {
      await tx.invoice.deleteMany({ where: { contractId: { in: contractIds } } });
      await tx.contractItem.deleteMany({ where: { contractId: { in: contractIds } } });
      await tx.contract.deleteMany({ where: { projectId: id } });
    }

    // 5. Delete tasks linked to this project
    await tx.task.deleteMany({ where: { projectId: id } });

    // Older rental forms attached the first project even for another client.
    await tx.studioBooking.updateMany({
      where: { projectId: id, customerId: { not: existing.customerId } }, data: { projectId: null },
    });
    await tx.studioBooking.deleteMany({ where: { projectId: id } });

    // 7. Delete fashion-specific sub-records
    await tx.fashionGarmentRequirement.deleteMany({ where: { projectId: id } });
    await tx.fashionProjectModel.deleteMany({ where: { projectId: id } });

    // Remove only this project's schedules, including on databases still using SET NULL.
    await tx.eventAssignment.deleteMany({ where: { event: { projectId: id } } });
    await tx.event.deleteMany({ where: { projectId: id } });

    // 9. Delete project
    await tx.project.delete({ where: { id } });
  }, { timeout: 15000 });
  res.json({ success: true, message: "Project deleted successfully" });
});

