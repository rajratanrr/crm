import { prisma } from "../lib/prisma";
import { Request, Response } from 'express';

import { asyncHandler } from '../utils/asyncHandler';
import { ApiError } from '../utils/ApiError';
import { projectFinancials } from '../utils/projectFinance';
import { saveProject } from '../services/projectSave';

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
      contracts: { select: { id: true, contractNumber: true, finalAmount: true, status: true } },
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

  const formatted = projects.map(p => ({ ...p, ...projectFinancials(p) }));

  res.json({ success: true, data: formatted });
});

export const getProject = asyncHandler(async (req: Request, res: Response) => {
  const id = req.params.id as string;
  const project = await prisma.project.findUnique({
    where: { id },
    include: {
      customer: true,
      events: { include: { subEvents: true, assignments: { include: { employee: true } } } },
      contracts: { include: { items: true } },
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

  res.json({ success: true, data: { ...project, ...projectFinancials(project) } });
});

export const getProjectFinancialSummary = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const project = await prisma.project.findUnique({
    where: { id },
    include: {
      payments: { select: { amount: true, paymentStatus: true, paymentType: true } },
      modelAssignments: { select: { modelRate: true } },
    },
  });

  if (!project) throw new ApiError(404, 'Project not found');

  res.json({ success: true, data: { projectId: id, ...projectFinancials(project) } });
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
  const existing = await prisma.project.findUnique({ where: { id } });
  if (!existing) throw new ApiError(404, "Project not found");

  // 1. Find all contracts linked to this project
  const contracts = await prisma.contract.findMany({ where: { projectId: id }, select: { id: true } });
  const contractIds = contracts.map(c => c.id);

  // 2. Delete deliverables linked to this project or its contracts (avoids FK error on contractId)
  await prisma.deliverable.deleteMany({
    where: {
      OR: [
        { projectId: id },
        ...(contractIds.length > 0 ? [{ contractId: { in: contractIds } }] : []),
      ],
    },
  });

  // 3. Delete payments linked to this project or its contracts
  await prisma.payment.deleteMany({
    where: {
      OR: [
        { projectId: id },
        ...(contractIds.length > 0 ? [{ contractId: { in: contractIds } }] : []),
      ],
    },
  });

  // 4. Delete contracts & items
  if (contractIds.length > 0) {
    await prisma.invoice.deleteMany({ where: { contractId: { in: contractIds } } });
    await prisma.contractItem.deleteMany({ where: { contractId: { in: contractIds } } });
    await prisma.contract.deleteMany({ where: { projectId: id } });
  }

  // 5. Delete tasks linked to this project
  await prisma.task.deleteMany({ where: { projectId: id } });

  // 6. Delete studio bookings linked to this project
  await prisma.studioBooking.deleteMany({ where: { projectId: id } });

  // 7. Delete fashion-specific sub-records
  await prisma.fashionGarmentRequirement.deleteMany({ where: { projectId: id } });
  await prisma.fashionProjectModel.deleteMany({ where: { projectId: id } });

  // 8. Unlink events
  await prisma.event.updateMany({ where: { projectId: id }, data: { projectId: null } });

  // 9. Delete project
  await prisma.project.delete({ where: { id } });
  res.json({ success: true, message: "Project deleted successfully" });
});

