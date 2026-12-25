import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { ApiError } from '../utils/ApiError';
import { DB, Identity } from './security';

export const domains = ['WEDDING', 'FASHION'] as const;
export type Domain = (typeof domains)[number];
export const domain = z.enum(domains);
export const sections = {
  project: [
    'Project details',
    'vaex',
    'View lists every project in this department. Changes and exports are limited to assigned projects. Add creates a new project assigned to its creator.',
  ],
  events: ['Calendar & shoots', 'vaex', 'Dates, times, event brief and venue.'],
  crew: ['Team Booking', 'vsx', 'View bookings. Assign allows booking crew, editing roles and removing crew.'],
  tasks: ['Task status', 've', 'Update progress only.'],
  manage: ['Task management', 'vaesx', 'Create tasks, change details and assign work.'],
  delivery: ['Deliverables', 'vaesx', 'Work links and progress. Only owners can release files to clients.'],
  leads: ['Leads', 'vaesx', 'Lead details and follow-ups. Contact details need a separate tick.'],
  clients: ['Client records', 'vaex', 'Basic profiles without addresses, phone numbers or emails.'],
  contact: [
    'Client contacts',
    'vx',
    'Phone and email for clients and leads. For one shoot use a temporary request.',
  ],
  packages: ['Packages', 'vaex', 'Approved prices.'],
  models: ['Models', 'vaex', 'Fashion portfolios without private contact details or rates.'],
  staff: ['Crew directory', 'vaex', 'Employee profiles. Only owners manage logins.'],
  attendance: ['Attendance', 'vaex', 'Assigned shows personal attendance only.'],
  pay: ['Payments', 'vaex', 'Record receipts. Only pending entries can be edited.'],
  invoices: ['Invoices', 'vaex', 'Prepare drafts. Issued invoices are read-only.'],
  expenses: ['Expenses', 'vaex', 'Department expenses and vendors.'],
  reports: ['Financial reports', 'vx', 'Receipt totals from the allowed payment records.'],
} as const;
export type Section = keyof typeof sections;
export const keys = Object.keys(sections) as Section[];
// Adding these records requires picking a parent from a permitted list.
// Never silently expand a user's visibility to satisfy a missing dependency.
export const requiredForAdd: Partial<Record<Section, Section>> = {
  project: 'clients',
  events: 'project',
  manage: 'project',
  delivery: 'project',
};
export const preset: Record<string, Record<string, string>> = {
  PHOTOGRAPHER: { project: 'v', events: 'v', crew: 'v', tasks: 've' },
  VIDEOGRAPHER: { project: 'v', events: 'v', crew: 'v', tasks: 've' },
  EDITOR: { project: 'v', tasks: 've', delivery: 've' },
  MANAGER: {
    project: 'vae*',
    events: 'vae*',
    crew: 'vs*',
    tasks: 've*',
    manage: 'vaes*',
    delivery: 'vaes*',
    staff: 'v*',
    attendance: 'v*',
    clients: 'v*',
  },
  SALES: { leads: 'vae', clients: 'vae', contact: 'v', packages: 'v*', tasks: 've' },
  ACCOUNTANT: { clients: 'v*', pay: 'va*', invoices: 'vae*', expenses: 'va*', reports: 'v*' },
};
export type Policy = Record<Domain, Partial<Record<Section, string>>>;
export const empty = (): Policy => ({ WEDDING: {}, FASHION: {} });
export const rules = z
  .object({ WEDDING: z.record(z.string()), FASHION: z.record(z.string()) })
  .strict()
  .superRefine((obj, ctx) => {
    for (const d of domains)
      for (const [k, s] of Object.entries(obj[d])) {
        const parent = keys.includes(k as Section) ? requiredForAdd[k as Section] : undefined;
        if (parent && s.includes('a') && !obj[d][parent]?.includes('v')) {
          ctx.addIssue({
            code: 'custom',
            message: 'Adding ' + sections[k][0] + ' requires View for ' + sections[parent][0],
            path: [d, k],
          });
        }
        if (
          !keys.includes(k as Section) ||
          (k === 'models' && d !== 'FASHION') ||
          !/^va?e?s?x?\*?$/.test(s) ||
          [...s].some((a) => !(sections[k][1] + '*').includes(a))
        ) {
          ctx.addIssue({ code: 'custom', message: 'Invalid permission row', path: [d, k] });
        }
      }
  });
export const linkable: Section[] = [
  'project',
  'clients',
  'delivery',
  'packages',
  'models',
  'pay',
  'invoices',
  'expenses',
];
export const denied = () => ApiError.forbidden('This action is outside your assigned permissions.');
export function parse<T extends z.ZodTypeAny>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value);
  if (!result.success)
    throw ApiError.badRequest(result.error.issues.map((e) => e.path.join('.') + ' ' + e.message).join(', '));
  return result.data;
}
export interface Access {
  userId: string;
  employeeId: string;
  rules: Policy;
}
export async function enabled(tx: DB) {
  return (
    process.env.ACCESS_LOCKDOWN !== '1' && !!(await tx.accessSwitch.findUnique({ where: { id: 1 } }))?.enabled
  );
}
export async function access(
  tx: DB,
  actor: Identity
): Promise<{ who: Access; state: 'active' } | { who: null; state: 'suspended' | 'unlinked' }> {
  if (actor.role === 'OWNER' || !(await enabled(tx))) return { who: null, state: 'suspended' };
  const profile = await tx.accessProfile.findUnique({
    where: { userId: actor.id },
    include: {
      employee: { select: { isActive: true } },
      user: { select: { sessionVersion: true, isActive: true } },
    },
  });
  if (
    !profile?.employee?.isActive ||
    !profile.user.isActive ||
    actor.sessionVersion !== profile.user.sessionVersion
  )
    return { who: null, state: 'unlinked' };
  return {
    who: { userId: actor.id, employeeId: profile.employeeId, rules: parse(rules, profile.rules) as Policy },
    state: 'active',
  };
}
export async function requireAccess(tx: DB, actor: Identity) {
  const { who } = await access(tx, actor);
  if (!who) throw denied();
  return who;
}
export function check(who: Access, d: Domain, k: Section, a: string) {
  if (!who?.rules[d]?.[k]?.includes(a)) throw denied();
}
export function all(who: Access, d: Domain, k: Section) {
  return !!who.rules[d][k]?.includes('*');
}
export function eventDomain(d: Domain) {
  return { OR: [{ project: { projectType: d } }, { projectId: null, customer: { clientType: d } }] };
}
export function activeAssignment(employeeId: string) {
  return { employeeId, status: { not: 'CANCELLED' as const } };
}
export function taskDomain(d: Domain) {
  return {
    OR: [
      { project: { projectType: d } },
      { projectId: null, event: eventDomain(d) },
      { projectId: null, eventId: null, customer: { clientType: d } },
    ],
  };
}
export const payDomain = (d: Domain) => ({
  OR: [
    { project: { projectType: d } },
    { projectId: null, contract: { project: { projectType: d } } },
    { projectId: null, contract: { projectId: null, customer: { clientType: d } } },
    { projectId: null, contractId: null, domain: d },
  ],
});
export const contractDomain = (d: Domain) => ({
  OR: [{ project: { projectType: d } }, { projectId: null, customer: { clientType: d } }],
});
export async function links(tx: DB, who: Access, d: Domain, k: Section) {
  const rows = await tx.workLink.findMany({
    where: { employeeId: who.employeeId, domain: d, section: k },
    select: { recordId: true },
  });
  return rows.map((row) => row.recordId);
}
// A project listing is never evidence of an assignment. Rebuild the assignment
// filter from IDs on each request so removing the last link takes effect immediately.
export async function assignedProjects(
  tx: DB,
  who: Access,
  d: Domain,
  includeDirect = true
): Promise<Prisma.ProjectWhereInput> {
  const employeeId = who.employeeId;
  const work = await tx.workLink.findMany({
    where: { employeeId, domain: d, section: { in: ['project', 'delivery'] } },
    select: { section: true, recordId: true },
  });
  const ids = (section: string) => work.filter((r) => r.section === section).map((r) => r.recordId);
  const delivery = { id: { in: ids('delivery') }, domain: d };
  const task = { assignedTo: employeeId };
  return {
    projectType: d,
    status: { not: 'CANCELLED' },
    OR: [
      { id: { in: includeDirect ? ids('project') : [] } },
      { tasks: { some: task } },
      { deliverables: { some: delivery } },
      {
        events: {
          some: {
            status: { not: 'CANCELLED' },
            OR: [
              { assignments: { some: activeAssignment(employeeId) } },
              { tasks: { some: { ...task, projectId: null } } },
              { deliverables: { some: { ...delivery, projectId: null } } },
            ],
          },
        },
      },
      { contracts: { some: { deliverables: { some: { ...delivery, projectId: null, eventId: null } } } } },
    ],
  };
}

export const models: Partial<Record<Section, string>> = {
  project: 'project',
  events: 'event',
  crew: 'event',
  manage: 'task',
  tasks: 'task',
  delivery: 'deliverable',
  leads: 'lead',
  clients: 'customer',
  staff: 'employee',
  attendance: 'attendance',
  models: 'model',
  packages: 'package',
  pay: 'payment',
  invoices: 'invoice',
  expenses: 'expense',
};

// Check every parent, including older records linked only through a contract
// or event. Standalone records continue to use their section's permissions.
export async function assignedParents(tx: DB, who: Access, d: Domain) {
  const projects = await tx.project.findMany({
    where: await assignedProjects(tx, who, d),
    select: { id: true },
  });
  const direct = { OR: [{ projectId: null }, { projectId: { in: projects.map((p) => p.id) } }] };
  const event = { OR: [{ eventId: null }, { event: direct }] };
  const contract = { AND: [direct, event] };
  const agreement = { OR: [{ contractId: null }, { contract }] };
  return { direct, event, contract, agreement };
}

// Even All records cannot grant changes on someone else's project.
export async function projectWorkFilter(tx: DB, who: Access, d: Domain, k: Section) {
  if (k === 'project') return assignedProjects(tx, who, d);
  if (!['events', 'crew', 'tasks', 'manage', 'delivery', 'pay', 'invoices'].includes(k)) return null;
  const { direct, event, contract, agreement } = await assignedParents(tx, who, d);
  if (k === 'events' || k === 'crew') return direct;
  if (k === 'tasks' || k === 'manage') return { AND: [direct, event] };
  if (k === 'delivery') return { AND: [direct, event, agreement] };
  if (k === 'pay') return { AND: [direct, agreement] };
  return { contract };
}

// These are visibility filters. Mutations and exports also require projectWorkFilter.
export async function scope(tx: DB, who: Access, d: Domain, k: Section): Promise<any> {
  const wide = all(who, d, k);
  const employeeId = who.employeeId;
  const booked = { assignments: { some: activeAssignment(employeeId) }, status: { not: 'CANCELLED' } };
  const link = (s: Section) => links(tx, who, d, s);
  switch (k) {
    case 'project':
      return { projectType: d };
    case 'events':
    case 'crew':
      return { ...eventDomain(d), ...(!wide && booked) };
    case 'tasks':
    case 'manage':
      return { ...taskDomain(d), ...(!wide && { assignedTo: employeeId }) };
    case 'delivery':
      return {
        domain: d,
        AND: [
          { OR: [{ projectId: null }, { project: { projectType: d } }] },
          { OR: [{ eventId: null }, { event: eventDomain(d) }] },
        ],
        ...(!wide && { id: { in: await link(k) } }),
      };
    case 'clients':
    case 'contact':
      return {
        clientType: d,
        ...(!wide && {
          OR: [
            { id: { in: await link('clients') } },
            { leads: { some: { assignedTo: who.userId, clientType: d } } },
          ],
        }),
      };
    case 'leads':
      return { clientType: d, ...(!wide && { assignedTo: who.userId }) };
    case 'models':
      return { id: d !== 'FASHION' ? { in: [] } : wide ? undefined : { in: await link(k) } };
    case 'packages':
      return { domain: d, isActive: true, ...(!wide && { id: { in: await link(k) } }) };
    case 'staff':
      return { domain: d, isActive: true, ...(!wide && { id: employeeId }) };
    case 'attendance':
      return { employee: { domain: d }, ...(!wide && { employeeId }) };
    case 'pay':
    case 'reports':
      return { ...payDomain(d), ...(!wide && { id: { in: await link('pay') } }) };
    case 'invoices':
      return { contract: contractDomain(d), ...(!wide && { id: { in: await link(k) } }) };
    case 'expenses':
      return { domain: d, ...(!wide && { id: { in: await link(k) } }) };
    default:
      throw denied();
  }
}
