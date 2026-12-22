import { prisma } from "../lib/prisma";
import { Request, Response } from 'express';

import { asyncHandler } from '../utils/asyncHandler';
import { ApiError } from '../utils/ApiError';
import { generateContractNumber, generateProjectNumber } from '../utils/generateCode';

import { businessDate, money, paise, projectPrice, projectTotals, receiptFields, receivedPaise, rupees } from '../lib/finance';

const legacyPayments = { where: { projectId: null } } as const;

// Some older payments have only a contract link. Include those exactly once.
function withTotals<T extends { budget: any; payments: any[]; contracts: { payments: any[] }[] }>(project: T) {
  const payments = [...project.payments, ...project.contracts.flatMap(c => c.payments)];
  return { ...project, payments, ...projectTotals({ ...project, payments }) };
}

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

  res.json({ success: true, data: withTotals(project) });
});

export const getProjectFinancialSummary = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const project = await prisma.project.findUnique({
    where: { id },
    include: {
      payments: { select: receiptFields },
      contracts: { select: { payments: legacyPayments } },
      modelAssignments: { select: { modelRate: true } },
    },
  });
  if (!project) throw ApiError.notFound('Project not found');
  const payments = [...project.payments, ...project.contracts.flatMap(c => c.payments)];
  res.json({ success: true, data: { projectId: id, ...projectTotals({ ...project, payments }) } });
});

// The form opts in to GST on the quoted price. Persist the inclusive amount
// once on the project, with the tax breakdown on the linked contract.
function shootPrice(price: number, applyGst: boolean) {
  const tax = applyGst ? Math.round(paise(price) * 18 / 100) : 0;
  return { subtotal: price, tax: rupees(tax), finalAmount: money(rupees(paise(price) + tax), 'Total') };
}

export const createProject = asyncHandler(async (req: Request, res: Response) => {
  const {
    name,
    projectType,
    status = 'PLANNING',
    customerId,
    budget = 0,      // contractAmount (client-facing)
    baseBudget = 0,  // internal production budget
    startDate,
    endDate,
    weddingDate,
    venue,
    city,
    functions,
    brand,
    shootType,
    productType,
    quantity,
    studioAmount,
    clothInDate,
    clothOutDate,
    studioLocation,
    shootDate,
    driveLink,
    creativeTeam,
    modelsInfo,
    garmentsInfo,
    notes,
  } = req.body;

  if (!name || !customerId) {
    throw new ApiError(400, 'Project name and customer are required');
  }

  // For FASHION projects, startDate is not user-facing — use shootDate or today
  const isFashion = projectType === 'FASHION';
  let resolvedStartDate: Date;
  if (startDate) {
    resolvedStartDate = new Date(startDate);
  } else if (isFashion && shootDate) {
    resolvedStartDate = new Date(shootDate);
  } else {
    resolvedStartDate = new Date();
  }

  const resolvedStudioAmount = money(studioAmount || baseBudget || 0, 'Studio amount');
  const resolvedBaseBudget = money(baseBudget || resolvedStudioAmount, 'Base budget');
  const quoted = money(budget || 0, 'Contract amount');
  const price = shootPrice(quoted || resolvedBaseBudget || resolvedStudioAmount,
    isFashion && quoted > 0 && req.body.applyGst === true);
  const budgetNum = price.finalAmount;
  const advanceNum = money(req.body.advanceAmount || req.body.advance || 0, 'Advance');
  if (advanceNum && status === 'CANCELLED') throw ApiError.badRequest('Cannot collect against a cancelled booking');
  if (advanceNum > budgetNum) throw ApiError.badRequest('Advance exceeds the agreed price');

  const validStatuses = ['PLANNING', 'CONFIRMED', 'IN_PROGRESS', 'EDITING', 'COMPLETED', 'CANCELLED'];
  let resolvedStatus: any = status;
  if (!validStatuses.includes(resolvedStatus)) {
    if (resolvedStatus === 'BOOKING') resolvedStatus = 'CONFIRMED';
    else resolvedStatus = 'PLANNING';
  }

  const projectNumber = await generateProjectNumber(isFashion);
  const contractNumber = budgetNum > 0 ? await generateContractNumber() : null;

  // Never confirm a booking if the associated contract or advance failed.
  const fullProject = await prisma.$transaction(async tx => {
    const project = await tx.project.create({
      data: {
        projectNumber,
        name,
        projectType: isFashion ? 'FASHION' : 'WEDDING',
        status: resolvedStatus,
        customerId,
        budget: budgetNum,
        baseBudget: resolvedBaseBudget,
        startDate: resolvedStartDate,
        endDate: endDate ? new Date(endDate) : null,
        weddingDate: weddingDate ? new Date(weddingDate) : null,
        venue,
        city,
        functions,
        brand,
        shootType,
        productType: productType || null,
        quantity: quantity !== undefined && quantity !== '' ? parseInt(String(quantity), 10) || 0 : (req.body.garmentCount ? parseInt(String(req.body.garmentCount), 10) || 0 : 0),
        studioAmount: resolvedStudioAmount,
        clothInDate: clothInDate ? new Date(clothInDate) : null,
        clothOutDate: clothOutDate ? new Date(clothOutDate) : null,
        studioLocation,
        shootDate: shootDate ? new Date(shootDate) : null,
        driveLink: driveLink || null,
        creativeTeam,
        modelsInfo,
        garmentsInfo,
        notes,
      },
      include: { customer: true },
    });

    // Auto-create contract if contractAmount (budget) > 0
    let createdContractId: string | null = null;
    if (budgetNum > 0) {
      const resolvedPackageId = req.body.packageId && req.body.packageId !== '' ? req.body.packageId : null;

      // If package is selected, fetch its services to populate contract items
      let packageServices: any[] = [];
      if (resolvedPackageId) {
        const pkg = await tx.package.findUnique({
          where: { id: resolvedPackageId },
          include: { services: true },
        });
        if (pkg?.services) {
          packageServices = pkg.services;
        }
      }

      // Distribute any spare paise once so item totals add up to the contract.
      const itemShare = (i: number) => Math.floor(paise(price.subtotal) / packageServices.length)
        + Number(i < paise(price.subtotal) % packageServices.length);
      const createdContract = await tx.contract.create({
        data: {
          contractNumber,
          customerId,
          projectId: project.id,
          packageId: resolvedPackageId,
          contractDate: resolvedStartDate,
          ...price,
          status: "SIGNED",
          termsAndConditions: `Service agreement for ${name} (${project.projectType})`,
          items: packageServices.length > 0 ? {
            create: packageServices.flatMap((service, index) => {
              // Split a non-divisible share into two unit prices a paise apart.
              const quantity = Math.max(1, service.quantity || 1);
              const share = itemShare(index);
              const unit = Math.floor(share / quantity);
              const extra = share % quantity;
              const line = (count: number, amount: number) => ({
                serviceName: service.serviceName, description: service.description || null,
                quantity: count, unitPrice: rupees(amount), totalPrice: rupees(count * amount),
              });
              return [line(quantity - extra, unit), ...(extra ? [line(extra, unit + 1)] : [])];
            }),
          } : undefined,
        },
      });
      createdContractId = createdContract.id;

      // If Wedding package has services, automatically seed the project deliverables
      if (!isFashion && packageServices.length > 0) {
        for (const s of packageServices) {
          let delType: any = 'EDITED_PHOTOS';
          const sName = s.serviceName.toUpperCase();
          if (sName.includes('CINEMAT') || sName.includes('FILM')) delType = 'CINEMATIC_FILM';
          else if (sName.includes('TEASER') || sName.includes('TRAILER')) delType = 'TEASER';
          else if (sName.includes('FULL') || sName.includes('CEREMONY')) delType = 'FULL_WEDDING_VIDEO';
          else if (sName.includes('HIGHLIGHT')) delType = 'HIGHLIGHT_VIDEO';
          else if (sName.includes('ALBUM') || sName.includes('PHOTOBOOK')) delType = 'ALBUM';
          else if (sName.includes('RAW')) delType = 'RAW_PHOTOS';

          await tx.deliverable.create({
            data: {
              projectId: project.id,
              contractId: createdContract.id,
              domain: 'WEDDING',
              type: delType,
              quantity: s.quantity || 1,
              status: 'PENDING',
              notes: `${s.serviceName}`,
            },
          });
        }
      }
    }

    // Handle model assignments for FASHION projects
    if (isFashion && customerId) {
      let assignmentsToCreate: any[] = [];
      if (Array.isArray(req.body.modelAssignments) && req.body.modelAssignments.length > 0) {
        assignmentsToCreate = req.body.modelAssignments.map((ma: any) => ({
          projectId: project.id,
          modelId: ma.modelId,
          clientId: customerId,
          modelRate: money(ma.modelRate || 0, 'Model rate'),
          notes: ma.notes || null,
        }));
      } else {
        // Auto-inherit models & rates configured on client
        const clientDefaults = await tx.fashionClientModel.findMany({
          where: { clientId: customerId },
        });
        if (clientDefaults.length > 0) {
          assignmentsToCreate = clientDefaults.map((cd) => ({
            projectId: project.id,
            modelId: cd.modelId,
            clientId: customerId,
            modelRate: Number(cd.defaultRate) || 0,
            notes: cd.notes || null,
          }));
        }
      }

      if (assignmentsToCreate.length > 0) {
        await tx.fashionProjectModel.createMany({
          data: assignmentsToCreate,
        });
      }
    }

    // Handle advance payment if provided during project creation
    if (advanceNum > 0) {
      await tx.payment.create({
        data: {
          projectId: project.id,
          contractId: createdContractId,
          customerId,
          domain: isFashion ? 'FASHION' : 'WEDDING',
          amount: advanceNum,
          paymentMethod: req.body.paymentMethod || 'UPI',
          paymentType: 'ADVANCE',
          paymentStatus: 'ADVANCE',
          paymentDate: new Date(businessDate()),
          notes: req.body.advanceNotes || 'Initial advance received on project booking',
        },
      });
    }


    return tx.project.findUniqueOrThrow({
      where: { id: project.id },
      include: {
        customer: true,
        payments: true,
        modelAssignments: {
          include: {
            model: { select: { id: true, name: true, phone: true, gender: true } },
          },
        },
      },
    });
  }, { timeout: 15000 });

  res.status(201).json({ success: true, data: fullProject });
});

export const updateProject = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const data: any = { ...req.body };

  if (data.startDate) data.startDate = new Date(data.startDate);
  if (data.endDate) data.endDate = new Date(data.endDate);
  if (data.weddingDate) data.weddingDate = new Date(data.weddingDate);
  if (data.shootDate) data.shootDate = new Date(data.shootDate);
  if (data.clothInDate !== undefined) data.clothInDate = data.clothInDate ? new Date(data.clothInDate) : null;
  if (data.clothOutDate !== undefined) data.clothOutDate = data.clothOutDate ? new Date(data.clothOutDate) : null;
  if (data.quantity !== undefined) data.quantity = data.quantity !== '' && data.quantity !== null ? parseInt(String(data.quantity), 10) || 0 : 0;
  if (data.studioAmount !== undefined) data.studioAmount = money(data.studioAmount || 0, 'Studio amount');
  if (data.productType !== undefined) data.productType = data.productType || null;
  if (data.shootType !== undefined) data.shootType = data.shootType || null;
  if (data.brand !== undefined) data.brand = data.brand || null;
  if (data.status !== undefined) {
    const validStatuses = ['PLANNING', 'CONFIRMED', 'IN_PROGRESS', 'EDITING', 'COMPLETED', 'CANCELLED'];
    if (!validStatuses.includes(data.status)) {
      if (data.status === 'BOOKING') data.status = 'CONFIRMED';
      else data.status = 'PLANNING';
    }
  }

  // Handle contractAmount alias → budget column
  if (data.contractAmount !== undefined) {
    data.budget = data.contractAmount;
    delete data.contractAmount;
  }
  if (data.budget !== undefined) data.budget = money(data.budget, 'Contract amount');
  if (data.baseBudget !== undefined) data.baseBudget = money(data.baseBudget || 0, 'Base budget');

  // Strip read-only / relation fields
  delete data.id;
  delete data.createdAt;
  delete data.updatedAt;
  delete data.projectNumber;
  delete data.customer;
  delete data.payments;
  delete data.contracts;
  delete data.events;
  delete data.tasks;
  delete data.deliverables;
  delete data.studioBookings;
  delete data.garmentRequirements;
  delete data.modelAssignments;
  // Calculated fields — not stored
  delete data.totalModelCost;
  delete data.totalBudget;
  delete data.totalReceived;
  delete data.totalPaid;
  delete data.pendingAmount;
  delete data.remainingAmount;
  delete data.contractAmount;
  delete data.rawContractAmount;
  // Frontend-only fields — not in DB schema
  delete data.applyGst;
  delete data.removeGst;
  delete data.advanceAmount;
  delete data.advance;
  delete data.paymentMethod;
  delete data.advanceNotes;

  const incomingModelAssignments = req.body.modelAssignments;

  const project = await prisma.$transaction(async tx => {
    const current = await tx.project.findUnique({ where: { id }, include: {
      contracts: { where: { status: { not: 'CANCELLED' } }, orderBy: { createdAt: 'desc' } },
      _count: { select: { payments: true } },
    } });
    if (!current) throw ApiError.notFound('Project not found');
    if ((data.customerId && data.customerId !== current.customerId || data.projectType && data.projectType !== current.projectType)
        && (current._count.payments || current.contracts.length)) {
      throw ApiError.badRequest('A project with payments or contracts cannot change client or business');
    }
    const linked = current.contracts[0];
    if (data.budget === 0) {
      data.budget = rupees(projectPrice({ ...current, ...data }));
    }
    // Preserve custom contract taxes on unrelated edits and from older clients.
    const gstEdit = current.projectType === 'FASHION' && data.budget > 0 &&
      (req.body.applyGst === true || req.body.removeGst === true);
    const price = gstEdit ? shootPrice(data.budget, req.body.applyGst === true) : null;
    if (price) {
      if (linked && paise(linked.discount)) throw ApiError.badRequest('Update the discounted contract directly');
      data.budget = price.finalAmount;
    }
    if (data.budget !== undefined && paise(data.budget) < projectPrice(current)) {
      const payments = await tx.payment.findMany({
        where: { OR: [{ projectId: id }, { projectId: null, contract: { projectId: id } }] },
        select: receiptFields,
      });
      if (paise(data.budget) < receivedPaise(payments)) {
        throw ApiError.badRequest('Record the refund before reducing the agreed price below the amount received');
      }
    }
    const saved = await tx.project.update({ where: { id }, data, include: { customer: true } });
    if (data.budget !== undefined && (paise(saved.budget) !== paise(current.budget) ||
        (price && paise(price.tax) !== paise(linked?.tax)))) {
      if (current.contracts.length > 1) {
        throw ApiError.badRequest('Multiple contracts are linked. Edit the agreement directly.');
      }
      if (linked) {
        const subtotal = price ? paise(price.subtotal) : paise(saved.budget) + paise(linked.discount) - paise(linked.tax);
        if (subtotal < 0) throw ApiError.badRequest('Review the contract tax before lowering the price');
        await tx.contract.update({
          where: { id: linked.id }, data: price ?? { subtotal: rupees(subtotal), finalAmount: saved.budget },
        });
      } else if (data.budget > 0) {
        await tx.contract.create({ data: {
          contractNumber: await generateContractNumber(tx), customerId: saved.customerId, projectId: id,
          contractDate: saved.startDate ?? new Date(),
          ...(price ?? { subtotal: saved.budget, finalAmount: saved.budget }),
          status: 'SIGNED', termsAndConditions: `Service agreement for ${saved.name} (${saved.projectType})`,
        } });
      }
    }
    if (Array.isArray(incomingModelAssignments)) {
      await tx.fashionProjectModel.deleteMany({ where: { projectId: id } });
      await tx.fashionProjectModel.createMany({
        data: incomingModelAssignments.map((ma: any) => ({
          projectId: id, modelId: ma.modelId, clientId: saved.customerId,
          modelRate: money(ma.modelRate || 0, 'Model rate'), notes: ma.notes || null,
        })),
      });
    }
    return saved;
  });

  const full = await prisma.project.findUnique({
    where: { id },
    include: {
      customer: true,
      modelAssignments: {
        include: { model: { select: { id: true, name: true, phone: true, gender: true } } },
      },
    },
  });

  res.json({ success: true, data: full || project });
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

    // 6. Delete studio bookings linked to this project
    await tx.studioBooking.deleteMany({ where: { projectId: id } });

    // 7. Delete fashion-specific sub-records
    await tx.fashionGarmentRequirement.deleteMany({ where: { projectId: id } });
    await tx.fashionProjectModel.deleteMany({ where: { projectId: id } });

    // 8. Unlink events
    await tx.event.updateMany({ where: { projectId: id }, data: { projectId: null } });

    // 9. Delete project
    await tx.project.delete({ where: { id } });
  }, { timeout: 15000 });
  res.json({ success: true, message: "Project deleted successfully" });
});

