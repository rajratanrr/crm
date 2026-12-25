import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { once } from 'node:events';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { buildCalendarItems } from '../../frontend/src/lib/calendar';
import { projectFinancials, resolveProjectBilling } from '../src/utils/projectFinance';

const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl || !['127.0.0.1', 'localhost'].includes(new URL(databaseUrl).hostname) || !new URL(databaseUrl).pathname.endsWith('_test')) {
  throw new Error('Set TEST_DATABASE_URL to an isolated localhost database whose name ends in _test.');
}
process.env.DATABASE_URL = databaseUrl;
process.env.DIRECT_URL = databaseUrl;
process.env.JWT_SECRET = 'isolated-regression-test-secret';
process.env.NODE_ENV = 'test';

let prisma: any;
let server: any;
let base: string;
let token: string;
let owner: any;
const run = randomUUID();
const password = 'ReviewOnly123!';
const customers: string[] = [];
const employees: string[] = [];
const users: string[] = [];
const models: string[] = [];

async function api(path: string, method = 'GET', body?: any, auth = token, expected = 200) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = await response.json() as any;
  assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(json)}`);
  return json.data;
}

async function customer(type = 'FASHION') {
  const record = await prisma.customer.create({ data: { customerCode: `TEST-${randomUUID().slice(0, 18)}`, fullName: 'Regression Client', phone: '9876543210', clientType: type } });
  customers.push(record.id);
  return record;
}

before(async () => {
  ({ prisma } = await import('../src/lib/prisma'));
  const { default: app } = await import('../src/app');
  owner = await prisma.user.create({ data: { name: 'Regression Owner', email: `owner-${run}@example.test`, role: 'OWNER', passwordHash: await bcrypt.hash(password, 4) } });
  users.push(owner.id);
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}/api`;
  token = (await api('/auth/login', 'POST', { email: owner.email, password }, '')).token;
});

after(async () => {
  if (prisma) {
    const projects = await prisma.project.findMany({ where: { customerId: { in: customers } }, select: { id: true } });
    const projectIds = projects.map((p: any) => p.id);
    await prisma.studioBooking.deleteMany({ where: { customerId: { in: customers } } });
    const events = await prisma.event.findMany({ where: { customerId: { in: customers } }, select: { id: true } });
    await prisma.eventAssignment.deleteMany({ where: { eventId: { in: events.map((e: any) => e.id) } } });
    await prisma.invoice.deleteMany({ where: { customerId: { in: customers } } });
    await prisma.payment.deleteMany({ where: { customerId: { in: customers } } });
    await prisma.deliverable.deleteMany({ where: { projectId: { in: projectIds } } });
    await prisma.contract.deleteMany({ where: { customerId: { in: customers } } });
    await prisma.event.deleteMany({ where: { customerId: { in: customers } } });
    await prisma.project.deleteMany({ where: { id: { in: projectIds } } });
    await prisma.customer.deleteMany({ where: { id: { in: customers } } });
    await prisma.employee.deleteMany({ where: { id: { in: employees } } });
    await prisma.model.deleteMany({ where: { id: { in: models } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
    await prisma.$disconnect();
  }
  if (server) await new Promise<void>(resolve => server.close(() => resolve()));
});

test('GST persists, never compounds, and agrees across project, contract, invoice, customer and finance views', async () => {
  const client = await customer();
  const model = await prisma.model.create({ data: { name: 'Regression Model' } });
  models.push(model.id);
  const project = await api('/projects', 'POST', {
    name: 'GST regression shoot', customerId: client.id, projectType: 'FASHION',
    contractSubtotal: 8000, applyGst: true, baseBudget: 12000,
    modelAssignments: [{ modelId: model.id, modelRate: 950 }], advanceAmount: 2000,
  }, token, 201);
  assert.equal(project.contractAmount, 9440);
  assert.equal(project.contractSubtotal, 8000);
  assert.equal(project.taxAmount, 1440);
  assert.equal(project.totalBudget, 12950);
  assert.equal(project.pendingAmount, 7440);
  assert.equal(project.applyGst, true);
  const contract = (await api(`/contracts?projectId=${project.id}`))[0];
  const invoice = await api('/invoices', 'POST', { customerId: client.id, contractId: contract.id, issueDate: '2026-12-22', subtotal: Number(contract.subtotal), discount: Number(contract.discount), tax: Number(contract.tax) }, token, 201);
  assert.equal(Number(invoice.total), 9440);
  for (let attempt = 0; attempt < 2; attempt++) {
    await api(`/projects/${project.id}`, 'PUT', { contractSubtotal: 8000, applyGst: true, modelAssignments: [{ modelId: model.id, modelRate: 950 }] });
    const reloaded = await api(`/projects/${project.id}`);
    assert.equal(reloaded.applyGst, true);
    assert.equal(reloaded.contractSubtotal, 8000);
    assert.equal(reloaded.contractAmount, 9440);
    assert.equal(Number(reloaded.contracts[0].tax), 1440);
  }
  const listed = (await api('/projects')).find((p: any) => p.id === project.id);
  assert.equal(listed.contractAmount, 9440);
  const finance = await api(`/projects/${project.id}/financial-summary`);
  assert.equal(finance.pendingAmount, 7440);
  const row = (await api('/payments/by-client?domain=FASHION')).find((r: any) => r.customerId === client.id);
  assert.equal(row.totalAmount, 9440);
  assert.equal(row.pendingAmount, 7440);
  const customerView = await api(`/customers/${client.id}`);
  assert.equal(customerView.totalContractValue ?? customerView.financialSummary?.totalContractValue, 9440);
  await api(`/projects/${project.id}`, 'PUT', { contractSubtotal: 8000, applyGst: false });
  const untaxed = await api(`/projects/${project.id}`);
  assert.equal(untaxed.applyGst, false);
  assert.equal(untaxed.contractAmount, 8000);
  assert.equal(untaxed.taxAmount, 0);
  assert.equal(Number((await prisma.invoice.findUnique({ where: { id: invoice.id } })).total), 8000);
  await api(`/projects/${project.id}`, 'PUT', { applyGst: true });
  assert.equal((await api(`/projects/${project.id}`)).contractAmount, 9440);
  await api(`/projects/${project.id}`, 'PUT', { advanceAmount: 1000 });
  assert.equal((await api(`/projects/${project.id}`)).totalPaid, 3000);
});

test('invalid related data rolls back project, tax, contract, models and payments together', async () => {
  const client = await customer();
  const project = await api('/projects', 'POST', { name: 'Atomic regression', customerId: client.id, projectType: 'FASHION', budget: 8000 }, token, 201);
  await api(`/projects/${project.id}`, 'PUT', { name: 'Must roll back', contractSubtotal: 12000, applyGst: true, advanceAmount: 100, modelAssignments: [{ modelId: randomUUID(), modelRate: 200 }] }, token, 400);
  const reloaded = await api(`/projects/${project.id}`);
  assert.equal(reloaded.name, 'Atomic regression');
  assert.equal(reloaded.contractAmount, 8000);
  assert.equal(Number(reloaded.contracts[0].finalAmount), 8000);
  assert.equal(reloaded.payments.length, 0);
  await api(`/projects/${project.id}`, 'PUT', { applyGst: 'yes' }, token, 400);
});

test('legacy GST quotes reopen correctly and editing them preserves issued and partial invoices', async () => {
  const client = await customer();
  const project = await api('/projects', 'POST', {
    name: 'Legacy GST quote', projectType: 'FASHION', customerId: client.id, budget: 8000, applyGst: true,
  }, token, 201);
  const contractId = project.contracts[0].id;
  await prisma.project.update({ where: { id: project.id }, data: { applyGst: null } });
  const saved = await api(`/projects/${project.id}`);
  assert.equal(saved.applyGst, true);
  assert.equal(saved.contractSubtotal, 8000);
  assert.equal((await api(`/projects/${project.id}/financial-summary`)).taxAmount, 1440);
  const invoice = { customerId: client.id, contractId, issueDate: '2026-12-22', subtotal: 8000, tax: 1440 };
  const issued = await api('/invoices', 'POST', { ...invoice, status: 'SENT' }, token, 201);
  const partial = await api('/invoices', 'POST', { ...invoice, subtotal: 4000, tax: 720 }, token, 201);
  await api(`/projects/${project.id}`, 'PUT', { contractSubtotal: 8000, applyGst: false });
  assert.equal(Number((await api(`/invoices/${issued.id}`)).total), 9440);
  assert.equal(Number((await api(`/invoices/${partial.id}`)).total), 4720);
  await api(`/contracts/${contractId}`, 'PUT', { subtotal: 8000, discount: 100, tax: 250 });
  await api(`/projects/${project.id}`, 'PUT', { budget: 8200 });
  const adjusted = await api(`/contracts/${contractId}`);
  assert.deepEqual([Number(adjusted.subtotal), Number(adjusted.discount), Number(adjusted.tax)], [8050, 100, 250]);
  await api(`/projects/${project.id}`, 'PUT', { contractSubtotal: 8200, applyGst: true }, token, 400);
});

test('wedding contact, schedule times, requirements and distinct crew roles survive updates and reloads', async () => {
  const client = await customer('WEDDING');
  const details = {
    clientPhone: '9123456789', clientName: 'Regression Bride & Groom',
    schedules: [
      { id: 'new-1', name: 'Sangeet', date: '2026-12-22', startTime: '10:30', endTime: '18:45', venue: 'Jaipur', requirements: [{ role: 'Candid Photographer', count: 2 }, { role: 'Drone', count: 1 }] },
      { id: 'new-2', name: 'Wedding', date: '2026-12-23', requirements: [] },
    ],
    deliverables: [{ id: 'new-album', name: 'Wedding album', dueDate: '2027-01-01' }],
  };
  const project = await api('/projects', 'POST', { name: 'Wedding regression', customerId: client.id, budget: 50000, projectType: 'WEDDING', weddingDetails: details }, token, 201);
  assert.equal(project.customer.phone, details.clientPhone);
  const event = project.events.find((e: any) => e.eventName === 'Sangeet');
  for (const [name, role] of [['Crew One', 'PHOTOGRAPHER'], ['Crew Two', 'VIDEOGRAPHER']]) {
    const employee = await prisma.employee.create({ data: { name, role } });
    employees.push(employee.id);
  }
  const crewIds = employees.slice(-2);
  await api(`/events/${event.id}/assignments`, 'PUT', { assignments: [
    { employeeId: crewIds[0], role: 'CANDID_PHOTOGRAPHER' },
    { employeeId: crewIds[1], role: 'CINEMATIC_VIDEOGRAPHER' },
  ] });
  const schedules = project.events.map((e: any) => ({ id: e.id, name: e.eventName, date: e.startDate.slice(0, 10), startTime: e.startTime, endTime: e.endTime, requirements: e.requirements }));
  await api(`/projects/${project.id}`, 'PUT', { weddingDetails: { ...details, schedules, deliverables: [{ ...details.deliverables[0], id: project.deliverables[0].id }] } });
  const fresh = await api(`/projects/${project.id}`);
  const savedEvent = fresh.events.find((e: any) => e.id === event.id);
  assert.equal(savedEvent.startTime, '10:30');
  assert.equal(savedEvent.endTime, '18:45');
  assert.deepEqual(savedEvent.requirements, details.schedules[0].requirements);
  assert.deepEqual(savedEvent.assignments.map((a: any) => a.role).sort(), ['CANDID_PHOTOGRAPHER', 'CINEMATIC_VIDEOGRAPHER']);
  const calendar = await api('/events/calendar?start=2026-12-01&end=2026-12-31');
  const calendarEvent = calendar.find((e: any) => e.id === event.id);
  assert.equal(calendarEvent.project.name, fresh.name);
  assert.equal(calendarEvent.customer.phone, details.clientPhone);
  assert.equal(calendarEvent.assignments.length, 2);
  await api(`/events/${event.id}/assignments`, 'PUT', { assignments: [{ employeeId: crewIds[0], role: 'DRONE' }, { employeeId: randomUUID(), role: 'EDITOR' }] }, token, 400);
  assert.equal((await api(`/projects/${project.id}`)).events.find((e: any) => e.id === event.id).assignments.find((a: any) => a.employeeId === crewIds[0]).role, 'CANDID_PHOTOGRAPHER');
  const multipleRoles = 'TRADITIONAL_PHOTOGRAPHER, TRADITIONAL_VIDEOGRAPHER, CANDID_PHOTOGRAPHER, CINEMATIC_VIDEOGRAPHER, MOBILE_CONTENT_CREATOR';
  await api(`/events/${event.id}/assignments`, 'PUT', { assignments: [{ employeeId: crewIds[0], role: multipleRoles }, { employeeId: crewIds[1], role: 'DRONE' }] });
  const roles = (await api(`/projects/${project.id}`)).events.find((e: any) => e.id === event.id).assignments;
  assert.equal(roles.find((a: any) => a.employeeId === crewIds[0]).role, multipleRoles);
  assert.equal(roles.find((a: any) => a.employeeId === crewIds[1]).role, 'DRONE');
  await api(`/projects/${project.id}`, 'PUT', { weddingDetails: { ...details, schedules: [], deliverables: [], removedEventIds: project.events.map((e: any) => e.id), removedDeliverableIds: project.deliverables.map((d: any) => d.id) } });
  const emptied = await api(`/projects/${project.id}`);
  assert.equal(emptied.events.length, 0);
  assert.equal(emptied.deliverables.length, 0);
});

test('booking edits keep the assignment, other dates and crew, and roll back stale changes', async () => {
  const client = await customer('WEDDING');
  const makeShoot = (date: string) => prisma.event.create({ data: {
    eventCode: randomUUID().slice(0, 24), customerId: client.id, eventName: 'Pre-wedding',
    eventType: 'PRE_WEDDING', startDate: new Date(date),
  } });
  const shoot = await makeShoot('2027-02-11');
  const later = await makeShoot('2027-02-12');
  const crew = await Promise.all(['Camera', 'Video', 'Operator'].map(name =>
    prisma.employee.create({ data: { name, role: 'PHOTOGRAPHER' } })));
  employees.push(...crew.map(e => e.id));
  const [camera, video, operator] = crew;
  const book = (eventId: string, employeeId: string, role: string) =>
    prisma.eventAssignment.create({ data: {
      eventId, employeeId, role, notes: 'Meet at gate', status: 'CONFIRMED',
      callTime: new Date('1970-01-01T06:45:00Z'),
    } });
  const a = await book(shoot.id, camera.id, 'CANDID_PHOTOGRAPHER');
  const b = await book(shoot.id, video.id, 'VIDEOGRAPHER');
  const c = await book(later.id, camera.id, 'EDITOR');
  const previous = { id: a.id, role: a.role, notes: a.notes };
  const edit = { employeeId: camera.id, role: 'CANDID_PHOTOGRAPHER, DRONE', notes: a.notes, previous };
  const extra = { employeeId: operator.id, role: 'DRONE', notes: 'Bring batteries', previous: null };
  const save = (eventId: string, assignments: any[], status = 200) =>
    api('/events/' + eventId + '/assignments', 'PUT', { assignments }, token, status);
  const read = (id: string) => prisma.eventAssignment.findUnique({ where: { id } });

  await save(later.id, [edit], 409);
  await save(shoot.id, [{ ...edit, employeeId: video.id }], 409);
  await save(shoot.id, [edit, { ...extra, employeeId: video.id }], 409);
  assert.deepEqual(await read(a.id), a);
  const [changed, added] = await save(shoot.id, [edit, extra]);
  assert.equal(changed.id, a.id);
  assert.equal(added.employeeId, operator.id);
  assert.equal(added.notes, extra.notes);
  assert.deepEqual(await read(a.id), { ...a, role: edit.role });
  assert.deepEqual(await read(b.id), b);
  assert.deepEqual(await read(c.id), c);
  const calendar = await api('/events/calendar?start=2027-02-11&end=2027-02-11');
  assert.equal(calendar.find((e: any) => e.id === shoot.id).assignments.find((r: any) => r.id === a.id).role, edit.role);

  await save(shoot.id, [{ ...edit, role: 'OTHER' }], 409);
  await save(shoot.id, [{ ...edit, previous: { ...previous, role: edit.role, notes: 'Old note' } }], 409);
  await api('/events/' + shoot.id + '/assignments/' + a.id, 'DELETE');
  await save(shoot.id, [edit], 409);
  assert.equal(await prisma.eventAssignment.count({ where: { eventId: shoot.id, employeeId: camera.id } }), 0);
});

test('project deletion removes its events and crew everywhere, preserving other shoots for the same client', async () => {
  const client = await customer('WEDDING');
  const create = (name: string) => api('/projects', 'POST', {
    name, projectType: 'WEDDING', customerId: client.id,
    weddingDetails: {
      clientPhone: client.phone, deliverables: [],
      schedules: [{ name: 'Wedding', date: '2027-06-23' }, { name: 'Haldi', date: '2027-06-30' }],
    },
  }, token, 201);
  const project = await create('Deleted wedding');
  const other = await create('Another wedding');
  const standalone = await prisma.event.create({ data: {
    customerId: client.id, eventName: 'Wedding', eventType: 'WEDDING',
    startDate: new Date('2027-06-23'), eventCode: 'TEST-' + randomUUID().slice(0, 20),
  } });
  const crew = await prisma.employee.create({ data: { name: 'Shared crew', role: 'PHOTOGRAPHER' } });
  employees.push(crew.id);
  const ids = project.events.map((event: any) => event.id);
  assert.equal(ids.length, 2);
  for (const eventId of [...ids, other.events[0].id]) {
    await prisma.eventAssignment.create({ data: { eventId, employeeId: crew.id } });
  }
  await prisma.eventSubEvent.create({ data: { name: 'Ceremony', eventId: ids[0] } });
  await api('/projects/' + project.id, 'DELETE');
  assert.equal(await prisma.event.count({ where: { id: { in: ids } } }), 0);
  assert.equal(await prisma.eventSubEvent.count({ where: { eventId: { in: ids } } }), 0);
  const assignments = await prisma.eventAssignment.findMany({ where: { employeeId: crew.id } });
  assert.deepEqual(assignments.map((a: any) => a.eventId), [other.events[0].id]);
  for (const path of ['/events?limit=100', '/events/calendar?start=2027-06-01&end=2027-06-30']) {
    const rows = (await api(path)).filter((event: any) => event.customerId === client.id);
    assert.deepEqual(rows.map((e: any) => e.id).sort(), [standalone.id, ...other.events.map((e: any) => e.id)].sort());
  }
  await api('/events/' + ids[0] + '/assignments', 'PUT', {
    assignments: [{ employeeId: crew.id, role: 'PHOTOGRAPHER' }],
  }, token, 404);
});

test('calendar supplies all events beyond the former first-page limit; deliverable search finds project and client', async () => {
  const client = await customer('WEDDING');
  const project = await api('/projects', 'POST', { name: `Searchable ${run}`, customerId: client.id, budget: 1000, projectType: 'WEDDING' }, token, 201);
  await prisma.event.createMany({ data: Array.from({ length: 25 }, (_, i) => ({ eventCode: `T-${run.slice(0, 8)}-${i}`, eventName: `Ceremony ${i}`, eventType: 'WEDDING', startDate: new Date('2026-12-22'), projectId: project.id, customerId: client.id })) });
  await prisma.deliverable.create({ data: { projectId: project.id, domain: 'WEDDING', type: 'ALBUM', notes: 'Searchable heirloom album' } });
  const calendar = await api('/events/calendar');
  assert.equal(calendar.filter((e: any) => e.projectId === project.id).length, 25);
  assert.equal((await api(`/deliverables?search=${encodeURIComponent(project.name)}`)).length, 1);
  const clientMatches = await api('/deliverables?search=Regression%20Client');
  assert.ok(clientMatches.some((d: any) => d.projectId === project.id));
});

test('saving an older wedding form preserves shoots and deliverables added by another employee', async () => {
  const client = await customer('WEDDING');
  const project = await api('/projects', 'POST', {
    name: 'Shared wedding edits', customerId: client.id, projectType: 'WEDDING', budget: 1000,
    weddingDetails: {
      clientPhone: client.phone,
      schedules: [{ name: 'Original ceremony', date: '2026-12-22' }],
      deliverables: [{ name: 'Original album' }],
    },
  }, token, 201);
  const addedEvent = await prisma.event.create({ data: { eventCode: `T-${randomUUID().slice(0, 20)}`, eventName: 'New reception', eventType: 'WEDDING', startDate: new Date('2026-12-23'), projectId: project.id, customerId: client.id } });
  const addedDeliverable = await prisma.deliverable.create({ data: { projectId: project.id, domain: 'WEDDING', type: 'ALBUM', notes: 'New reception album' } });
  await api(`/projects/${project.id}`, 'PUT', {
    weddingDetails: {
      clientPhone: client.phone, schedules: [], deliverables: [],
      removedEventIds: project.events.map((event: any) => event.id),
      removedDeliverableIds: project.deliverables.map((item: any) => item.id),
    },
  });
  const fresh = await api(`/projects/${project.id}`);
  assert.deepEqual(fresh.events.map((event: any) => event.id), [addedEvent.id]);
  assert.deepEqual(fresh.deliverables.map((item: any) => item.id), [addedDeliverable.id]);
});

test('employee credentials are independent, normalized, persistent, and respect account management access', async () => {
  const email1 = `crew1-${run}@example.test`;
  const email2 = `crew2-${run}@example.test`;
  await api('/auth/register', 'POST', { name: 'Employee One', email: email1, password, role: 'PHOTOGRAPHER' }, token, 400);
  const firstPassword = randomUUID();
  const first = await api('/auth/register', 'POST', { name: 'Employee One', email: email1.toUpperCase(), password: firstPassword, role: 'PHOTOGRAPHER' }, token, 201);
  users.push(first.user.id);
  const secondPassword = 'Different456!';
  const second = await api('/auth/register', 'POST', { name: 'Employee Two', email: email2, password: secondPassword, role: 'EDITOR' }, token, 201);
  users.push(second.user.id);
  const firstLogin = await api('/auth/login', 'POST', { email: ` ${email1.toUpperCase()} `, password: firstPassword }, '');
  const secondLogin = await api('/auth/login', 'POST', { email: email2, password: secondPassword }, '');
  assert.notEqual(firstLogin.user.id, secondLogin.user.id);
  assert.equal((await api('/auth/me', 'GET', undefined, firstLogin.token)).role, 'PHOTOGRAPHER');
  assert.equal((await api('/auth/me', 'GET', undefined, secondLogin.token)).role, 'EDITOR');
  await api('/auth/login', 'POST', { email: email2, password }, '', 401);
  await api('/auth/register', 'POST', { name: 'Invalid Password', email: `short-${run}@example.test`, password: '1234567', role: 'EDITOR' }, token, 422);
  await api('/auth/users', 'GET', undefined, firstLogin.token, 403);
  await api(`/auth/users/${first.user.id}/toggle`, 'PATCH', {});
  await api('/auth/me', 'GET', undefined, firstLogin.token, 401);
});

test('calendar merges fashion shoots and rentals, uses project names, and does not duplicate event-backed shoots', () => {
  const projects = [{ id: 'w1', name: 'Couple Wedding', projectType: 'WEDDING' }, { id: 'f1', name: 'Brand Campaign', projectType: 'FASHION', shootDate: '2026-12-22', studioLocation: 'Meraki' }];
  const events = Array.from({ length: 5 }, (_, i) => ({ id: String(i), projectId: 'w1', eventName: `Ceremony ${i}`, startDate: '2026-12-22' }));
  const bookings = [{ id: 'r1', projectId: 'f1', studioBay: '2nd Floor', date: '2026-12-22', startTime: '09:00 AM' }];
  const items = buildCalendarItems(events, bookings, projects);
  assert.equal(items.length, 7);
  assert.equal(items.filter(item => item.title === 'Couple Wedding').length, 5);
  assert.equal(items.find(item => item.kind === 'RENTAL')?.location, '2nd Floor');
  assert.equal(items.find(item => item.kind === 'SHOOT')?.title, 'Brand Campaign');
  assert.equal(buildCalendarItems([...events, { id: 'fashion-event', projectId: 'f1', startDate: '2026-12-22' }], bookings, projects).length, 7);
});

test('old rental forms save the selected renter without the hidden first campaign in either bay', async () => {
  const other = await customer();
  const renter = await customer();
  const project = await api('/projects', 'POST', { name: 'First campaign', customerId: other.id, projectType: 'FASHION' }, token, 201);
  for (const slot of [
    { studioBay: '2nd Floor', date: '2026-12-24', cost: null },
    { studioBay: 'Meraki', date: '2026-12-30', cost: 5000 },
  ]) {
    const form = {
      ...slot, customerId: renter.id, projectId: project.id, startTime: '09:00 AM', endTime: '06:00 PM',
      bookedBy: '', purpose: '', notes: '', status: 'CONFIRMED',
    };
    const saved = await api('/bookings', 'POST', form, token, 201);
    assert.equal(saved.customer.id, renter.id);
    assert.equal(saved.projectId, null);
    const edited = await api('/bookings/' + saved.id, 'PUT', { ...form, purpose: 'Studio rental' });
    assert.equal(edited.project, null);
    const row = await prisma.studioBooking.findUniqueOrThrow({ where: { id: saved.id } });
    assert.equal(row.customerId, renter.id);
    assert.equal(row.projectId, null);
    assert.equal(row.studioBay, slot.studioBay);
    assert.equal(row.date.toISOString().slice(0, 10), slot.date);
    assert.equal(row.cost === null ? null : Number(row.cost), slot.cost);
    assert.equal(row.purpose, 'Studio rental');
  }
});

test('rentals stay with the chosen client across saves, cross-client edits and unrelated project deletion', async () => {
  const first = await customer();
  const renter = await customer();
  const project = await api('/projects', 'POST', { name: 'Unrelated campaign', customerId: first.id, projectType: 'FASHION' }, token, 201);
  const slot = { studioBay: '2nd Floor', date: '2026-12-25', customerId: renter.id };
  const rental = await api('/bookings', 'POST', slot, token, 201);
  assert.equal(rental.customer.id, renter.id);
  assert.equal(rental.projectId, null);
  const path = '/bookings/' + rental.id;
  await api(path, 'PUT', { projectId: project.id }, token, 400);
  const linked = await api(path, 'PUT', { customerId: first.id, projectId: project.id });
  assert.equal(linked.project.id, project.id);
  const changed = await api(path, 'PUT', { customerId: renter.id });
  assert.equal(changed.customer.id, renter.id);
  assert.equal(changed.projectId, null);
  // Reproduce a record written by the old form.
  await prisma.studioBooking.update({ where: { id: rental.id }, data: { projectId: project.id } });
  const legacy = (await api('/bookings')).find((b: any) => b.id === rental.id);
  assert.equal(legacy.project, null);
  assert.equal(buildCalendarItems([], [legacy], [project])[0].title, renter.fullName);
  assert.equal((await api('/projects/' + project.id)).studioBookings.length, 0);
  await api('/projects/' + project.id, 'DELETE');
  const kept = await prisma.studioBooking.findUniqueOrThrow({ where: { id: rental.id } });
  assert.equal(kept.customerId, renter.id);
  assert.equal(kept.projectId, null);
  await api(path, 'DELETE');
  assert.equal((await api('/bookings')).some((b: any) => b.id === rental.id), false);
});

test('zero-priced shoots never inherit internal costs; pending payments and refunds preserve the balance', () => {
  const summary = projectFinancials({ budget: 0, applyGst: false, baseBudget: 5000, studioAmount: 5000, modelAssignments: [{ modelRate: 950 }], payments: [] });
  assert.equal(summary.contractAmount, 0);
  assert.equal(summary.totalBudget, 5950);
  assert.equal(projectFinancials({ budget: 9440, applyGst: true, payments: [{ amount: 2000, paymentStatus: 'ADVANCE' }, { amount: 500, paymentStatus: 'PENDING' }, { amount: 100, paymentType: 'REFUND', paymentStatus: 'DONE' }] }).pendingAmount, 7540);
  assert.equal(resolveProjectBilling({ contractSubtotal: 1234.56, applyGst: true }).budget, 1456.78);
});

test('the additive database upgrade is repeatable and preserves existing project, event and assignment data', async () => {
  const schema = `upgrade_${randomUUID().replaceAll('-', '')}`;
  const sql = readFileSync(path.resolve('prisma/changes/20261222_issue_fixes.sql'), 'utf8');
  const statements = sql.replace(/--[^\n]*/g, '').split(';').map(statement => statement.trim()).filter(statement => statement && !['BEGIN', 'COMMIT'].includes(statement));
  await prisma.$transaction(async (tx: any) => {
    await tx.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await tx.$executeRawUnsafe(`SET LOCAL search_path TO "${schema}"`);
    await tx.$executeRawUnsafe('CREATE TABLE projects (id integer PRIMARY KEY, budget numeric(12,2));');
    await tx.$executeRawUnsafe('CREATE TABLE events (id integer PRIMARY KEY, "eventName" text);');
    await tx.$executeRawUnsafe('CREATE TABLE event_assignments (id integer PRIMARY KEY, role varchar(100));');
    await tx.$executeRawUnsafe('INSERT INTO projects VALUES (1, 8000)');
    await tx.$executeRawUnsafe("INSERT INTO events VALUES (1, 'Existing wedding')");
    await tx.$executeRawUnsafe("INSERT INTO event_assignments VALUES (1, 'PHOTOGRAPHER')");
    for (let run = 0; run < 2; run++) for (const statement of statements) await tx.$executeRawUnsafe(statement);
    const project = (await tx.$queryRawUnsafe('SELECT * FROM projects'))[0];
    const event = (await tx.$queryRawUnsafe('SELECT * FROM events'))[0];
    const assignment = (await tx.$queryRawUnsafe('SELECT * FROM event_assignments'))[0];
    assert.equal(Number(project.budget), 8000);
    assert.equal(project.applyGst, null);
    await tx.$executeRawUnsafe('INSERT INTO projects (id, budget) VALUES (2, 0)');
    assert.equal((await tx.$queryRawUnsafe('SELECT "applyGst" FROM projects WHERE id = 2'))[0].applyGst, false);
    assert.equal(event.eventName, 'Existing wedding');
    assert.deepEqual(event.requirements, []);
    assert.equal(assignment.role, 'PHOTOGRAPHER');
    await tx.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  });
});

test('upgrading existing foreign keys twice preserves rows and cascades direct project deletes', async () => {
  const schema = `cascade_${randomUUID().replaceAll('-', '')}`;
  const sql = readFileSync(path.resolve('prisma/changes/20261223_project_events.sql'), 'utf8');
  await prisma.$transaction(async (tx: any) => {
    await tx.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await tx.$executeRawUnsafe(`SET LOCAL search_path TO "${schema}"`);
    await tx.$executeRawUnsafe('CREATE TABLE projects (id integer PRIMARY KEY)');
    await tx.$executeRawUnsafe('CREATE TABLE events (id integer PRIMARY KEY, "projectId" integer REFERENCES projects ON DELETE SET NULL)');
    await tx.$executeRawUnsafe('CREATE TABLE event_assignments (id integer PRIMARY KEY, "eventId" integer REFERENCES events ON DELETE RESTRICT)');
    await tx.$executeRawUnsafe('INSERT INTO projects VALUES (1), (2)');
    await tx.$executeRawUnsafe('INSERT INTO events VALUES (1, 1), (2, 2), (3, NULL)');
    await tx.$executeRawUnsafe('INSERT INTO event_assignments VALUES (1, 1), (2, 2), (3, 3)');
    await tx.$executeRawUnsafe(sql);
    await tx.$executeRawUnsafe(sql);
    const rows = () => tx.$queryRawUnsafe('SELECT id FROM event_assignments ORDER BY id');
    assert.deepEqual(await rows(), [{ id: 1 }, { id: 2 }, { id: 3 }]);
    await tx.$executeRawUnsafe('DELETE FROM projects WHERE id = 1');
    assert.deepEqual(await rows(), [{ id: 2 }, { id: 3 }]);
    assert.deepEqual(await tx.$queryRawUnsafe('SELECT id FROM events ORDER BY id'), [{ id: 2 }, { id: 3 }]);
    await tx.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  });
});
