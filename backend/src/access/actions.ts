import {
  AttendanceStatus,
  DeliverableType,
  EmployeeRole,
  LeadStatus,
  PaymentMethod,
  TaskPriority,
  TaskStatus,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { billTotal, money } from '../lib/finance';
import { savePayment } from '../controllers/payment.controller';
import {
  generateCustomerCode,
  generateEventCode,
  generateInvoiceNumber,
  generateLeadNumber,
  generateProjectNumber,
} from '../utils/generateCode';
import {
  Access,
  Domain,
  Section,
  scope,
  all,
  check,
  linkable,
  parse,
  denied,
  contractDomain,
  assignedProjects,
  assignedParents,
  projectWorkFilter,
  models,
} from './policy';
import { DB, Identity, log } from './security';
import { ApiError } from '../utils/ApiError';
import { assignmentRole } from '../validators/event.validator';

type Choice = { id: string; name: string };
type Input = { key: string; label: string; type: string; options?: Choice[]; optional?: boolean };
const select = (key: string, label: string, options: Choice[]): Input => ({
  key,
  label,
  type: 'select',
  options,
});
const choices = (key: string, label: string, values: string[]) =>
  select(
    key,
    label,
    values.map((id) => ({ id, name: id.replace(/_/g, ' ') }))
  );
const field = (key: string, label: string, type = 'text', optional = false): Input => ({
  key,
  label,
  type,
  optional,
});
const date = (key: string, label: string) => field(key, label, 'date');
const amount = (key = 'amount', label = 'Amount (₹)') => field(key, label, 'number');
const status = (values: string[]) => choices('status', 'Status', values);
const method = choices('paymentMethod', 'Payment method', Object.values(PaymentMethod));
const phone = field('phone', 'Phone', 'tel');
const title = field('name', 'Name');
const description = field('description', 'Brief', 'text', true);
const optional = (key: string, label: string) => field(key, label, 'text', true);
const paymentFields = [amount(), method, date('paymentDate', 'Receipt date')];
const deliveryStatus = status(['PENDING', 'IN_PRODUCTION', 'READY']);
const taskStatus = status(Object.values(TaskStatus));
const byName = { name: 'asc' as const };

async function choicesFor(tx: DB, who: Access, d: Domain, k: Section, a: string) {
  const people = async () =>
    tx.employee.findMany({
      where: { isActive: true, domain: d },
      select: { id: true, name: true },
      orderBy: byName,
    });
  const projects = async () => {
    check(who, d, 'project', 'v');
    return tx.project.findMany({
      where: await assignedProjects(tx, who, d),
      select: { id: true, name: true, projectNumber: true },
      orderBy: byName,
    });
  };
  const projectField = async () =>
    select(
      'projectId',
      'Assigned project',
      (await projects()).map((p) => ({ id: p.id, name: p.name + ' · ' + p.projectNumber }))
    );
  if (a === 's') {
    if (k === 'leads') {
      const users = await tx.user.findMany({
        where: {
          isActive: true,
          role: { not: 'OWNER' },
          accessProfile: { employee: { isActive: true, domain: d } },
        },
        select: { id: true, name: true },
        orderBy: byName,
      });
      return [select('assignedTo', 'Lead owner', users)];
    }
    const assignee = select('employeeId', 'Crew member', await people());
    if (k === 'crew') return [assignee, field('role', 'Assigned role')];
    if (k === 'delivery') return [assignee, choices('operation', 'Assignment', ['ADD', 'REMOVE'])];
    return [assignee];
  }
  const add = a === 'a';
  switch (k) {
    case 'tasks':
      return [taskStatus];
    case 'manage':
      return [
        ...(add ? [await projectField()] : []),
        field('title', 'Task'),
        description,
        date('dueDate', 'Due date'),
        choices('priority', 'Priority', Object.values(TaskPriority)),
      ];
    case 'delivery':
      return add
        ? [
            await projectField(),
            choices('type', 'Type', Object.values(DeliverableType)),
            date('dueDate', 'Due date'),
          ]
        : [deliveryStatus, field('deliveryLink', 'Work link (HTTPS)', 'url', true)];
    case 'project': {
      const fields = [
        title,
        d === 'WEDDING' ? optional('functions', 'Shoot brief') : optional('shootType', 'Shoot type'),
      ];
      if (!add) return fields;
      check(who, d, 'clients', 'v');
      const clients = await tx.customer.findMany({
        where: await scope(tx, who, d, 'clients'),
        select: { id: true, fullName: true },
        orderBy: { fullName: 'asc' },
      });
      return [
        select(
          'customerId',
          'Client',
          clients.map((c) => ({ id: c.id, name: c.fullName }))
        ),
        ...fields,
      ];
    }
    case 'events':
      return [
        ...(add ? [await projectField()] : []),
        field('eventName', 'Event name'),
        date('startDate', 'Date'),
        field('startTime', 'Call time', 'time', true),
        optional('venue', 'Venue'),
        optional('specialRequirements', 'Shoot brief'),
      ];
    case 'staff':
      return [
        title,
        ...(add ? [phone, choices('role', 'Role', Object.values(EmployeeRole))] : []),
        optional('specialization', 'Specialization'),
      ];
    case 'leads':
      return [
        title,
        ...(add ? [phone] : []),
        status(Object.values(LeadStatus)),
        optional('source', 'Source'),
        field('estimatedDate', 'Estimated date', 'date', true),
      ];
    case 'clients':
      return [
        field('fullName', 'Full name'),
        ...(add ? [phone] : []),
        optional('companyName', 'Company'),
        optional('city', 'City'),
      ];
    case 'attendance':
      return [
        ...(add
          ? [
              select(
                'employeeId',
                'Employee',
                (await people()).filter((e) => all(who, d, k) || e.id === who.employeeId)
              ),
              date('date', 'Date'),
            ]
          : []),
        status(Object.values(AttendanceStatus)),
      ];
    case 'models':
      return [title, optional('agency', 'Agency')];
    case 'packages':
      return [title, amount('basePrice', 'Price (₹)'), description];
    case 'pay': {
      if (!add) return paymentFields;
      const rows = await tx.project.findMany({
        where: await assignedProjects(tx, who, d),
        select: { id: true, name: true, projectNumber: true },
        orderBy: byName,
      });
      return [
        select(
          'projectId',
          'Booking',
          rows.map((p) => ({ id: p.id, name: p.projectNumber + ' · ' + p.name }))
        ),
        ...paymentFields,
      ];
    }
    case 'invoices': {
      const fields = [
        amount('subtotal', 'Subtotal (₹)'),
        amount('discount', 'Discount (₹)'),
        amount('tax', 'Tax (₹)'),
        date('issueDate', 'Issue date'),
      ];
      if (!add) return fields;
      const contracts = await tx.contract.findMany({
        where: {
          ...contractDomain(d),
          status: { not: 'CANCELLED' },
          ...(await assignedParents(tx, who, d)).contract,
          ...(!all(who, d, k) && { projectId: { not: null } }),
        },
        select: { id: true, contractNumber: true, customer: { select: { fullName: true } } },
      });
      return [
        select(
          'contractId',
          'Agreement',
          contracts.map((c) => ({ id: c.id, name: c.contractNumber + ' · ' + c.customer.fullName }))
        ),
        ...fields,
      ];
    }
    case 'expenses':
      return [
        field('category', 'Category'),
        amount(),
        date('expenseDate', 'Expense date'),
        method,
        optional('vendor', 'Vendor'),
      ];
    default:
      throw denied();
  }
}

export async function fieldsFor(tx: DB, who: Access, d: Domain, k: Section, a: string) {
  check(who, d, k, a);
  if (!['a', 's', 'e'].includes(a)) throw denied();
  return choicesFor(tx, who, d, k, a);
}

function validateFields(fields: Input[], value: unknown) {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const f of fields) {
    let type: z.ZodTypeAny = z
      .string()
      .trim()
      .min(1)
      .max(f.key === 'role' ? 1000 : 100);
    if (f.type === 'select')
      type = z.string().refine((v) => f.options.some((o) => o.id === v), 'Choose an available record');
    if (f.type === 'number')
      type = z.union([z.string().min(1), z.number()]).transform((n) => money(n, f.label, f.key === 'amount'));
    if (f.type === 'tel') type = z.string().regex(/^[+()\d -]{7,20}$/);
    if (f.type === 'url') type = z.string().max(1500).url().startsWith('https://');
    if (f.type === 'time') type = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
    if (f.type === 'date')
      type = z
        .string()
        .date()
        .transform((v) => new Date(v));
    shape[f.key] = f.optional ? type.optional() : type;
  }
  return parse(z.object(shape).strict(), value);
}

export async function link(
  tx: DB,
  d: Domain,
  k: Section,
  recordId: string,
  employeeId: string,
  remove = false
) {
  if (!linkable.includes(k)) throw denied();
  const where = { employeeId, domain: d, section: k, recordId };
  if (remove) return tx.workLink.deleteMany({ where });
  await tx.workLink.upsert({
    where: { employeeId_domain_section_recordId: where },
    create: where,
    update: {},
  });
}

export async function modify(
  tx: DB,
  who: Access,
  actor: Identity,
  d: Domain,
  k: Section,
  a: string,
  id: string,
  values: unknown
) {
  check(who, d, k, a);
  const model = tx[models[k]];
  if (!model) throw denied();
  // Validate against current assignments inside the write transaction, even
  // if the employee opened the form while they still had access.
  const old = id
    ? await model.findFirst({
        where: { id, AND: [await scope(tx, who, d, k), (await projectWorkFilter(tx, who, d, k)) ?? {}] },
      })
    : null;
  if ((a === 'a') !== !id || (id && !old)) throw denied();
  if (k === 'crew' && a === 's' && values && typeof values === 'object' && 'bookingId' in values) {
    if (old.status === 'CANCELLED') throw denied();
    const { bookingId, previousRole, role } = parse(
      z.object({ bookingId: z.string().min(1), previousRole: z.string().nullable(), role: assignmentRole }).strict(),
      values
    );
    const updated = await tx.eventAssignment.updateMany({
      where: {
        id: bookingId, eventId: id, role: previousRole, status: { not: 'CANCELLED' },
        employee: { isActive: true, domain: d },
        ...(!all(who, d, k) && { employeeId: who.employeeId }),
      },
      data: { role },
    });
    if (!updated.count) throw denied();
    return log(tx, actor, k, 'Updated booking roles', { id, d, assignmentId: bookingId });
  }
  if (k === 'crew' && a === 's' && values && typeof values === 'object' && 'remove' in values) {
    const { remove } = parse(z.object({ remove: z.string().min(1) }).strict(), values);
    const removed = await tx.eventAssignment.deleteMany({
      where: { id: remove, eventId: id, ...(!all(who, d, k) && { employeeId: who.employeeId }) },
    });
    if (!removed.count) throw denied();
    return log(tx, actor, k, 'Removed booking', { id, d, assignmentId: remove });
  }
  const inputs = await fieldsFor(tx, who, d, k, a);
  const data = validateFields(inputs, values);
  if (a === 's') {
    if (k === 'crew') {
      if (old.status === 'CANCELLED') throw denied();
      await tx.eventAssignment.create({
        data: { eventId: id, employeeId: data.employeeId, role: data.role },
      });
    } else if (k === 'delivery') {
      await link(tx, d, k, id, data.employeeId, data.operation === 'REMOVE');
    } else if (k === 'manage' || k === 'leads') {
      await model.update({
        where: { id },
        data: { assignedTo: k === 'manage' ? data.employeeId : data.assignedTo },
      });
    } else throw denied();
  } else {
    if (k === 'delivery' && old?.status === 'DELIVERED') throw denied();
    if (k === 'invoices' && old && old.status !== 'DRAFT') throw denied();
    if (k === 'events' && old?.endDate && data.startDate > old.endDate)
      throw ApiError.badRequest('Start must precede the end date.');
    if (k === 'invoices') data.total = billTotal(data.subtotal, data.discount, data.tax);
    if (k === 'pay') {
      if (old && (old.paymentStatus !== 'PENDING' || old.paymentType === 'REFUND')) throw denied();
      const project = !old
        ? await tx.project.findUniqueOrThrow({ where: { id: data.projectId }, select: { customerId: true } })
        : null;
      const payment = await savePayment(
        tx,
        {
          ...data,
          domain: d,
          ...(!old && { customerId: project.customerId, paymentType: 'INSTALLMENT', paymentStatus: 'DONE' }),
        },
        id
      );
      if (payment.domain !== d) throw denied();
      id = payment.id;
    } else if (!old) {
      if (k === 'clients')
        Object.assign(data, { customerCode: await generateCustomerCode(tx), clientType: d });
      if (k === 'leads')
        Object.assign(data, {
          leadNumber: await generateLeadNumber(tx),
          clientType: d,
          assignedTo: who.userId,
        });
      if (k === 'project')
        Object.assign(data, {
          projectNumber: await generateProjectNumber(d === 'FASHION', tx),
          projectType: d,
        });
      if (k === 'events') {
        const project = await tx.project.findUniqueOrThrow({
          where: { id: data.projectId },
          select: { customerId: true },
        });
        Object.assign(data, {
          customerId: project.customerId,
          eventCode: await generateEventCode(tx),
          eventType: d,
        });
      }
      if (k === 'manage') data.assignedTo = who.employeeId;
      if (['staff', 'packages', 'expenses', 'delivery'].includes(k)) data.domain = d;
      if (k === 'expenses') data.expenseNumber = 'EXP-' + randomUUID();
      if (k === 'invoices') {
        const contract = await tx.contract.findUniqueOrThrow({
          where: { id: data.contractId },
          select: { customerId: true },
        });
        Object.assign(data, {
          customerId: contract.customerId,
          invoiceNumber: await generateInvoiceNumber(tx),
          status: 'DRAFT',
        });
      }
      const created = await model.create({ data, select: { id: true } });
      id = created.id;
    } else {
      await model.update({ where: { id }, data });
    }
    if (a === 'a' && linkable.includes(k) && (k === 'project' || !all(who, d, k)))
      await link(tx, d, k, id, who.employeeId);
  }
  await log(tx, actor, k, { a: 'Added', e: 'Edited', s: 'Assigned' }[a], {
    id,
    d,
    fields: inputs.map((f) => f.key),
  });
}
