import { DB } from './security';
import { Access, Domain, Section, scope, all, check, activeAssignment, denied } from './policy';
import { businessDate, receivedPaise, rupees } from '../lib/finance';

const day = (value: Date) => value.toISOString().slice(0, 10);
export const cutoff = (date: Date) => new Date(day(date) + 'T18:00:00+05:30');
export function currentRequest(item: any, event: any, domain: Domain, now = new Date()) {
  return (
    item &&
    item.customerId === event.customerId &&
    item.domain === domain &&
    day(item.shootDate) === day(event.startDate) &&
    item.expiresAt > now &&
    !['CANCELLED', 'COMPLETED'].includes(event.status)
  );
}

export async function records(tx: DB, who: Access, d: Domain, k: Section, exporting = false) {
  check(who, d, k, exporting ? 'x' : 'v');
  const where = await scope(tx, who, d, k);
  const name = { select: { name: true } } as const;
  const client = { select: { fullName: true } } as const;
  const assigned = activeAssignment(who.employeeId);
  switch (k) {
    case 'project':
      return tx.project.findMany({
        where,
        select: { id: true, name: true, status: true, functions: true, shootType: true },
        orderBy: { name: 'asc' },
      });
    case 'events': {
      const events = await tx.event.findMany({
        where,
        orderBy: { startDate: 'asc' },
        select: {
          id: true,
          eventName: true,
          startDate: true,
          startTime: true,
          endTime: true,
          venue: true,
          city: true,
          status: true,
          project: name,
          specialRequirements: true,
          customerId: true,
          customer: client,
          assignments: {
            where: { ...assigned, status: { in: ['ASSIGNED', 'CONFIRMED'] } },
            select: {
              id: true,
              phoneRequests: { where: { userId: who.userId }, orderBy: { createdAt: 'desc' }, take: 1 },
            },
          },
        },
      });
      const now = new Date();
      const granted = (event: (typeof events)[number]) => {
        const item = event.assignments[0]?.phoneRequests[0];
        if (currentRequest(item, event, d, now)) return item;
      };
      const ids = exporting
        ? []
        : events
            .filter((e) => granted(e)?.status === 'APPROVED' && day(e.startDate) === businessDate())
            .map((e) => e.customerId);
      const phones = new Map(
        (ids.length
          ? await tx.customer.findMany({ where: { id: { in: ids } }, select: { id: true, phone: true } })
          : []
        ).map((c) => [c.id, c.phone])
      );
      return events.map(({ customer, project, ...event }) => {
        const { assignments, customerId, ...row } = event;
        const request = granted({ ...event, customer, project });
        const eligible =
          !exporting &&
          assignments.length &&
          cutoff(event.startDate) > now &&
          !['CANCELLED', 'COMPLETED'].includes(event.status);
        const phone =
          eligible && request?.status === 'APPROVED' && day(event.startDate) === businessDate()
            ? phones.get(customerId)
            : undefined;
        return {
          id: row.id,
          project: project?.name || customer.fullName,
          ...row,
          ...(eligible
            ? {
                requestStatus: request?.status || 'REQUEST',
                ...(phone ? { phone, expiresAt: request.expiresAt } : {}),
              }
            : {}),
        };
      });
    }
    case 'crew': {
      const rows = await tx.event.findMany({
        where,
        orderBy: { startDate: 'asc' },
        select: {
          id: true,
          eventName: true,
          startDate: true,
          startTime: true,
          venue: true,
          status: true,
          project: name,
          assignments: {
            where: all(who, d, k) ? { status: { not: 'CANCELLED' } } : assigned,
            select: { id: true, role: true, employee: name },
          },
        },
      });
      return rows.map(({ assignments, project, ...r }) => ({
        ...r,
        project: project?.name,
        crew: assignments.map((a) => a.employee.name + ' · ' + (a.role || 'Crew')).join(', '),
        ...(who.rules[d].crew.includes('s') && !exporting
          ? { bookings: assignments.map((a) => ({ id: a.id, name: a.employee.name })) }
          : {}),
      }));
    }
    case 'tasks':
    case 'manage': {
      const rows = await tx.task.findMany({
        where,
        orderBy: { dueDate: 'asc' },
        select: {
          id: true,
          title: true,
          status: true,
          description: true,
          priority: true,
          dueDate: true,
          assignedEmployee: name,
          project: name,
        },
      });
      return rows.map(({ assignedEmployee, project, ...row }) => ({
        ...row,
        project: project?.name,
        assignedTo: assignedEmployee?.name,
      }));
    }
    case 'delivery': {
      const rows = await tx.deliverable.findMany({
        where,
        orderBy: { dueDate: 'asc' },
        select: { id: true, type: true, status: true, dueDate: true, deliveryLink: true, project: name },
      });
      const staff = who.rules[d].delivery.includes('s')
        ? await tx.workLink.findMany({
            where: { domain: d, section: k, recordId: { in: rows.map((r) => r.id) } },
            select: { recordId: true, employee: name },
          })
        : [];
      return rows.map(({ project, ...row }) => ({
        ...row,
        project: project?.name,
        ...(who.rules[d].delivery.includes('s')
          ? {
              editors: staff
                .filter((s) => s.recordId === row.id)
                .map((s) => s.employee.name)
                .join(', '),
            }
          : {}),
      }));
    }
    case 'clients':
      return tx.customer.findMany({
        where,
        select: { id: true, fullName: true, companyName: true, city: true },
        orderBy: { fullName: 'asc' },
      });
    case 'contact': {
      const clients = await tx.customer.findMany({
        where,
        select: { id: true, fullName: true, phone: true, email: true },
      });
      const leads = await tx.lead.findMany({
        where: { clientType: d, ...(!all(who, d, k) && { assignedTo: who.userId }) },
        select: { id: true, name: true, phone: true, email: true },
      });
      return [...clients, ...leads.map(({ name, ...row }) => ({ ...row, fullName: name }))];
    }
    case 'leads': {
      const rows = await tx.lead.findMany({
        where,
        select: { id: true, name: true, status: true, estimatedDate: true, source: true, assignedUser: name },
      });
      return rows.map(({ assignedUser, ...row }) => ({ ...row, assignedTo: assignedUser?.name }));
    }
    case 'models':
      return tx.model.findMany({ where, select: { id: true, name: true, agency: true, status: true } });
    case 'staff':
      return tx.employee.findMany({
        where,
        select: { id: true, name: true, role: true, specialization: true },
      });
    case 'attendance': {
      const rows = await tx.attendance.findMany({
        where,
        orderBy: { date: 'desc' },
        select: { id: true, employee: name, date: true, status: true },
      });
      return rows.map(({ employee, ...row }) => ({ employee: employee.name, ...row }));
    }
    case 'packages':
      return tx.package.findMany({
        where,
        select: { id: true, name: true, description: true, basePrice: true },
      });
    case 'pay': {
      const rows = await tx.payment.findMany({
        where,
        orderBy: { paymentDate: 'desc' },
        select: {
          id: true,
          customer: client,
          project: name,
          amount: true,
          paymentMethod: true,
          paymentDate: true,
          paymentStatus: true,
          paymentType: true,
        },
      });
      return rows.map(({ customer, project, ...row }) => ({
        client: customer.fullName,
        project: project?.name,
        ...row,
      }));
    }
    case 'invoices': {
      const rows = await tx.invoice.findMany({
        where,
        select: {
          id: true,
          customer: client,
          invoiceNumber: true,
          status: true,
          subtotal: true,
          discount: true,
          tax: true,
          total: true,
          issueDate: true,
        },
      });
      return rows.map(({ customer, ...row }) => ({ client: customer.fullName, ...row }));
    }
    case 'expenses':
      return tx.expense.findMany({
        where,
        orderBy: { expenseDate: 'desc' },
        select: {
          id: true,
          category: true,
          amount: true,
          expenseDate: true,
          paymentMethod: true,
          vendor: true,
        },
      });
    case 'reports': {
      const rows = await tx.payment.findMany({
        where,
        select: { amount: true, paymentStatus: true, paymentType: true, paymentDate: true },
      });
      const months = new Map<string, typeof rows>();
      for (const p of rows) {
        const m = day(p.paymentDate).slice(0, 7);
        if (!months.has(m)) months.set(m, []);
        months.get(m).push(p);
      }
      return [...months]
        .sort(([a], [b]) => b.localeCompare(a))
        .map(([month, list]) => ({ id: month, month, netReceipts: rupees(receivedPaise(list)) }));
    }
    default:
      throw denied();
  }
}
