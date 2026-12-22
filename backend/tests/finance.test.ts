import test from 'node:test';
import assert from 'node:assert/strict';
import { accountBalance, billTotal, money, monthlyReceipts, projectTotals, receiptPaise, receivedPaise } from '../src/lib/finance';

test('pending is never cash, legacy receipts count, refunds reduce receipts', () => {
  const rows = [{ amount: '0.1', paymentStatus: null }, { amount: '0.2', paymentStatus: 'DONE' },
    { amount: 99.99, paymentStatus: 'PENDING' }, { amount: '0.03', paymentType: 'REFUND', paymentStatus: 'DONE' }];
  assert.equal(receivedPaise(rows), 27);
  assert.equal(receiptPaise({ paymentType: 'REFUND', amount: '-1.25' }), -125);
  assert.equal(receiptPaise({ paymentStatus: 'PENDING', paymentType: 'REFUND', amount: 50 }), 0);
  assert.equal(receiptPaise({ paymentStatus: 'UNKNOWN', amount: 50 }), 0);
});

test('project pricing never bills internal model costs twice', () => {
  for (const budget of [5.45, 14503.09, 40000, 687345.12]) {
    const p = projectTotals({ budget, baseBudget: budget, modelAssignments: [{ modelRate: 10123.45 }],
      payments: [{ amount: 1.25, paymentStatus: 'ADVANCE' }, { amount: 1.75, paymentStatus: 'PENDING' }] });
    assert.equal(p.contractAmount, budget);
    assert.equal(p.totalModelCost, 10123.45);
    assert.equal(p.remainingAmount, (Math.round(budget * 100) - 125) / 100);
  }
  assert.equal(projectTotals({ budget: 0, studioAmount: 1200, payments: [] }).remainingAmount, 1200);
  assert.equal(projectTotals({ budget: 1200, status: 'CANCELLED', payments: [] }).remainingAmount, 0);
});

test('no double billing for linked contracts or cross-credit between businesses and projects', () => {
  const account: any = {
    clientType: 'WEDDING',
    projects: [{ id: 'w', budget: 100, projectType: 'WEDDING' }, { id: 'w2', budget: 500, projectType: 'WEDDING' },
      { id: 'f', budget: 300, projectType: 'FASHION' }],
    contracts: [{ id: 'a', finalAmount: 100, projectId: 'w', status: 'SIGNED' },
      { id: 'b', finalAmount: 250, status: 'ACTIVE' }, { id: 'c', finalAmount: 999, status: 'CANCELLED' }],
    payments: [{ amount: 200, contractId: 'a', domain: 'WEDDING' }, { amount: 50, domain: 'WEDDING' },
      { amount: 100, contractId: 'b', domain: 'WEDDING' }, { amount: 600, domain: 'FASHION' }],
  };
  assert.equal(accountBalance(account).totalContractValue, 1150);
  assert.equal(accountBalance(account, 'WEDDING').remainingAmount, 600);
  assert.equal(accountBalance(account).remainingAmount, 600);
  assert.equal(accountBalance(account, 'FASHION').remainingAmount, 0);
  assert.equal(accountBalance(account, 'GENERAL').totalPaid, 0);
});

test('monthly reports use UTC calendar dates and separate general payments', () => {
  const paymentDate = new Date('2026-03-01T00:00:00Z');
  const rows = monthlyReceipts([
    { paymentDate, domain: 'GENERAL', amount: 50 }, { paymentDate, domain: 'WEDDING', amount: 0.1 },
    { paymentDate, domain: 'FASHION', amount: 0.2 }, { paymentDate, domain: 'FASHION', amount: 99, paymentStatus: 'PENDING' },
  ]);
  assert.deepEqual(rows, [{ month: '2026-03', amount: 50.3, general: 50, wedding: 0.1, fashion: 0.2 }]);
});

test('invoice arithmetic preserves paise and rejects invalid monetary inputs', () => {
  assert.equal(billTotal(109.99, 4.93, 18.92), 123.98);
  assert.throws(() => billTotal(10, 11, 0));
  for (const value of [NaN, Infinity, 0, -1, 0.001, 'abc', '', null, {}, '10000000000']) {
    assert.throws(() => money(value, 'Payment', true));
  }
});
