export const inPaise = (value: number | string | null | undefined) => Math.round(Number(value || 0) * 100);

export function moneySum<T>(rows: T[], amount: (row: T) => number | string) {
  return rows.reduce((total, row) => total + inPaise(amount(row)), 0) / 100;
}

export function receiptAmount(p: { amount: number | string; paymentType?: string }) {
  return p.paymentType === 'REFUND' ? -Math.abs(Number(p.amount)) : Number(p.amount);
}

// The server supplies project balances. An edit may only reuse money that
// was already collected in the same scope, never the amount of a pending row.
export function paymentLimit(project: any, account: any, form: any, editing: any): number | null {
  if (editing?.paymentType === 'REFUND' || form.paymentStatus === 'PENDING') return null;
  const sameDomain = editing && editing.domain === form.domain && editing.customerId === form.customerId;
  const previous = sameDomain && editing.paymentStatus !== 'PENDING' ? inPaise(editing.amount) : 0;
  let limit = account?.totalAmount > 0 ? inPaise(account.pendingAmount) + previous : null;
  if (project && Number(project.contractAmount ?? project.budget) > 0) {
    const projectLimit = inPaise(project.remainingAmount) + (editing?.projectId === project.id ? previous : 0);
    limit = limit === null ? projectLimit : Math.min(projectLimit, limit);
  }
  return limit === null ? null : limit / 100;
}

// PostgreSQL stores calendar dates, with no time component.
export const businessDate = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date());
