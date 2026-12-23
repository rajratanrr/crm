import { accountBalance, accountFields, money, paise, projectPrice, rupees, sumMoney } from '../lib/finance';
import { prisma } from "../lib/prisma";
import { Request, Response } from 'express';
import { asyncHandler } from '../utils/asyncHandler';
import { ApiError } from '../utils/ApiError';

// ─── MODELS ──────────────────────────────────────────

export const getModels = asyncHandler(async (req: Request, res: Response) => {
  const { search, gender } = req.query as Record<string, string>;
  const where: any = {};
  if (gender) where.gender = gender;
  if (search) {
    where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { agency: { contains: search, mode: 'insensitive' } },
      { instagram: { contains: search, mode: 'insensitive' } },
      { phone: { contains: search, mode: 'insensitive' } },
    ];
  }

  const models = await prisma.model.findMany({
    where,
    orderBy: { name: 'asc' },
    select: {
      id: true,
      name: true,
      agency: true,
      phone: true,
      email: true,
      instagram: true,
      gender: true,
      height: true,
      measurements: true,
      notes: true,
      createdAt: true,
      updatedAt: true,
      projectAssignments: {
        select: {
          modelRate: true,
        },
      },
      payments: {
        select: {
          amount: true,
        },
      },
    },
  });

  const enriched = models.map((m) => {
    const totalShoots = m.projectAssignments.length;
    const totalEarned = sumMoney(m.projectAssignments, a => a.modelRate);
    const totalPaid = sumMoney(m.payments, p => p.amount);
    const pendingBalance = rupees(paise(totalEarned) - paise(totalPaid));
    const { projectAssignments, payments, ...rest } = m;
    return {
      ...rest,
      totalShoots,
      totalEarned,
      totalPaid,
      pendingBalance,
    };
  });

  res.json({ success: true, data: enriched });
});

export const getModel = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const model = await prisma.model.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      agency: true,
      phone: true,
      email: true,
      instagram: true,
      gender: true,
      height: true,
      measurements: true,
      notes: true,
      createdAt: true,
      updatedAt: true,
      projectAssignments: {
        include: {
          project: {
            select: {
              id: true,
              name: true,
              projectNumber: true,
              shootDate: true,
              status: true,
              customer: { select: { id: true, fullName: true, companyName: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      },
      payments: {
        orderBy: { paymentDate: 'desc' },
      },
    },
  });
  if (!model) throw new ApiError(404, 'Model not found');

  const totalShoots = model.projectAssignments.length;
  const totalEarned = sumMoney(model.projectAssignments, a => a.modelRate);
  const totalPaid = sumMoney(model.payments, p => p.amount);
  const pendingBalance = rupees(paise(totalEarned) - paise(totalPaid));

  res.json({
    success: true,
    data: {
      ...model,
      totalShoots,
      totalEarned,
      totalPaid,
      pendingBalance,
    },
  });
});

function normalizeModelGender(val: any): string | null {
  if (!val) return 'F';
  const str = String(val).trim().toUpperCase();
  if (str === 'M' || str === 'MALE') return 'M';
  if (str === 'F' || str === 'FEMALE') return 'F';
  throw new ApiError(400, 'Invalid gender value. Allowed options are M or F only.');
}

export const createModel = asyncHandler(async (req: Request, res: Response) => {
  const { name, agency, phone, email, instagram, gender, height, measurements, notes } = req.body;
  if (!name) throw new ApiError(400, 'Model name is required');

  const cleanPhone = phone ? String(phone).replace(/\D/g, '') : '';
  if (!cleanPhone || cleanPhone.length !== 10) {
    throw new ApiError(400, 'Phone number is mandatory and must be exactly 10 digits');
  }

  const model = await prisma.model.create({
    data: {
      name,
      agency: agency || null,
      phone: cleanPhone,
      email: email || null,
      instagram: instagram || null,
      gender: normalizeModelGender(gender),
      height: height || null,
      measurements: measurements || null,
      notes: notes || null,
    },
    select: {
      id: true, name: true, agency: true, phone: true, email: true,
      instagram: true, gender: true, height: true, measurements: true,
      notes: true, createdAt: true, updatedAt: true,
    },
  });
  res.status(201).json({ success: true, data: model });
});

export const updateModel = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  // Only allow safe fields — explicitly exclude fields removed from UI
  const { name, agency, phone, email, instagram, gender, height, measurements, notes } = req.body;

  const data: any = {};
  if (name !== undefined) data.name = name;
  if (agency !== undefined) data.agency = agency || null;
  if (phone !== undefined) {
    const cleanPhone = phone ? String(phone).replace(/\D/g, '') : '';
    if (!cleanPhone || cleanPhone.length !== 10) {
      throw new ApiError(400, 'Phone number is mandatory and must be exactly 10 digits');
    }
    data.phone = cleanPhone;
  }
  if (email !== undefined) data.email = email || null;
  if (instagram !== undefined) data.instagram = instagram || null;
  if (gender !== undefined) data.gender = normalizeModelGender(gender);
  if (height !== undefined) data.height = height || null;
  if (measurements !== undefined) data.measurements = measurements || null;
  if (notes !== undefined) data.notes = notes || null;

  const model = await prisma.model.update({
    where: { id },
    data,
    select: {
      id: true, name: true, agency: true, phone: true, email: true,
      instagram: true, gender: true, height: true, measurements: true,
      notes: true, createdAt: true, updatedAt: true,
    },
  });
  res.json({ success: true, data: model });
});

export const deleteModel = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  // Remove project assignments and payments first
  await prisma.fashionProjectModel.deleteMany({ where: { modelId: id } });
  await prisma.modelPayment.deleteMany({ where: { modelId: id } });
  await prisma.model.delete({ where: { id } });
  res.json({ success: true, message: 'Model deleted successfully' });
});

// ─── FASHION MODEL PAYMENTS ──────────────────────────

export const getModelPayments = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const payments = await prisma.modelPayment.findMany({
    where: { modelId: id },
    orderBy: { paymentDate: 'desc' },
  });
  res.json({ success: true, data: payments });
});

export const createModelPayment = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const { amount, paymentDate, paymentMethod, reference, notes } = req.body;

  if (!amount || Number(amount) <= 0) {
    throw new ApiError(400, 'Valid payment amount is required');
  }

  const model = await prisma.model.findUnique({ where: { id } });
  if (!model) throw new ApiError(404, 'Model not found');

  const payment = await prisma.modelPayment.create({
    data: {
      modelId: id,
      amount: money(amount, 'Payout', true),
      paymentDate: paymentDate ? new Date(paymentDate) : new Date(),
      paymentMethod: paymentMethod || 'UPI',
      reference: reference || null,
      notes: notes || null,
    },
  });

  res.status(201).json({ success: true, data: payment });
});

export const deleteModelPayment = asyncHandler(async (req: Request, res: Response) => {
  const { id, paymentId } = req.params;
  const payment = await prisma.modelPayment.findFirst({
    where: { id: paymentId, modelId: id },
  });
  if (!payment) throw new ApiError(404, 'Payment record not found');

  await prisma.modelPayment.delete({ where: { id: paymentId } });
  res.json({ success: true, message: 'Payment record deleted successfully' });
});

// ─── FASHION GARMENT REQUIREMENTS ────────────────────

export const getGarmentRequirements = asyncHandler(async (req: Request, res: Response) => {
  const projectId = (req.params.projectId as string) || (req.query.projectId as string);
  const clientId = (req.params.clientId as string) || (req.query.clientId as string);

  const where: any = {};
  if (projectId) where.projectId = projectId;
  if (clientId) where.clientId = clientId;
  if (!projectId && !clientId) throw new ApiError(400, 'projectId or clientId is required');

  const requirements = await prisma.fashionGarmentRequirement.findMany({
    where,
    include: {
      project: { select: { id: true, name: true, shootDate: true } },
    },
    orderBy: { createdAt: 'asc' },
  });
  res.json({ success: true, data: requirements });
});

export const createGarmentRequirement = asyncHandler(async (req: Request, res: Response) => {
  const { projectId, clientId, clothType, dressName, quantity } = req.body;
  if (!projectId || !clothType || !dressName) {
    throw new ApiError(400, 'projectId, clothType, and dressName are required');
  }
  const qty = parseInt(String(quantity), 10);
  if (isNaN(qty) || qty < 0) {
    throw new ApiError(400, 'Quantity must be a non-negative integer');
  }

  // Auto-resolve clientId from project if not provided
  let resolvedClientId = clientId || null;
  if (!resolvedClientId) {
    const project = await prisma.project.findUnique({ where: { id: projectId }, select: { customerId: true } });
    if (project) resolvedClientId = project.customerId;
  }

  const requirement = await prisma.fashionGarmentRequirement.create({
    data: { projectId, clientId: resolvedClientId, clothType, dressName, quantity: qty },
    include: { project: { select: { id: true, name: true, shootDate: true } } },
  });
  res.status(201).json({ success: true, data: requirement });
});

export const updateGarmentRequirement = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const data: any = { ...req.body };
  if (data.quantity !== undefined) {
    const qty = parseInt(String(data.quantity), 10);
    if (isNaN(qty) || qty < 0) throw new ApiError(400, 'Quantity must be a non-negative integer');
    data.quantity = qty;
  }
  delete data.id;
  delete data.createdAt;
  delete data.updatedAt;
  delete data.projectId;
  delete data.project;
  delete data.client;

  const requirement = await prisma.fashionGarmentRequirement.update({
    where: { id },
    data,
    include: { project: { select: { id: true, name: true, shootDate: true } } },
  });
  res.json({ success: true, data: requirement });
});

export const deleteGarmentRequirement = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  await prisma.fashionGarmentRequirement.delete({ where: { id } });
  res.json({ success: true, message: 'Garment requirement deleted' });
});

// Bulk upsert garment requirements for a project
export const bulkUpsertGarmentRequirements = asyncHandler(async (req: Request, res: Response) => {
  const { projectId } = req.params;
  const { requirements } = req.body;

  if (!Array.isArray(requirements)) throw new ApiError(400, 'requirements must be an array');

  // Auto-resolve clientId from project
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { customerId: true } });
  const resolvedClientId = project?.customerId || null;

  await prisma.$transaction([
    prisma.fashionGarmentRequirement.deleteMany({ where: { projectId } }),
    prisma.fashionGarmentRequirement.createMany({
      data: requirements.map((r: any) => ({
        projectId,
        clientId: resolvedClientId,
        clothType: r.clothType,
        dressName: r.dressName,
        quantity: parseInt(String(r.quantity), 10) || 0,
      })),
    }),
  ]);

  const updated = await prisma.fashionGarmentRequirement.findMany({
    where: { projectId },
    include: { project: { select: { id: true, name: true, shootDate: true } } },
    orderBy: { createdAt: 'asc' },
  });
  res.json({ success: true, data: updated });
});

// ─── FASHION PROJECT MODEL ASSIGNMENTS ───────────────

export const getProjectModels = asyncHandler(async (req: Request, res: Response) => {
  // Supports both query param and route param
  const projectId = (req.params.projectId as string) || (req.query.projectId as string);
  if (!projectId) throw new ApiError(400, 'projectId is required');

  const assignments = await prisma.fashionProjectModel.findMany({
    where: { projectId },
    include: {
      model: {
        select: {
          id: true, name: true, phone: true, email: true, gender: true,
          agency: true, instagram: true,
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });
  res.json({ success: true, data: assignments });
});

export const createProjectModel = asyncHandler(async (req: Request, res: Response) => {
  // Supports both route param and body for projectId
  const projectId = (req.params.projectId as string) || req.body.projectId;
  const { modelId, clientId, modelRate, notes } = req.body;
  if (!projectId || !modelId) throw new ApiError(400, 'projectId and modelId are required');

  const rate = modelRate !== undefined ? Number(modelRate) : 0;
  if (isNaN(rate) || rate < 0) throw new ApiError(400, 'Model rate must be >= 0');

  // Auto-resolve clientId from project if not provided
  let resolvedClientId = clientId || null;
  if (!resolvedClientId) {
    const project = await prisma.project.findUnique({ where: { id: projectId }, select: { customerId: true } });
    if (project) resolvedClientId = project.customerId;
  }

  // Update if already exists (upsert pattern)
  const existing = await prisma.fashionProjectModel.findFirst({ where: { projectId, modelId } });

  if (existing) {
    const updated = await prisma.fashionProjectModel.update({
      where: { id: existing.id },
      data: { modelRate: rate, clientId: resolvedClientId, notes: notes || null },
      include: { model: { select: { id: true, name: true, phone: true, gender: true, agency: true } } },
    });
    return res.json({ success: true, data: updated });
  }

  const assignment = await prisma.fashionProjectModel.create({
    data: {
      projectId,
      modelId,
      clientId: resolvedClientId,
      modelRate: rate,
      notes: notes || null,
    },
    include: { model: { select: { id: true, name: true, phone: true, gender: true, agency: true } } },
  });
  res.status(201).json({ success: true, data: assignment });
});

export const updateProjectModel = asyncHandler(async (req: Request, res: Response) => {
  const id = req.params.id || req.params.assignmentId;
  const data: any = { ...req.body };
  if (data.modelRate !== undefined) {
    const rate = Number(data.modelRate);
    if (isNaN(rate) || rate < 0) throw new ApiError(400, 'Model rate must be >= 0');
    data.modelRate = rate;
  }
  delete data.id;
  delete data.createdAt;
  delete data.updatedAt;
  delete data.projectId;
  delete data.modelId;
  delete data.model;
  delete data.client;

  const assignment = await prisma.fashionProjectModel.update({
    where: { id },
    data,
    include: { model: { select: { id: true, name: true, phone: true, gender: true, agency: true } } },
  });
  res.json({ success: true, data: assignment });
});

export const deleteProjectModel = asyncHandler(async (req: Request, res: Response) => {
  const id = req.params.id || req.params.assignmentId;
  await prisma.fashionProjectModel.delete({ where: { id } });
  res.json({ success: true, message: 'Model removed from project' });
});

// ─── CLIENT FINANCIAL SUMMARY ─────────────────────────

export const getClientFinancialSummary = asyncHandler(async (req: Request, res: Response) => {
  const clientId = req.params.clientId || req.params.id;

  const [projects, client, modelAssignments, garments, clientModels] = await Promise.all([
    prisma.project.findMany({
      where: { customerId: clientId, projectType: 'FASHION' },
      select: {
        id: true,
        name: true,
        projectType: true,
        customerId: true,
        budget: true,
        applyGst: true,
        baseBudget: true,
        studioAmount: true,
        brand: true,
        shootType: true,
        productType: true,
        quantity: true,
        clothInDate: true,
        clothOutDate: true,
        driveLink: true,
        shootDate: true,
        status: true,
        projectNumber: true,
      },
    }),
    prisma.customer.findUnique({
      where: { id: clientId },
      select: { clientType: true, ...accountFields, payments: true },
    }),
    prisma.fashionProjectModel.findMany({
      where: { clientId },
      include: {
        model: { select: { id: true, name: true, gender: true, phone: true } },
        project: { select: { id: true, name: true, shootDate: true } },
      },
    }),
    prisma.fashionGarmentRequirement.findMany({
      where: { clientId },
      include: { project: { select: { id: true, name: true, shootDate: true } } },
    }),
    prisma.fashionClientModel.findMany({
      where: { clientId },
      include: {
        model: { select: { id: true, name: true, phone: true, email: true, gender: true, agency: true, instagram: true } },
      },
      orderBy: { createdAt: 'asc' },
    }),
  ]);

  if (!client) throw ApiError.notFound('Client not found');
  const { totalContractValue, totalPaid: totalReceived, remainingAmount: totalPending, byDomain } =
    accountBalance(client, 'FASHION');
  const projectPayments = byDomain[0].payments;
  const totalGarments = garments.reduce((s, g) => s + g.quantity, 0);

  res.json({
    success: true,
    data: {
      clientId,
      projects: projects.map(p => ({ ...p, contractAmount: rupees(projectPrice(p)) })),
      payments: projectPayments,
      modelAssignments,
      garments,
      clientModels,
      summary: {
        totalContractValue,
        totalReceived,
        totalPending,
        projectCount: projects.length,
        totalGarments,
      },
    },
  });
});

// ─── CLIENT MODEL ROSTER & DEFAULT RATES ─────────────

export const getClientModels = asyncHandler(async (req: Request, res: Response) => {
  const clientId = req.params.clientId || req.params.id || (req.query.clientId as string);
  if (!clientId) throw new ApiError(400, 'clientId is required');

  const models = await prisma.fashionClientModel.findMany({
    where: { clientId },
    include: {
      model: {
        select: {
          id: true,
          name: true,
          gender: true,
          phone: true,
          email: true,
          agency: true,
          instagram: true,
          height: true,
          measurements: true,
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });

  res.json({ success: true, data: models });
});

export const syncClientModels = asyncHandler(async (req: Request, res: Response) => {
  const clientId = req.params.clientId || req.params.id || req.body.clientId;
  const { models } = req.body;
  if (!clientId) throw new ApiError(400, 'clientId is required');
  if (!Array.isArray(models)) throw new ApiError(400, 'models must be an array');

  await prisma.$transaction([
    prisma.fashionClientModel.deleteMany({ where: { clientId } }),
    prisma.fashionClientModel.createMany({
      data: models.map((m: any) => ({
        clientId,
        modelId: m.modelId,
        defaultRate: Number(m.defaultRate) || 0,
        notes: m.notes || null,
      })),
    }),
  ]);

  const updated = await prisma.fashionClientModel.findMany({
    where: { clientId },
    include: {
      model: {
        select: {
          id: true,
          name: true,
          gender: true,
          phone: true,
          email: true,
          agency: true,
          instagram: true,
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });

  res.json({ success: true, data: updated });
});

// ─── LEGACY (kept for backward compat, not surfaced in UI) ──

export const getGarments = asyncHandler(async (req: Request, res: Response) => {
  const garments = await prisma.garment.findMany({ orderBy: { createdAt: 'desc' } });
  res.json({ success: true, data: garments });
});

export const createGarment = asyncHandler(async (req: Request, res: Response) => {
  const { name, code, brand, category, size, color, condition, status, shootReference, notes } = req.body;
  if (!name) throw new ApiError(400, 'Garment name is required');
  const garmentCode = code || `GAR-${String(Date.now()).slice(-6)}`;
  const garment = await prisma.garment.create({
    data: { code: garmentCode, name, brand, category, size, color, condition: condition || 'EXCELLENT', status: status || 'AVAILABLE', shootReference, notes },
  });
  res.status(201).json({ success: true, data: garment });
});

export const updateGarment = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const data = { ...req.body };
  delete data.id; delete data.createdAt; delete data.updatedAt;
  const garment = await prisma.garment.update({ where: { id }, data });
  res.json({ success: true, data: garment });
});

export const deleteGarment = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  await prisma.garment.delete({ where: { id } });
  res.json({ success: true, message: 'Garment deleted' });
});

export const getBookings = asyncHandler(async (req: Request, res: Response) => {
  const bookings = await prisma.studioBooking.findMany({
    include: { project: true, customer: true },
    orderBy: { date: 'asc' },
  });
  // Older versions silently submitted the first project alongside the chosen renter.
  const data = bookings.map(b => b.customerId && b.project && b.project.customerId !== b.customerId
    ? { ...b, projectId: null, project: null } : b);
  res.json({ success: true, data });
});

async function bookingLinks(body: { customerId?: string; projectId?: string }, current?: { customerId: string | null; projectId: string | null }) {
  const customerId = body.customerId === undefined ? current?.customerId ?? null : body.customerId || null;
  const projectId = body.projectId === undefined ? current?.projectId ?? null : body.projectId || null;
  if (!projectId || (body.customerId !== undefined && !customerId)) return { customerId, projectId: null };
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { customerId: true } });
  // Old open tabs submit a hidden first project. The chosen renter takes precedence
  // over a stale or unrelated shoot on both create and edit.
  if (body.customerId !== undefined && project?.customerId !== customerId) return { customerId, projectId: null };
  if (!project) throw ApiError.badRequest('Linked shoot not found');
  if (customerId && project.customerId !== customerId) {
    if (body.projectId === undefined) return { customerId, projectId: null };
    throw ApiError.badRequest('This shoot belongs to a different rental client.');
  }
  return { customerId, projectId };
}

export const createBooking = asyncHandler(async (req: Request, res: Response) => {
  const { studioBay, bayName, date, startTime, endTime, bookedBy, purpose, cost, totalAmount, notes, status } = req.body;
  const finalBay = studioBay || bayName;
  const finalCost = cost || totalAmount;
  if (!finalBay || !date) throw new ApiError(400, 'Studio bay and date are required');
  const links = await bookingLinks(req.body);
  // A cancellation can leave a gap, so count + 1 may already be in use.
  let next = await prisma.studioBooking.count() + 1;
  let bookingNumber = `BK-${String(next).padStart(4, '0')}`;
  while (await prisma.studioBooking.findUnique({ where: { bookingNumber }, select: { id: true } })) {
    bookingNumber = `BK-${String(++next).padStart(4, '0')}`;
  }
  const booking = await prisma.studioBooking.create({
    data: { bookingNumber, studioBay: finalBay, date: new Date(date), startTime, endTime, ...links, bookedBy, purpose, cost: finalCost ? Number(finalCost) : null, notes, status },
    include: { project: true, customer: true },
  });
  res.status(201).json({ success: true, data: booking });
});

export const updateBooking = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  const current = await prisma.studioBooking.findUnique({ where: { id }, select: { customerId: true, projectId: true } });
  if (!current) throw ApiError.notFound('Booking not found');
  const data: any = { ...req.body, ...await bookingLinks(req.body, current) };
  if (data.date) data.date = new Date(data.date);
  if (data.cost !== undefined) data.cost = data.cost ? Number(data.cost) : null;
  delete data.id; delete data.createdAt; delete data.updatedAt;
  delete data.bookingNumber; delete data.project; delete data.customer;
  const booking = await prisma.studioBooking.update({ where: { id, ...current }, data, include: { project: true, customer: true } });
  res.json({ success: true, data: booking });
});

export const deleteBooking = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.params;
  await prisma.studioBooking.delete({ where: { id } });
  res.json({ success: true, message: 'Studio booking deleted' });
});
