import { ApiError } from './ApiError';

export const money = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

export function nonNegativeMoney(value: unknown, name: string): number {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || amount > 9999999999.99) {
    throw ApiError.badRequest(`${name} must be a valid non-negative amount`);
  }
  return money(amount);
}

// budget is always the full client bill (including GST), never production/model cost.
export function projectBilling(project: { budget: unknown; applyGst?: boolean }) {
  const contractAmount = money(Number(project.budget) || 0);
  const contractSubtotal = project.applyGst ? money(contractAmount / 1.18) : contractAmount;
  return { contractAmount, contractSubtotal, taxAmount: money(contractAmount - contractSubtotal) };
}

export function resolveProjectBilling(input: any, existing?: { budget: unknown; applyGst?: boolean }) {
  if (input.applyGst !== undefined && typeof input.applyGst !== 'boolean') {
    throw ApiError.badRequest('applyGst must be a boolean');
  }
  const applyGst = input.applyGst ?? existing?.applyGst ?? false;
  let budget: number;
  if (input.contractSubtotal !== undefined) {
    const subtotal = nonNegativeMoney(input.contractSubtotal, 'Shoot amount');
    budget = nonNegativeMoney(subtotal + (applyGst ? money(subtotal * 0.18) : 0), 'Total amount');
  } else if (input.budget !== undefined || input.contractAmount !== undefined) {
    // Older clients send the final amount in budget/contractAmount.
    budget = nonNegativeMoney(input.contractAmount ?? input.budget, 'Contract amount');
  } else if (existing && applyGst !== existing.applyGst) {
    const subtotal = projectBilling(existing).contractSubtotal;
    budget = nonNegativeMoney(subtotal + (applyGst ? money(subtotal * 0.18) : 0), 'Total amount');
  } else {
    budget = Number(existing?.budget) || 0;
  }
  return { budget, applyGst, ...projectBilling({ budget, applyGst }) };
}

export function receivedAmount(payments: { amount: unknown; paymentStatus?: string | null; paymentType?: string }[]) {
  return money(payments.reduce((sum, payment) => {
    if (payment.paymentStatus === 'PENDING') return sum;
    return sum + (payment.paymentType === 'REFUND' ? -1 : 1) * Number(payment.amount || 0);
  }, 0));
}

export function projectFinancials(project: any) {
  const billing = projectBilling(project);
  const baseBudget = Number(project.baseBudget ?? project.studioAmount) || 0;
  const totalModelCost = money((project.modelAssignments || []).reduce((sum: number, model: any) => sum + Number(model.modelRate), 0));
  const totalReceived = receivedAmount(project.payments || []);
  const pendingAmount = money(Math.max(0, billing.contractAmount - totalReceived));
  return {
    ...billing,
    rawContractAmount: billing.contractAmount,
    baseBudget,
    totalModelCost,
    totalBudget: money(baseBudget + totalModelCost),
    totalReceived,
    totalPaid: totalReceived,
    pendingAmount,
    remainingAmount: pendingAmount,
  };
}
