import { BusinessDomain, Prisma } from '@prisma/client';
import { ApiError } from '../utils/ApiError';

type Money = Prisma.Decimal | number | string;
type Receipt = { amount: Money; paymentStatus?: string | null; paymentType?: string };
type ProjectPrice = { budget: Money; baseBudget?: Money; studioAmount?: Money; status?: string; applyGst?: boolean | null };

// Database values have scale 2. Do all additions and comparisons in integer paise.
export const paise = (value?: Money) => Math.round(Number(value ?? 0) * 100);
export const rupees = (value: number) => value / 100;
export const sumMoney = <T>(rows: T[], value: (row: T) => Money) =>
  rupees(rows.reduce((sum, row) => sum + paise(value(row)), 0));

export const businessDate = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date());

export function money(value: unknown, label: string, positive = false): number {
  if ((typeof value !== 'string' && typeof value !== 'number') ||
      !/^\d{1,10}(?:\.\d{1,2})?$/.test(String(value).trim()) ||
      (positive && Number(value) === 0)) {
    throw ApiError.badRequest(label + ' must be ' + (positive ? 'positive' : 'non-negative') + ' with up to two decimal places');
  }
  return Number(value);
}

export function billTotal(subtotal: Money, discount: Money, tax: Money) {
  if (paise(discount) > paise(subtotal)) throw ApiError.badRequest('Discount cannot exceed subtotal');
  return money(rupees(paise(subtotal) - paise(discount) + paise(tax)), 'Total');
}

// Payments recorded before paymentStatus was added are settled receipts.
export function isReceived(payment: Receipt) {
  return payment.paymentStatus == null || payment.paymentStatus === 'ADVANCE' || payment.paymentStatus === 'DONE';
}

export function receiptPaise(payment: Receipt) {
  if (!isReceived(payment)) return 0;
  const amount = paise(payment.amount);
  return payment.paymentType === 'REFUND' ? -Math.abs(amount) : amount;
}

export const receivedPaise = (payments: Receipt[]) =>
  payments.reduce((sum, payment) => sum + receiptPaise(payment), 0);

export function projectPrice(project: ProjectPrice) {
  // Only older bookings without an explicit quote can use the legacy studio price.
  if (project.applyGst != null) return paise(project.budget);
  return paise(project.budget) || paise(project.baseBudget) || paise(project.studioAmount);
}

export function balance(value: Money, payments: Receipt[], cancelled = false) {
  const paid = receivedPaise(payments);
  const remaining = cancelled ? 0 : Math.max(0, paise(value) - paid);
  return { totalPaid: rupees(paid), remainingAmount: rupees(remaining) };
}

export function projectTotals(project: ProjectPrice & { payments: Receipt[]; modelAssignments?: { modelRate: Money }[] }) {
  const base = paise(project.baseBudget) || paise(project.studioAmount);
  const models = (project.modelAssignments || []).reduce((sum, model) => sum + paise(model.modelRate), 0);
  const contractAmount = rupees(projectPrice(project));
  const totals = balance(contractAmount, project.payments, project.status === 'CANCELLED');
  return {
    contractAmount, rawContractAmount: Number(project.budget), baseBudget: rupees(base),
    totalModelCost: rupees(models), totalBudget: rupees(base + models),
    ...totals, totalReceived: totals.totalPaid, pendingAmount: totals.remainingAmount,
  };
}

export const receiptFields = { amount: true, paymentStatus: true, paymentType: true } as const;
// Attribute a project-only receipt to its agreement only when the link is unambiguous.
export const agreementLinks = {
  status: true,
  _count: { select: { contracts: { where: { status: { not: 'CANCELLED' } } } } },
  payments: { where: { contractId: null }, select: { id: true, ...receiptFields } },
} as const;
type AgreementProject = Prisma.ProjectGetPayload<{ select: typeof agreementLinks }>;

export function agreementReceipts<T extends Receipt>(contract: {
  status: string; payments: T[]; project: AgreementProject | null;
}) {
  if (contract.status === 'CANCELLED' || contract.project?._count.contracts !== 1) return contract.payments;
  return [...contract.payments, ...contract.project.payments];
}

export function agreementTotals(contract: {
  status: string; finalAmount: Money; payments: Receipt[]; project: AgreementProject | null;
}) {
  return balance(contract.finalAmount, agreementReceipts(contract),
    contract.status === 'CANCELLED' || contract.project?.status === 'CANCELLED');
}

export const accountFields = {
  projects: { select: { id: true, name: true, projectNumber: true, projectType: true, status: true,
    customerId: true, budget: true, applyGst: true, baseBudget: true, studioAmount: true } },
  contracts: { select: { id: true, status: true, projectId: true, finalAmount: true } },
  payments: { select: { ...receiptFields, id: true, domain: true, projectId: true, contractId: true, paymentDate: true } },
} as const;

type Account = Prisma.CustomerGetPayload<{ include: typeof accountFields }>;
type AccountInput = Pick<Account, 'clientType' | 'projects' | 'contracts' | 'payments'>;
export const domains: BusinessDomain[] = ['WEDDING', 'FASHION', 'GENERAL'];
export const validDomain = (d?: string) => domains.find(domain => domain === d);

export function accountBalance(customer: AccountInput, filter?: BusinessDomain) {
  // A contract linked to a project represents the same sale. Count it only once.
  // Keep credits local to their client and business. Never let a surplus on one
  // project erase another project's balance. Direct receipts offset this client's dues.
  const contractProjects = new Map(customer.contracts.map(c => [c.id, c.projectId]));
  const projectDomains = new Map(customer.projects.map(p => [p.id, p.projectType]));
  const projectId = (p: AccountInput['payments'][number]) => p.projectId || contractProjects.get(p.contractId);
  const effectiveDomain = (p: AccountInput['payments'][number]) => projectDomains.get(projectId(p)) ||
    (contractProjects.get(p.contractId) === null ? customer.clientType : p.domain);
  const byDomain = domains.map(domain => {
    const projects = customer.projects.filter(p => p.projectType === domain);
    const standalone = customer.contracts.filter(c => !c.projectId && domain === customer.clientType &&
      ['SIGNED', 'ACTIVE', 'COMPLETED'].includes(c.status));
    const payments = customer.payments.filter(p => effectiveDomain(p) === domain);
    const applied = new Map<string, number>();
    let direct = 0;
    for (const payment of payments) {
      const key = projectId(payment) || payment.contractId;
      if (key) applied.set(key, (applied.get(key) || 0) + receiptPaise(payment));
      else direct += receiptPaise(payment);
    }
    let billed = 0, due = 0;
    function charge(id: string, price: number) {
      billed += price;
      due += Math.max(0, price - (applied.get(id) || 0));
    }
    for (const p of projects) if (p.status !== 'CANCELLED') charge(p.id, projectPrice(p));
    for (const c of standalone) charge(c.id, paise(c.finalAmount));
    const paid = receivedPaise(payments);
    return { domain, projects, payments, billed, paid, due: Math.max(0, due - direct),
      direct, standaloneCount: standalone.length };
  }).filter(group => !filter || group.domain === filter);

  const totalContractValue = rupees(byDomain.reduce((s, g) => s + g.billed, 0));
  const totalPaid = rupees(byDomain.reduce((s, g) => s + g.paid, 0));
  const remainingAmount = rupees(byDomain.reduce((s, g) => s + g.due, 0));
  return { totalContractValue, totalPaid, remainingAmount, byDomain };
}

export const accountSelect = { id: true, fullName: true, phone: true, email: true,
  clientType: true, ...accountFields } as const;
type SummaryAccount = Prisma.CustomerGetPayload<{ select: typeof accountSelect }>;

export function summarizeAccounts(accounts: SummaryAccount[], filter?: BusinessDomain) {
  const groups = accounts.flatMap(c => accountBalance(c, filter).byDomain);
  const domainReceived = (domain: BusinessDomain) =>
    rupees(groups.filter(g => g.domain === domain).reduce((s, g) => s + g.paid, 0));
  const weddingReceived = domainReceived('WEDDING');
  const fashionReceived = domainReceived('FASHION');
  const generalReceived = domainReceived('GENERAL');
  const totalReceived = rupees(groups.reduce((s, g) => s + g.paid, 0));
  const totalPending = rupees(groups.reduce((s, g) => s + g.due, 0));
  const totalContractValue = rupees(groups.reduce((s, g) => s + g.billed, 0));
  const totalPendingRecords = sumMoney(groups.flatMap(g => g.payments).filter(p => p.paymentStatus === 'PENDING'), p => p.amount);
  return {
    totalReceived, totalRevenue: totalReceived, totalPending, totalPendingRecords,
    totalContractValue, weddingReceived, fashionReceived, generalReceived,
    breakdown: { wedding: { received: weddingReceived }, fashion: { received: fashionReceived }, general: { received: generalReceived } },
  };
}

// Legacy payments may only have a contract link or a stale default business.
export const paymentLinks = {
  project: { select: { projectType: true } },
  contract: { select: {
    project: { select: { projectType: true } },
    customer: { select: { clientType: true } },
  } },
} as const;
type PaymentLinks = Partial<Prisma.PaymentGetPayload<{ select: typeof paymentLinks }>>;
export function paymentDomain(p: PaymentLinks & { domain: BusinessDomain }) {
  return p.project?.projectType ?? p.contract?.project?.projectType ?? p.contract?.customer.clientType ?? p.domain;
}

type DatedReceipt = Receipt & PaymentLinks & { paymentDate: Date; domain: BusinessDomain };
export function monthlyReceipts(rows: DatedReceipt[]) {
  const months = new Map<string, { wedding: number; fashion: number; general: number }>();
  for (const p of rows) {
    if (!isReceived(p)) continue;
    // PostgreSQL DATE values arrive at midnight UTC.
    const key = p.paymentDate.toISOString().slice(0, 7);
    const values = months.get(key) || { wedding: 0, fashion: 0, general: 0 };
    const domain = paymentDomain(p);
    const field = domain === 'FASHION' ? 'fashion' : domain === 'WEDDING' ? 'wedding' : 'general';
    values[field] += receiptPaise(p);
    months.set(key, values);
  }
  return [...months].sort(([a], [b]) => a.localeCompare(b)).map(([month, m]) => ({
    month, amount: rupees(m.wedding + m.fashion + m.general),
    wedding: rupees(m.wedding), fashion: rupees(m.fashion), general: rupees(m.general),
  }));
}
