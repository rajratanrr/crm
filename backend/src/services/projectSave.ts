import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { ApiError } from '../utils/ApiError';
import { generateContractNumber, generateEventCode, generateProjectNumber } from '../utils/generateCode';
import { money, nonNegativeMoney, projectFinancials, receivedAmount, resolveProjectBilling } from '../utils/projectFinance';
import { requirementsSchema, timeSchema } from '../validators/event.validator';

const weddingDetailsSchema = z.object({
  clientPhone: z.string().regex(/^\d{10}$/, 'Client phone must contain 10 digits'),
  clientName: z.string().trim().min(1).max(150).optional(),
  schedules: z.array(z.object({
    id: z.string().optional(),
    name: z.string().trim().min(1).max(200),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    startTime: timeSchema,
    endTime: timeSchema,
    venue: z.string().max(250).optional(),
    requirements: requirementsSchema.default([]),
  })),
  deliverables: z.array(z.object({
    id: z.string().optional(),
    name: z.string().trim().min(1),
    dueDate: z.string().optional().nullable(),
  })),
  removedEventIds: z.array(z.string().uuid()).default([]),
  removedDeliverableIds: z.array(z.string().uuid()).default([]),
});

const projectInclude = {
  customer: true,
  payments: true,
  contracts: true,
  events: { include: { assignments: { include: { employee: true } } } },
  deliverables: true,
  modelAssignments: { include: { model: true } },
} satisfies Prisma.ProjectInclude;

function dateValue(value: unknown, field: string): Date | null {
  if (value === undefined || value === null || value === '') return null;
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) throw ApiError.badRequest(`Invalid ${field}`);
  return date;
}

async function saveWeddingDetails(tx: Prisma.TransactionClient, project: any, input: unknown) {
  const parsed = weddingDetailsSchema.safeParse(input);
  if (!parsed.success) throw ApiError.badRequest(parsed.error.issues.map(i => i.message).join('; '));
  const details = parsed.data;
  await tx.customer.update({
    where: { id: project.customerId },
    data: { phone: details.clientPhone, ...(details.clientName ? { fullName: details.clientName } : {}) },
  });
  const existingEvents = await tx.event.findMany({ where: { projectId: project.id }, select: { id: true } });
  const eventIds = new Set(existingEvents.map(e => e.id));
  const keepEvents: string[] = [];
  for (const schedule of details.schedules) {
    const data = {
      eventName: schedule.name,
      startDate: dateValue(schedule.date, 'shoot date')!,
      startTime: schedule.startTime || null,
      endTime: schedule.endTime || null,
      venue: schedule.venue || null,
      requirements: schedule.requirements,
    };
    const event = schedule.id && eventIds.has(schedule.id)
      ? await tx.event.update({ where: { id: schedule.id }, data })
      : await tx.event.create({ data: { ...data, eventCode: await generateEventCode(tx), eventType: 'WEDDING', projectId: project.id, customerId: project.customerId } });
    keepEvents.push(event.id);
    // Requirements describe staffing needs. Existing named crew assignments are preserved.
  }
  // Delete only explicitly removed records, preserving work added by another employee.
  const removed = details.removedEventIds.filter(id => eventIds.has(id) && !keepEvents.includes(id));
  if (removed.length) {
    const linkedContracts = await tx.contract.count({ where: { eventId: { in: removed } } });
    if (linkedContracts) throw ApiError.badRequest('A removed shoot has a contract. Keep it or unlink its contract first.');
    await tx.eventAssignment.deleteMany({ where: { eventId: { in: removed } } });
    await tx.task.updateMany({ where: { eventId: { in: removed } }, data: { eventId: null } });
    await tx.deliverable.updateMany({ where: { eventId: { in: removed } }, data: { eventId: null } });
    await tx.event.deleteMany({ where: { id: { in: removed } } });
  }
  const existingDeliverables = await tx.deliverable.findMany({ where: { projectId: project.id } });
  const keepDeliverables: string[] = [];
  for (const item of details.deliverables) {
    const existing = existingDeliverables.find(d => d.id === item.id);
    // Retain assignment annotations while editing the deliverable's visible name.
    const assignments = existing?.notes?.match(/\[Assigned:[^\]]+\]/gi) || [];
    const name = item.name.replace(/\[Assigned:[^\]]+\]/gi, '').trim();
    const data = { notes: [name, ...assignments].join(' '), dueDate: dateValue(item.dueDate, 'delivery date') };
    const deliverable = existing
      ? await tx.deliverable.update({ where: { id: existing.id }, data })
      : await tx.deliverable.create({ data: { ...data, projectId: project.id, domain: 'WEDDING', type: 'EDITED_PHOTOS' } });
    keepDeliverables.push(deliverable.id);
  }
  await tx.deliverable.deleteMany({ where: { projectId: project.id, id: { in: details.removedDeliverableIds.filter(id => !keepDeliverables.includes(id)) } } });
}

export async function saveProject(input: any, id?: string) {
  return prisma.$transaction(async tx => {
    const existing = id ? await tx.project.findUnique({ where: { id } }) : null;
    if (id && !existing) throw ApiError.notFound('Project not found');
    const isFashion = (input.projectType ?? existing?.projectType) === 'FASHION';
    const data: any = {};
    const textFields = ['name', 'customerId', 'venue', 'city', 'functions', 'brand', 'shootType', 'productType', 'studioLocation', 'driveLink', 'creativeTeam', 'modelsInfo', 'garmentsInfo', 'notes'];
    for (const field of textFields) if (input[field] !== undefined) data[field] = input[field] || null;
    if (!(data.name ?? existing?.name) || !(data.customerId ?? existing?.customerId)) {
      throw ApiError.badRequest('Project name and customer are required');
    }
    if (input.projectType !== undefined) {
      if (!['WEDDING', 'FASHION'].includes(input.projectType)) throw ApiError.badRequest('Invalid project type');
      data.projectType = input.projectType;
    }
    if (input.status !== undefined) {
      data.status = input.status === 'BOOKING' ? 'CONFIRMED' : input.status;
      if (!['PLANNING', 'CONFIRMED', 'IN_PROGRESS', 'EDITING', 'COMPLETED', 'CANCELLED'].includes(data.status)) throw ApiError.badRequest('Invalid project status');
    }
    for (const field of ['startDate', 'endDate', 'weddingDate', 'shootDate', 'clothInDate', 'clothOutDate']) {
      if (input[field] !== undefined) data[field] = dateValue(input[field], field);
    }
    for (const field of ['baseBudget', 'studioAmount']) {
      if (input[field] !== undefined) data[field] = nonNegativeMoney(input[field], field);
    }
    if (input.quantity !== undefined || input.garmentCount !== undefined) {
      data.quantity = Number(input.quantity ?? input.garmentCount);
      if (!Number.isInteger(data.quantity) || data.quantity < 0) throw ApiError.badRequest('Quantity must be a non-negative integer');
    }
    const billing = resolveProjectBilling(input, existing || undefined);
    data.budget = billing.budget;
    data.applyGst = billing.applyGst;
    const project = existing
      ? await tx.project.update({ where: { id }, data })
      : await tx.project.create({ data: { ...data, projectNumber: await generateProjectNumber(isFashion, tx), projectType: isFashion ? 'FASHION' : 'WEDDING', startDate: data.startDate ?? data.shootDate ?? new Date() } });

    const billingChanged = !existing || ['budget', 'contractAmount', 'contractSubtotal', 'applyGst'].some(key => input[key] !== undefined);
    let contract = await tx.contract.findFirst({ where: { projectId: project.id, status: { not: 'CANCELLED' } }, orderBy: { createdAt: 'asc' } });
    const pkg = !existing && input.packageId ? await tx.package.findUnique({ where: { id: input.packageId }, include: { services: true } }) : null;
    if (billingChanged && (contract || billing.budget > 0)) {
      const amounts = { subtotal: billing.contractSubtotal, tax: billing.taxAmount, discount: 0, finalAmount: billing.budget };
      if (contract) {
        contract = await tx.contract.update({ where: { id: contract.id }, data: amounts });
        await tx.invoice.updateMany({ where: { contractId: contract.id, status: { not: 'CANCELLED' } }, data: { subtotal: amounts.subtotal, tax: amounts.tax, discount: 0, total: amounts.finalAmount } });
      } else {
        contract = await tx.contract.create({ data: {
          ...amounts, contractNumber: await generateContractNumber(tx), customerId: project.customerId, projectId: project.id,
          packageId: pkg?.id, contractDate: project.startDate ?? new Date(), status: 'SIGNED',
          termsAndConditions: `Service agreement for ${project.name} (${project.projectType})`,
        } });
        if (pkg?.services.length) {
          let allocated = 0;
          for (const [index, service] of pkg.services.entries()) {
            const totalPrice = index === pkg.services.length - 1 ? money(amounts.subtotal - allocated) : money(amounts.subtotal / pkg.services.length);
            allocated += totalPrice;
            await tx.contractItem.create({ data: { contractId: contract.id, serviceName: service.serviceName, description: service.description, quantity: service.quantity || 1, unitPrice: money(totalPrice / (service.quantity || 1)), totalPrice } });
            if (!isFashion && !input.weddingDetails) {
              const name = service.serviceName.toUpperCase();
              const type = /CINEMAT|FILM/.test(name) ? 'CINEMATIC_FILM' : /TEASER|TRAILER/.test(name) ? 'TEASER' : /FULL|CEREMONY/.test(name) ? 'FULL_WEDDING_VIDEO' : /HIGHLIGHT/.test(name) ? 'HIGHLIGHT_VIDEO' : /ALBUM|PHOTOBOOK/.test(name) ? 'ALBUM' : /RAW/.test(name) ? 'RAW_PHOTOS' : 'EDITED_PHOTOS';
              await tx.deliverable.create({ data: { projectId: project.id, contractId: contract.id, domain: 'WEDDING', type, quantity: service.quantity || 1, notes: service.serviceName } });
            }
          }
        }
      }
    }

    if (isFashion && (Array.isArray(input.modelAssignments) || !existing)) {
      const models = input.modelAssignments ?? (await tx.fashionClientModel.findMany({ where: { clientId: project.customerId } })).map(m => ({ ...m, modelRate: m.defaultRate }));
      if (new Set(models.map((m: any) => m.modelId)).size !== models.length) throw ApiError.badRequest('Each model can only be assigned once');
      const ids = models.map((m: any) => m.modelId);
      await tx.fashionProjectModel.deleteMany({ where: { projectId: project.id, modelId: { notIn: ids } } });
      for (const model of models) {
        const assigned = await tx.fashionProjectModel.findFirst({ where: { projectId: project.id, modelId: model.modelId } });
        const values = { clientId: project.customerId, modelRate: nonNegativeMoney(model.modelRate, 'Model rate'), notes: model.notes || null };
        if (assigned) await tx.fashionProjectModel.update({ where: { id: assigned.id }, data: values });
        else await tx.fashionProjectModel.create({ data: { ...values, projectId: project.id, modelId: model.modelId } });
      }
    }
    if (input.weddingDetails !== undefined) {
      if (isFashion) throw ApiError.badRequest('Wedding details require a wedding project');
      await saveWeddingDetails(tx, project, input.weddingDetails);
    }
    const advance = nonNegativeMoney(input.advanceAmount ?? input.advance ?? 0, 'Advance');
    if (advance > 0) {
      const paid = receivedAmount(await tx.payment.findMany({ where: { projectId: project.id } }));
      if (money(paid + advance) > billing.budget) throw ApiError.badRequest('Advance exceeds the remaining project balance');
      await tx.payment.create({ data: { projectId: project.id, contractId: contract?.id, customerId: project.customerId, domain: isFashion ? 'FASHION' : 'WEDDING', amount: advance, paymentMethod: input.paymentMethod || 'UPI', paymentType: 'ADVANCE', paymentStatus: 'ADVANCE', paymentDate: new Date(), notes: input.advanceNotes || 'Advance received on project booking' } });
    }
    const saved = await tx.project.findUniqueOrThrow({ where: { id: project.id }, include: projectInclude });
    return { ...saved, ...projectFinancials(saved) };
  }, { maxWait: 10000, timeout: 30000 });
}
