import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import jwt from 'jsonwebtoken';

// Run on an empty, disposable local database created from prisma/schema.prisma.
// Never fall back to the application's configured database or remove existing data.
const url = process.env.CRM_FINANCE_TEST_URL;
test('finance API reconciles bookings, status changes, reports, invoices and concurrent receipts', { skip: !url }, async t => {
  assert.match(url!, /^postgresql:\/\/[a-z0-9_]+@127\.0\.0\.1:\d+\/crm_finance_test_\d+$/);
  process.env.DATABASE_URL = process.env.DIRECT_URL = url;
  process.env.JWT_SECRET = randomUUID();
  const { prisma } = await import('../src/lib/prisma');
  const { default: app } = await import('../src/app');
  t.after(async () => { await prisma.$disconnect(); });
  assert.equal(await prisma.customer.count(), 0);
  assert.equal(await prisma.user.count(), 0);
  const user = await prisma.user.create({ data: {
    email: 'test@example.invalid', name: 'Test', passwordHash: 'disabled', role: 'OWNER',
  } });
  const token = jwt.sign({ userId: user.id, version: user.sessionVersion, role: user.role }, process.env.JWT_SECRET!, { expiresIn: '5m' });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');

  async function call(path: string, body?: any, method = body ? 'POST' : 'GET', expected?: number) {
    const response = await fetch('http://127.0.0.1:' + (address as any).port + '/api/' + path, {
      method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const answer = await response.json() as any;
    assert.ok(expected ? response.status === expected : response.ok, path + ': ' + response.status + ' ' + answer.message);
    return answer.data;
  }

  const w = await prisma.customer.create({ data: { customerCode: 'W', fullName: 'Wedding', phone: '0000000000' } });
  const f = await prisma.customer.create({ data: { customerCode: 'F', fullName: 'Fashion', phone: '0000000001', clientType: 'FASHION' } });
  const booking = { name: 'Ceremony', projectType: 'WEDDING', customerId: w.id, budget: 100000, advanceAmount: 30000 };
  await call('projects', { ...booking, advanceAmount: 100001 }, 'POST', 400);
  // A contract FK failure after the project insert must roll back the entire booking.
  await call('projects', { ...booking, packageId: randomUUID() }, 'POST', 400);
  assert.equal(await prisma.project.count(), 0);
  assert.equal(await prisma.contract.count(), 0);
  assert.equal(await prisma.payment.count(), 0);
  const project = await call('projects', booking);
  const contract = (await call('contracts'))[0];
  const receipt = { customerId: w.id, projectId: project.id, amount: 20000, paymentStatus: 'PENDING' };
  const payment = await call('payments', receipt);

  async function check(paid: number, due: number) {
    const data = await Promise.all(['dashboard/stats', 'payments/finance-summary', 'payments/by-client',
      'customers', 'customers/' + w.id, 'projects', 'projects/' + project.id, 'projects/' + project.id + '/financial-summary',
      'contracts', 'contracts/' + contract.id, 'dashboard/recent-projects', 'dashboard/revenue', 'reports/revenue',
      'reports/payments', 'payments/stats'].map(path => call(path)));
    const [dash, finance, clients, customers, customer, projects, detail, totals, contracts, agreement, recent, chart, report, types, legacy] = data;
    assert.deepEqual([dash.totalRevenue, dash.pendingPayments, finance.totalReceived, finance.totalPending], [paid, due, paid, due]);
    assert.equal(finance.totalContractValue, booking.budget);
    assert.deepEqual([clients[0].totalPaid, clients[0].pendingAmount], [paid, due]);
    for (const item of [customers.find((c: any) => c.id === w.id), customer, projects[0], detail, totals, contracts[0], agreement, recent[0]]) {
      assert.deepEqual([item.totalPaid, item.remainingAmount], [paid, due]);
    }
    assert.deepEqual(chart, report.monthly);
    assert.equal(chart.reduce((sum: number, x: any) => sum + x.amount, 0), paid);
    assert.equal(types.total, paid);
    assert.equal(legacy.totalRevenue, paid);
  }
  await check(30000, 70000);
  await call('payments/' + payment.id, { paymentStatus: 'DONE' }, 'PATCH');
  await check(50000, 50000);
  await call('payments/' + payment.id, { amount: 35000.25 }, 'PUT');
  await check(65000.25, 34999.75);
  await call('payments/' + payment.id, { amount: 70000.01 }, 'PATCH', 400);
  await call('payments/' + payment.id, undefined, 'DELETE');
  await check(30000, 70000);
  await call('payments', { ...receipt, customerId: f.id }, 'POST', 400);
  await call('payments', { ...receipt, amount: -1 }, 'POST', 400);
  const pending = await call('payments', receipt);
  const competing = await Promise.allSettled([1, 2].map(() => call('payments', { ...receipt, amount: 60000, paymentStatus: 'DONE' })));
  assert.equal(competing.filter(x => x.status === 'fulfilled').length, 1);
  await call('payments/' + pending.id, { paymentStatus: 'DONE' }, 'PATCH', 400);
  await check(90000, 10000);
  await call('payments', { ...receipt, amount: 250.25, paymentType: 'REFUND', paymentStatus: 'DONE' });
  await check(89749.75, 10250.25);

  const model = await prisma.model.create({ data: { name: 'Model' } });
  const shoot = await call('projects', {
    projectType: 'FASHION', name: 'Catalogue', budget: 40000, baseBudget: 40000, customerId: f.id,
    modelAssignments: [{ modelId: model.id, modelRate: 10000 }], advanceAmount: 1000,
  });
  assert.equal((await call('projects/' + shoot.id)).remainingAmount, 39000);
  await call('payments', { customerId: f.id, amount: 2000.05, paymentStatus: 'DONE' });
  const fashion = await call('payments/finance-summary?domain=FASHION');
  const client = await call('clients/' + f.id + '/financial-summary');
  assert.equal(fashion.totalPending, 36999.95);
  assert.equal(client.summary.totalPending, fashion.totalPending);
  assert.equal(client.summary.totalReceived, 3000.05);
  assert.equal((await call('payments/finance-summary?domain=WEDDING')).totalPending, 10250.25);
  assert.equal((await call('payments/finance-summary?domain=GENERAL')).totalPending, 0);
  assert.equal((await call('dashboard/stats')).pendingPayments, 47250.2);
  assert.equal((await call('payments/by-client?domain=FASHION'))[0].pendingAmount, 36999.95);
  await call('payments', { customerId: f.id, projectId: shoot.id, amount: 39000 }, 'POST', 400);

  const inv = { contractId: contract.id, issueDate: '2026-10-01', subtotal: 109.99, discount: 4.93, tax: 18.92 };
  assert.equal(Number((await call('invoices', inv)).total), 123.98);
  await call('invoices', { ...inv, customerId: f.id }, 'POST', 400);
  await call('invoices', { ...inv, discount: 200 }, 'POST', 400);
  assert.equal((await call('dashboard/stats')).pendingPayments, 47250.2);

  await call('projects/' + project.id, { budget: 20000 }, 'PATCH', 400);
  assert.equal((await call('projects/' + project.id)).contractAmount, 100000);
  await call('payments', { ...receipt, amount: 89749.76, paymentType: 'REFUND', paymentStatus: 'DONE' }, 'POST', 400);

  // A tax-inclusive edit must remain stable across saves and preserve the breakdown.
  const quoted = { customerId: f.id, projectType: 'FASHION', name: 'GST', budget: 100.25, baseBudget: 95, applyGst: true };
  const taxed = await call('projects', quoted);
  for (let i = 0; i < 2; i++) {
    const item = await call('projects/' + taxed.id);
    const c = item.contracts[0];
    assert.deepEqual([item.contractAmount, Number(c.subtotal), Number(c.tax), Number(c.finalAmount)], [118.3, 100.25, 18.05, 118.3]);
    await call('projects/' + taxed.id, quoted, 'PUT');
  }
  await call('projects/' + taxed.id, { budget: 100.25, applyGst: false, removeGst: true }, 'PUT');
  const untaxed = await call('projects/' + taxed.id);
  assert.equal(untaxed.contractAmount, 100.25);
  assert.equal(Number(untaxed.contracts[0].tax), 0);

  // A legacy payment linked only through the agreement inherits its project's business.
  await prisma.payment.create({ data: {
    customerId: f.id, domain: 'WEDDING', contractId: untaxed.contracts[0].id, amount: 50.25,
    paymentType: 'ADVANCE', paymentMethod: 'CASH', paymentDate: new Date(),
  } });
  const old = await call('payments?domain=FASHION&projectId=' + taxed.id);
  assert.equal(old.length, 1);
  assert.equal(old[0].domain, 'FASHION');
  assert.equal((await call('payments?domain=GENERAL')).length, 0);
  assert.equal((await call('projects/' + taxed.id)).remainingAmount, 50);
  const receipts = await call('dashboard/revenue');
  assert.equal(receipts.reduce((sum: number, m: any) => sum + m.fashion, 0), 3050.3);
  assert.equal((await call('dashboard/stats')).fashionRevenue, 3050.3);

  const pkg = await prisma.package.create({ data: {
    name: 'Album', basePrice: 101.01, services: { create: [
      { serviceName: 'Prints', quantity: 3 }, { serviceName: 'Album', quantity: 2 },
    ] },
  } });
  const packaged = await call('projects', { ...booking, budget: 101.01, advanceAmount: 0, packageId: pkg.id });
  const lines = (await call('projects/' + packaged.id)).contracts[0].items;
  const linePaise = (row: any) => Math.round(Number(row.unitPrice) * 100) * row.quantity;
  assert.ok(lines.every((row: any) => linePaise(row) === Math.round(Number(row.totalPrice) * 100)));
  assert.equal(lines.reduce((sum: number, row: any) => sum + linePaise(row), 0), 10101);
  assert.equal(lines.reduce((sum: number, row: any) => sum + row.quantity, 0), 5);

  await prisma.payment.create({ data: {
    customerId: w.id, projectId: packaged.id, amount: 11.11,
    paymentType: 'INSTALLMENT', paymentMethod: 'UPI', paymentDate: new Date(),
  } });
  const linked = (await call('contracts?projectId=' + packaged.id))[0];
  assert.equal(linked.totalPaid, 11.11);
  assert.equal((await call('contracts/' + linked.id)).remainingAmount, 89.9);
  assert.equal((await call('projects/' + packaged.id)).remainingAmount, 89.9);
});
