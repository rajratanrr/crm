import { ApiError } from './ApiError';
import { money, paise, rupees, projectPrice, projectTotals } from '../lib/finance';

type Amount = Parameters<typeof paise>[0];
type Agreement = { status: string; subtotal: Amount; tax: Amount; discount: Amount; finalAmount: Amount };
type Project = Parameters<typeof projectPrice>[0] & {
  projectType?: string;
  contracts?: Agreement[];
};

export function hasStandardGst(contract: Agreement) {
  const tax = paise(contract.tax);
  return contract.status !== 'CANCELLED' && tax > 0 && !paise(contract.discount) &&
    tax === Math.round(paise(contract.subtotal) * 18 / 100) &&
    paise(contract.subtotal) + tax === paise(contract.finalAmount);
}

// Older versions kept the GST breakdown only on the agreement. Require an exact match.
export function projectBilling(project: Project) {
  const gross = projectPrice(project);
  const applyGst = project.applyGst ?? (project.projectType === 'FASHION' &&
    !!project.contracts?.some(c => hasStandardGst(c) && paise(c.finalAmount) === gross));
  const subtotal = applyGst ? Math.round(gross * 100 / 118) : gross;
  return { applyGst, contractAmount: rupees(gross), contractSubtotal: rupees(subtotal), taxAmount: rupees(gross - subtotal) };
}

export function resolveProjectBilling(input: any, existing?: Project) {
  if (input.applyGst !== undefined && typeof input.applyGst !== 'boolean') {
    throw ApiError.badRequest('applyGst must be a boolean');
  }
  const previous = existing ? projectBilling(existing) : undefined;
  const applyGst = input.applyGst ?? (input.removeGst === true ? false : previous?.applyGst ?? false);
  // The deployed fashion form sends a pre-tax budget with applyGst. The combined
  // project editor sends a gross budget without the flag.
  const quoted = input.contractSubtotal ?? (input.applyGst === true && input.contractAmount === undefined ? input.budget : undefined);
  let budget: number;
  if (quoted !== undefined) {
    const subtotal = paise(money(quoted, 'Shoot amount'));
    budget = money(rupees(subtotal + (applyGst ? Math.round(subtotal * 18 / 100) : 0)), 'Total amount');
  } else if (input.budget !== undefined || input.contractAmount !== undefined) {
    budget = money(input.contractAmount ?? input.budget, 'Contract amount');
  } else if (previous && applyGst !== previous.applyGst) {
    const subtotal = paise(previous.contractSubtotal);
    budget = money(rupees(subtotal + (applyGst ? Math.round(subtotal * 18 / 100) : 0)), 'Total amount');
  } else {
    budget = previous?.contractAmount ?? 0;
  }
  return { budget, ...projectBilling({ budget, applyGst }) };
}

export function projectFinancials(project: Parameters<typeof projectTotals>[0] & Project) {
  return { ...projectTotals(project), ...projectBilling(project) };
}

// Include legacy payments linked only through the contract exactly once.
export const legacyPayments = { where: { projectId: null } } as const;

type TotalsInput = Parameters<typeof projectTotals>[0];
export function withTotals<T extends TotalsInput & { contracts: (Agreement & { payments: TotalsInput['payments'] })[] }>(project: T) {
  const payments = [...project.payments, ...project.contracts.flatMap(c => c.payments)];
  return { ...project, payments, ...projectFinancials({ ...project, payments }) };
}
