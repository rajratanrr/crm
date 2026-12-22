import { prisma } from "../lib/prisma";
import { Prisma } from "@prisma/client";

export async function generateCustomerCode(db: Prisma.TransactionClient = prisma): Promise<string> {
  const customers = await db.customer.findMany({
    where: { customerCode: { startsWith: 'CUST-' } },
    select: { customerCode: true },
  });
  let maxNum = 0;
  for (const c of customers) {
    const num = parseInt(c.customerCode.replace('CUST-', ''), 10);
    if (!isNaN(num) && num > maxNum) maxNum = num;
  }
  let nextNum = maxNum + 1;
  while (true) {
    const candidate = `CUST-${String(nextNum).padStart(4, '0')}`;
    const exists = await db.customer.findUnique({ where: { customerCode: candidate } });
    if (!exists) return candidate;
    nextNum++;
  }
}

export async function generateContractNumber(db: Prisma.TransactionClient = prisma): Promise<string> {
  const contracts = await db.contract.findMany({
    where: { contractNumber: { startsWith: 'CON-' } },
    select: { contractNumber: true },
  });
  let maxNum = 0;
  for (const c of contracts) {
    const num = parseInt(c.contractNumber.replace('CON-', ''), 10);
    if (!isNaN(num) && num > maxNum) maxNum = num;
  }
  let nextNum = maxNum + 1;
  while (true) {
    const candidate = `CON-${String(nextNum).padStart(4, '0')}`;
    const exists = await db.contract.findUnique({ where: { contractNumber: candidate } });
    if (!exists) return candidate;
    nextNum++;
  }
}

export async function generateInvoiceNumber(db: Prisma.TransactionClient = prisma): Promise<string> {
  const invoices = await db.invoice.findMany({
    where: { invoiceNumber: { startsWith: 'INV-' } },
    select: { invoiceNumber: true },
  });
  let maxNum = 0;
  for (const inv of invoices) {
    const num = parseInt(inv.invoiceNumber.replace('INV-', ''), 10);
    if (!isNaN(num) && num > maxNum) maxNum = num;
  }
  let nextNum = maxNum + 1;
  while (true) {
    const candidate = `INV-${String(nextNum).padStart(4, '0')}`;
    const exists = await db.invoice.findUnique({ where: { invoiceNumber: candidate } });
    if (!exists) return candidate;
    nextNum++;
  }
}

export async function generateProjectNumber(isFashion: boolean, db: Prisma.TransactionClient = prisma): Promise<string> {
  const prefix = isFashion ? 'FSH' : 'WED';
  const projects = await db.project.findMany({
    where: { projectNumber: { startsWith: `${prefix}-` } },
    select: { projectNumber: true },
  });
  let maxNum = 0;
  for (const p of projects) {
    const num = parseInt(p.projectNumber.replace(`${prefix}-`, ''), 10);
    if (!isNaN(num) && num > maxNum) maxNum = num;
  }
  let nextNum = maxNum + 1;
  while (true) {
    const candidate = `${prefix}-${String(nextNum).padStart(4, '0')}`;
    const exists = await db.project.findUnique({ where: { projectNumber: candidate } });
    if (!exists) return candidate;
    nextNum++;
  }
}

export async function generateEventCode(db: Prisma.TransactionClient = prisma): Promise<string> {
  const events = await db.event.findMany({
    where: { eventCode: { startsWith: 'EVT-' } },
    select: { eventCode: true },
  });
  let maxNum = 0;
  for (const e of events) {
    const num = parseInt(e.eventCode.replace('EVT-', ''), 10);
    if (!isNaN(num) && num > maxNum) maxNum = num;
  }
  let nextNum = maxNum + 1;
  while (true) {
    const candidate = `EVT-${String(nextNum).padStart(4, '0')}`;
    const exists = await db.event.findUnique({ where: { eventCode: candidate } });
    if (!exists) return candidate;
    nextNum++;
  }
}

export async function generateLeadNumber(db: Prisma.TransactionClient = prisma): Promise<string> {
  const leads = await db.lead.findMany({
    where: { leadNumber: { startsWith: 'LEAD-' } },
    select: { leadNumber: true },
  });
  let maxNum = 0;
  for (const l of leads) {
    const num = parseInt(l.leadNumber.replace('LEAD-', ''), 10);
    if (!isNaN(num) && num > maxNum) maxNum = num;
  }
  let nextNum = maxNum + 1;
  while (true) {
    const candidate = `LEAD-${String(nextNum).padStart(4, '0')}`;
    const exists = await db.lead.findUnique({ where: { leadNumber: candidate } });
    if (!exists) return candidate;
    nextNum++;
  }
}

