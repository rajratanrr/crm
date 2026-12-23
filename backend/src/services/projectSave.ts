import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { ApiError } from '../utils/ApiError';
import { generateContractNumber, generateEventCode, generateProjectNumber } from '../utils/generateCode';
import { businessDate, money, paise, rupees, receivedPaise, accountSelect, accountBalance } from '../lib/finance';
import { legacyPayments, projectBilling, resolveProjectBilling, withTotals } from '../utils/projectFinance';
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
  contracts: { include: { payments: legacyPayments } },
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
    const existing = id ? await tx.project.findUnique({
      where: { id },
      include: {
        contracts: { where: { status: { not: 'CANCELLED' } } },
        _count: { select: { payments: true } },
      },
    }) : null;
    if (id && !existing) throw ApiError.notFound('Project not found');
    if (existing && (existing._count.payments || existing.contracts.length) &&
        ((input.customerId !== undefined && input.customerId !== existing.customerId) ||
         (input.projectType !== undefined && input.projectType !== existing.projectType))) {
      throw ApiError.badRequest('A project with payments or contracts cannot change client or business');
    }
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
      if (input[field] !== undefined) data[field] = money(input[field] === '' ? 0 : input[field] ?? 0, field);
    }
    if (input.quantity !== undefined || input.garmentCount !== undefined) {
      data.quantity = Number(input.quantity ?? input.garmentCount);
      if (!Number.isInteger(data.quantity) || data.quantity < 0) throw ApiError.badRequest('Quantity must be a non-negative integer');
    }
    const previous = existing && projectBilling(existing);
    const billing = resolveProjectBilling(input, existing);
    const billingChanged = !previous || paise(previous.contractAmount) !== paise(billing.budget) || previous.applyGst !== billing.applyGst;
    if (billingChanged && existing?.contracts.length > 1) {
      throw ApiError.badRequest('Multiple contracts are linked. Edit the agreement directly.');
    }
    if (previous && paise(billing.budget) < paise(previous.contractAmount)) {
      const payments = await tx.payment.findMany({
        where: { OR: [{ projectId: id }, { projectId: null, contract: { projectId: id } }] },
      });
      if (paise(billing.budget) < receivedPaise(payments)) {
        throw ApiError.badRequest('Record the refund before reducing the agreed price below the amount received');
      }
    }
    if (billingChanged || input.contractSubtotal !== undefined || input.applyGst !== undefined) {
      data.budget = billing.budget;
      data.applyGst = billing.applyGst;
    }
    const project = existing
      ? await tx.project.update({ where: { id }, data })
      : await tx.project.create({ data: { ...data, projectNumber: await generateProjectNumber(isFashion, tx), projectType: isFashion ? 'FASHION' : 'WEDDING', startDate: data.startDate ?? data.shootDate ?? new Date() } });

    let contract = existing?.contracts[0];
    const pkg = !existing && input.packageId ? await tx.package.findUnique({ where: { id: input.packageId }, include: { services: true } }) : null;
    if (!existing && input.packageId && !pkg) throw ApiError.badRequest('Package not found');
    if (billingChanged && (contract || billing.budget > 0)) {
      const amounts = { subtotal: billing.contractSubtotal, tax: billing.taxAmount, discount: 0, finalAmount: billing.budget };
      if (contract) {
        if (billing.applyGst || previous?.applyGst) {
          if (paise(contract.discount)) throw ApiError.badRequest('Update the discounted contract directly');
        } else {
          // Preserve manual discounts and taxes when the user changes the gross price.
          amounts.discount = Number(contract.discount);
          amounts.tax = Number(contract.tax);
          amounts.subtotal = rupees(paise(billing.budget) + paise(contract.discount) - paise(contract.tax));
          if (amounts.subtotal < 0) throw ApiError.badRequest('Review the contract tax before lowering the price');
        }
        // Only matching draft invoices follow the quote. Preserve issued and partial invoices.
        await tx.invoice.updateMany({
          where: { contractId: contract.id, status: 'DRAFT', subtotal: contract.subtotal, tax: contract.tax, discount: contract.discount, total: contract.finalAmount },
          data: { subtotal: amounts.subtotal, tax: amounts.tax, discount: amounts.discount, total: amounts.finalAmount },
        });
        contract = await tx.contract.update({ where: { id: contract.id }, data: amounts });
      } else {
        contract = await tx.contract.create({ data: {
          ...amounts, contractNumber: await generateContractNumber(tx), customerId: project.customerId, projectId: project.id,
          packageId: pkg?.id, contractDate: project.startDate ?? new Date(), status: 'SIGNED',
          termsAndConditions: `Service agreement for ${project.name} (${project.projectType})`,
        } });
        if (pkg?.services.length) {
          const subtotal = paise(amounts.subtotal);
          for (const [index, service] of pkg.services.entries()) {
            // Split non-divisible package shares into two prices one paise apart.
            const share = Math.floor(subtotal / pkg.services.length) + Number(index < subtotal % pkg.services.length);
            const quantity = Math.max(1, service.quantity || 1);
            const unit = Math.floor(share / quantity);
            const extra = share % quantity;
            const line = (count: number, price: number) => ({
              contractId: contract.id, serviceName: service.serviceName, description: service.description,
              quantity: count, unitPrice: rupees(price), totalPrice: rupees(price * count),
            });
            await tx.contractItem.createMany({ data: [line(quantity - extra, unit), ...(extra ? [line(extra, unit + 1)] : [])] });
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
      const models = input.modelAssignments ?? (await tx.fashionClientModel.findMany({ where: { clientId: project.customerId } })).map(m => ({ ...m, modelRate: Number(m.defaultRate) }));
      if (new Set(models.map((m: any) => m.modelId)).size !== models.length) throw ApiError.badRequest('Each model can only be assigned once');
      const ids = models.map((m: any) => m.modelId);
      await tx.fashionProjectModel.deleteMany({ where: { projectId: project.id, modelId: { notIn: ids } } });
      for (const model of models) {
        const assigned = await tx.fashionProjectModel.findFirst({ where: { projectId: project.id, modelId: model.modelId } });
        const values = { clientId: project.customerId, modelRate: money(model.modelRate ?? 0, 'Model rate'), notes: model.notes || null };
        if (assigned) await tx.fashionProjectModel.update({ where: { id: assigned.id }, data: values });
        else await tx.fashionProjectModel.create({ data: { ...values, projectId: project.id, modelId: model.modelId } });
      }
    }
    if (input.weddingDetails !== undefined) {
      if (isFashion) throw ApiError.badRequest('Wedding details require a wedding project');
      await saveWeddingDetails(tx, project, input.weddingDetails);
    }
    const advance = money(input.advanceAmount ?? input.advance ?? 0, 'Advance');
    if (advance > 0) {
      if (project.status === 'CANCELLED') throw ApiError.badRequest('Cannot collect against a cancelled booking');
      const account = await tx.customer.findUniqueOrThrow({ where: { id: project.customerId }, select: accountSelect });
      const group = accountBalance(account, project.projectType).byDomain[0];
      const contracts = new Set(account.contracts.filter(c => c.projectId === project.id).map(c => c.id));
      const paid = receivedPaise(group.payments.filter(p => p.projectId === project.id || (!p.projectId && contracts.has(p.contractId))));
      if (paise(advance) > Math.min(paise(billing.budget) - paid, group.due)) {
        throw ApiError.badRequest('Advance exceeds the remaining balance');
      }
      await tx.payment.create({ data: {
        projectId: project.id, contractId: existing?.contracts.length > 1 ? null : contract?.id,
        customerId: project.customerId, domain: project.projectType, amount: advance,
        paymentMethod: input.paymentMethod || 'UPI', paymentType: 'ADVANCE', paymentStatus: 'ADVANCE',
        paymentDate: new Date(businessDate()), notes: input.advanceNotes || 'Advance received on project booking',
      } });
    }
    const saved = await tx.project.findUniqueOrThrow({ where: { id: project.id }, include: projectInclude });
    return withTotals(saved);
  }, { maxWait: 10000, timeout: 30000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
