import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';

const url = process.env.CRM_ACCESS_TEST_URL;

test('Owner and employee access on an empty disposable PostgreSQL database', { skip: !url }, async (t) => {
  assert.match(url!, /^postgresql:\/\/[a-z0-9_]+@127\.0\.0\.1:\d+\/crm_permissions_test_\d+$/);
  process.env.DATABASE_URL = process.env.DIRECT_URL = url;
  process.env.JWT_SECRET = randomUUID();
  process.env.NODE_ENV = 'test';
  const { prisma: db } = await import('../src/lib/prisma');
  const { default: app } = await import('../src/app');
  t.after(async () => {
    await db.$disconnect();
  });
  assert.equal(await db.user.count(), 0);
  assert.equal(await db.customer.count(), 0);
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-18T09:10:00+05:30').getTime() });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const call = async (
    token: string,
    path: string,
    body?: any,
    expected = 200,
    method = body ? 'POST' : 'GET'
  ) => {
    const res = await fetch('http://127.0.0.1:' + address.port + '/api/' + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const obj = (await res.json()) as any;
    assert.equal(res.status, expected, method + ' ' + path + ' ' + (obj.message || 'unexpected status'));
    return obj.data;
  };
  const password = randomUUID(),
    newPassword = randomUUID(),
    passwordHash = await bcrypt.hash(password, 4);
  const createUser = async (role: any) =>
    db.user.create({
      data: { email: role.toLowerCase() + '@example.invalid', name: role, passwordHash, role },
    });
  const owner = await createUser('OWNER'),
    staff = await createUser('PHOTOGRAPHER'),
    manager = await createUser('MANAGER');
  const login = async (u: any, p = password, expected = 200) =>
    (await call('', 'auth/login', { email: u.email, password: p }, expected))?.token;
  let boss = await login(owner),
    worker = await login(staff);
  const mgr = await login(manager);
  const employee = await db.employee.create({
    data: { name: 'Priya', phone: '0000000001', role: 'PHOTOGRAPHER' },
  });
  const employeeId = employee.id;
  const other = await db.employee.create({
    data: { name: 'Priya', phone: '0000000002', role: 'PHOTOGRAPHER' },
  });
  const customer = await db.customer.create({
    data: { fullName: 'Example', customerCode: 'TEST', phone: '0000000123', email: 'secret@example.invalid' },
  });
  const customerId = customer.id;
  const p = await db.project.create({
    data: { name: 'Wedding A', projectNumber: 'A', customerId, budget: 10000 },
  });
  const f = await db.project.create({
    data: { name: 'Fashion B', projectNumber: 'B', customerId, projectType: 'FASHION' },
  });
  const createEvent = async (eventName: string, employeeId: string, projectId = p.id) =>
    db.event.create({
      data: {
        eventCode: eventName,
        customerId,
        eventName,
        projectId,
        eventType: 'WEDDING',
        startDate: new Date('2027-01-18'),
        assignments: { create: { employeeId, role: 'Photographer' } },
      },
      include: { assignments: true },
    });
  const event = await createEvent('Haldi', employeeId);
  await createEvent('Reception', other.id);
  await createEvent('Campaign', employeeId, f.id);
  const task = await db.task.create({ data: { title: 'Edit', assignedTo: employeeId, projectId: p.id } });
  const another = await db.task.create({ data: { title: 'Private', assignedTo: other.id, projectId: p.id } });
  const delivery = await db.deliverable.create({
    data: { type: 'ALBUM', projectId: p.id, notes: '[Assigned:Priya]' },
  });
  const d = 'WEDDING';
  const records = (k: string, extra = '') => 'access/records?domain=' + d + '&section=' + k + extra;
  const admin = () => call(boss, 'access/admin');
  const data = await admin();
  let revision = 0;
  const save = async (row: any, expected = 200, rev = revision) => {
    const result = await call(
      boss,
      'access/profile/' + staff.id,
      {
        employeeId,
        revision: rev,
        reason: 'Test',
        rules: { WEDDING: row, FASHION: {} },
      },
      expected,
      'PUT'
    );
    if (result) revision = result.revision;
  };
  const write = (section: string, action: string, values: any, id?: string, expected = 200) =>
    call(worker, 'access/records', { domain: d, section, action, values, id }, expected);
  await t.test('initial lock, legacy endpoints, manager limits and owner protection', async () => {
    assert.equal(data.active, false);
    assert.equal((await call(worker, 'access/me')).active, false);
    for (const path of [
      'access/admin',
      'auth/users',
      'payments',
      'projects',
      'bookings',
      'events',
      'clients',
      'contracts',
      'dashboard/stats',
      'search',
      'reports',
      'employees',
      'tasks',
      'invoices',
      'notifications',
    ]) {
      await call(worker, path, undefined, 403);
    }
    await call(mgr, 'auth/register', {}, 403);
    await call(mgr, 'bookings', {}, 403);
    await call(mgr, 'auth/users/' + staff.id + '/toggle', {}, 403, 'PATCH');
    await call(worker, 'projects/' + p.id, undefined, 403, 'DELETE');
    await call(boss, 'auth/users/' + owner.id + '/toggle', {}, 403, 'PATCH');
    assert.equal((await call(worker, 'access/me')).state, 'suspended');
    await call(worker, 'access/switch', { enabled: true }, 403);
    await call(mgr, 'access/profile/' + staff.id, {}, 403, 'PUT');
    await call('', 'access/switch', { enabled: true }, 401);
    assert.ok(await call(boss, 'projects/' + p.id));
  });
  await t.test('password-only sign-in, owner-only password changes and activation', async () => {
    await call(boss, 'access/enroll', {}, 404);
    await login(owner, newPassword, 401);
    await call(worker, 'auth/password', { password, newPassword }, 403, 'PUT');
    await call(boss, 'auth/password', { password: randomUUID(), newPassword }, 403, 'PUT');
    // An upgrade must work even if this owner used the old two-step setup.
    await db.ownerFactor.create({
      data: { userId: owner.id, secret: 'unused', lastStep: 1, recoveryHash: 'unused' },
    });
    const secondSession = await login(owner);
    await call(boss, 'auth/password', { password, newPassword }, 200, 'PUT');
    await call(secondSession, 'auth/me', undefined, 401);
    await call(boss, 'access/switch', { enabled: true }, 401);
    await login(owner, password, 401);
    boss = await login(owner, newPassword);
    assert.equal((await admin()).active, false);
    assert.equal((await admin()).factor, undefined);
    assert.ok(!JSON.stringify((await admin()).activity).includes(newPassword));
    await call(boss, 'access/switch', { enabled: true });
    assert.equal((await admin()).active, true);
    assert.equal((await call(worker, 'access/me')).state, 'unlinked');
    await call(worker, records('project'), undefined, 403);
  });
  await t.test(
    'assigned crew without directory, cross-department isolation and field selection',
    async () => {
      await save({ project: 'x' }, 400);
      await save({ events: 'va' }, 400);
      await save({ project: 'va' }, 400);
      await save(data.preset.PHOTOGRAPHER);
      await save({}, 409, 0);
      await call(worker, 'auth/me', undefined, 401);
      worker = await login(staff);
      for (const k of ['crew', 'events', 'tasks', 'project']) {
        const rows = await call(worker, records(k));
        assert.equal(rows.length, 1);
        assert.doesNotMatch(
          JSON.stringify(rows),
          /secret|0000000123|budget|amount|Campaign|Reception|Private/
        );
      }
      await call(worker, 'access/records?domain=FASHION&section=events', undefined, 403);
      await call(worker, records('staff'), undefined, 403);
      await call(worker, records('events', '&export=1'), undefined, 403);
      await write('tasks', 'e', { status: 'COMPLETED' }, another.id, 403);
      await write('tasks', 'e', { status: 'COMPLETED', assignedTo: other.id }, task.id, 400);
      await write('tasks', 'e', { status: 'COMPLETED' }, task.id);
      assert.equal((await db.task.findUnique({ where: { id: task.id } })).status, 'COMPLETED');
      assert.equal((await db.task.findUnique({ where: { id: another.id } })).status, 'TODO');
    }
  );
  await t.test('one-event grant, manual revocation, exports and 6 PM expiry', async () => {
    await save({ events: 'vx*' });
    const grant = async () => {
      await call(worker, 'access/requests', { eventId: event.id, domain: d, reason: 'Coordinate pickup' });
      const row = (await admin()).requests.find((r: any) => r.status === 'PENDING');
      await call(boss, 'access/requests/' + row.id, { status: 'APPROVED' }, 200, 'PATCH');
      return row.id;
    };
    const id = await grant();
    const read = async () => (await call(worker, records('events'))).filter((r: any) => r.phone);
    assert.deepEqual(
      (await read()).map((r: any) => r.id),
      [event.id]
    );
    assert.doesNotMatch(JSON.stringify(await call(worker, records('events', '&export=1'))), /0000000123/);
    await call(boss, 'access/requests/' + id, { status: 'REVOKED' }, 200, 'PATCH');
    assert.equal((await read()).length, 0);
    await grant();
    t.mock.timers.tick(9 * 3600 * 1000);
    assert.equal((await read()).length, 0);
  });
  await t.test(
    'delivery assignment requires an explicit ID, no release or hidden project writes',
    async () => {
      await save({ ...data.preset.EDITOR, project: 've' });
      assert.equal((await call(worker, records('delivery'))).length, 0);
      await call(
        boss,
        'access/links',
        { domain: d, section: 'delivery', employeeId, recordId: delivery.id, remove: false },
        200,
        'PUT'
      );
      assert.equal((await call(worker, records('delivery'))).length, 1);
      await write('delivery', 'e', { status: 'DELIVERED' }, delivery.id, 400);
      await write(
        'delivery',
        'e',
        { status: 'READY', deliveryLink: 'https://example.org/file' },
        delivery.id
      );
      await write('project', 'e', { name: 'Wedding', budget: 1 }, p.id, 400);
      assert.equal(Number((await db.project.findUnique({ where: { id: p.id } })).budget), 10000);
    }
  );
  await t.test(
    'all sections have working read and choice queries, narrow writes respect finance and booking checks',
    async () => {
      const all = Object.fromEntries(
        Object.entries(data.sections)
          .filter(([k]) => k !== 'models')
          .map(([k, s]) => [k, s[1] + '*'])
      );
      await save(all);
      for (const [k, s] of Object.entries(all)) {
        await call(worker, records(k));
        for (const action of ['a', 'e', 's'])
          if (s.includes(action))
            await call(worker, 'access/fields?domain=WEDDING&section=' + k + '&action=' + action);
      }
      const receipt = { projectId: p.id, amount: '200', paymentMethod: 'UPI', paymentDate: '2027-01-18' };
      await write('pay', 'a', { ...receipt, paymentType: 'REFUND' }, undefined, 400);
      await write('pay', 'a', { ...receipt, amount: '20000' }, undefined, 400);
      await write('pay', 'a', receipt);
      assert.equal((await call(worker, records('reports')))[0].netReceipts, 200);
      await write('crew', 's', { employeeId: other.id, role: 'Videographer' }, event.id);
      assert.equal(await db.eventAssignment.count({ where: { eventId: event.id } }), 2);
      await write('leads', 'a', { name: 'Lead', phone: '0000000011', status: 'NEW' });
      await write('clients', 'a', { fullName: 'Client', phone: '0000000012' });
      await write('manage', 'a', { projectId: p.id, title: 'Task', dueDate: '2027-01-19', priority: 'HIGH' });
      await write('events', 'a', { projectId: p.id, eventName: 'Wedding', startDate: '2027-01-20' });
      await write('attendance', 'a', { employeeId, date: '2027-01-18', status: 'PRESENT' });
      await write('expenses', 'a', {
        amount: '24.50',
        category: 'Food',
        expenseDate: '2027-01-20',
        paymentMethod: 'CASH',
      });
      await write('packages', 'a', { name: 'Wedding', basePrice: '5000' });
      await write('project', 'a', { customerId, name: 'New project' });
      await call(worker, 'access/records?domain=FASHION&section=models', undefined, 403);
    }
  );
  const created = await db.project.findFirstOrThrow({ where: { name: 'New project' } });
  const hidden = await db.project.create({
    data: {
      name: 'Wedding C',
      projectNumber: 'C',
      customerId,
      functions: 'Private brief',
      budget: 10000,
      notes: 'Internal notes',
    },
  });
  const projectLink = (remove: boolean) =>
    call(
      boss,
      'access/links',
      { domain: d, section: 'project', employeeId, recordId: hidden.id, remove },
      200,
      'PUT'
    );
  const projects = () => call(worker, records('project'));
  const card = async (id: string) => (await projects()).find((r: any) => r.id === id);
  await t.test('department directory, assignment flags, private briefs, preview and revocation', async () => {
    const grants = { project: 'vex' };
    await save(grants);
    const rows = await projects();
    assert.equal(rows.length, 3);
    assert.ok(!rows.some((r: any) => r.id === f.id));
    assert.equal((await card(created.id)).projectAssigned, true);
    assert.equal((await card(p.id)).projectAssigned, true);
    assert.deepEqual(await card(hidden.id), {
      id: hidden.id,
      name: hidden.name,
      status: hidden.status,
      projectNumber: 'C',
      projectAssigned: false,
    });
    assert.doesNotMatch(
      JSON.stringify(rows),
      /Internal notes|Private brief|phone|budget|0000000123|email|customerId/
    );
    assert.deepEqual(
      await call(boss, 'access/preview', {
        employeeId,
        userId: staff.id,
        rules: { WEDDING: grants, FASHION: {} },
        domain: d,
        section: 'project',
      }),
      rows
    );
    await call(
      worker,
      'access/links',
      { domain: d, section: 'project', employeeId, recordId: hidden.id, remove: false },
      403,
      'PUT'
    );
    await write('project', 'e', { name: 'Not permitted' }, hidden.id, 403);
    await write('project', 'e', { name: 'Not permitted' }, f.id, 403);
    await write('project', 'e', { name: 'Not permitted', projectAssigned: true }, hidden.id, 403);
    await write('project', 'a', { name: 'Not permitted', customerId }, undefined, 403);
    await projectLink(false);
    assert.equal((await card(hidden.id)).functions, 'Private brief');
    assert.equal((await card(hidden.id)).projectAssigned, true);
    await write('project', 'e', { name: 'Changed by assignee' }, hidden.id);
    await save({ project: 'v' });
    await write('project', 'e', { name: 'No Edit permission' }, hidden.id, 403);
    await save(grants);
    await projectLink(true);
    assert.equal((await card(hidden.id)).projectAssigned, false);
    assert.equal((await card(hidden.id)).functions, undefined);
    await write('project', 'e', { name: 'Stale form' }, hidden.id, 403);
    assert.equal((await card(hidden.id)).name, 'Changed by assignee');
    const csv = await call(worker, records('project', '&export=1'));
    assert.deepEqual(csv.map((r: any) => r.id).sort(), [created.id, p.id].sort());
    assert.ok(csv.every((r: any) => !('projectAssigned' in r)));
  });
  await t.test('all-project visibility cannot expand assigned payment privileges', async () => {
    await save({ project: 'v*', pay: 'va' });
    const fields = await call(worker, 'access/fields?domain=WEDDING&section=pay&action=a');
    assert.deepEqual(fields[0].options.map((row: any) => row.id).sort(), [p.id, created.id].sort());
    await write(
      'pay',
      'a',
      { projectId: hidden.id, amount: '99', paymentMethod: 'UPI', paymentDate: '2027-01-18' },
      undefined,
      400
    );
    assert.equal(await db.payment.count({ where: { projectId: hidden.id } }), 0);
  });
  await t.test('All records still requires a project assignment for linked work and exports', async () => {
    const showAll = {
      project: 'vex*',
      events: 'vaex*',
      crew: 'vsx*',
      tasks: 've*',
      manage: 'vaesx*',
      delivery: 'vaesx*',
      pay: 'vaex*',
      invoices: 'vaex*',
    };
    await save(showAll);
    const shoot = await createEvent('Other shoot', other.id, hidden.id);
    const eventId = shoot.id;
    const otherTask = await db.task.create({ data: { title: 'Other task', eventId, assignedTo: other.id } });
    const asset = await db.deliverable.create({
      data: { type: 'ALBUM', projectId: hidden.id, deliveryLink: 'https://example.invalid/private' },
    });
    const agreement = await db.contract.create({
      data: {
        contractNumber: 'Other agreement',
        customerId,
        eventId,
        projectId: hidden.id,
        contractDate: new Date(),
        subtotal: 5000,
        finalAmount: 5000,
      },
    });
    const contractId = agreement.id;
    const invoice = await db.invoice.create({
      data: {
        invoiceNumber: 'Other invoice',
        contractId,
        customerId,
        issueDate: new Date(),
        subtotal: 5000,
        total: 5000,
      },
    });
    const payment = await db.payment.create({
      data: {
        contractId,
        customerId,
        amount: 500,
        paymentType: 'INSTALLMENT',
        paymentStatus: 'PENDING',
        paymentMethod: 'UPI',
        paymentDate: new Date(),
      },
    });
    assert.equal((await card(hidden.id)).functions, 'Private brief');
    assert.equal((await card(hidden.id)).projectAssigned, false);
    await write('project', 'e', { name: 'Denied' }, hidden.id, 403);
    for (const [section, id] of Object.entries({
      crew: eventId,
      events: eventId,
      manage: otherTask.id,
      tasks: otherTask.id,
      delivery: asset.id,
      invoices: invoice.id,
      pay: payment.id,
    })) {
      const row = (await call(worker, records(section))).find((r: any) => r.id === id);
      assert.equal(row.readOnly, true, section);
      assert.equal(row.bookings, undefined);
      assert.equal(row.deliveryLink, undefined);
      if (section !== 'crew') await write(section, 'e', {}, id, 403);
      if (section !== 'tasks') {
        assert.ok(!(await call(worker, records(section, '&export=1'))).some((r: any) => r.id === id));
        if (section !== 'crew') {
          const fields = await call(worker, 'access/fields?domain=WEDDING&section=' + section + '&action=a');
          assert.ok(!fields[0].options.some((o: any) => [hidden.id, contractId].includes(o.id)));
        }
      }
    }
    await write('crew', 's', { employeeId, role: 'Editor' }, eventId, 403);
    await write('crew', 's', { bookingId: shoot.assignments[0].id, previousRole: 'Photographer', role: 'DRONE' }, eventId, 403);
    await write('crew', 's', { remove: shoot.assignments[0].id }, eventId, 403);
    await write('manage', 's', { employeeId }, otherTask.id, 403);
    await write('delivery', 's', { employeeId, operation: 'ADD' }, asset.id, 403);
    const projectId = hidden.id;
    const newTask = { projectId, title: 'New work', priority: 'HIGH', dueDate: '2027-01-20' };
    await write('manage', 'a', newTask, undefined, 400);
    await write('events', 'a', { projectId, eventName: 'Other', startDate: '2027-01-20' }, undefined, 400);
    await write('delivery', 'a', { projectId, type: 'ALBUM', dueDate: '2027-01-20' }, undefined, 400);
    await write(
      'pay',
      'a',
      { projectId, amount: '99', paymentMethod: 'UPI', paymentDate: '2027-01-18' },
      undefined,
      400
    );
    await write(
      'invoices',
      'a',
      { contractId, subtotal: 500, discount: 0, tax: 0, issueDate: '2027-01-18' },
      undefined,
      400
    );
    assert.equal((await card(hidden.id)).projectAssigned, false);
    await projectLink(false);
    await write('tasks', 'e', { status: 'IN_PROGRESS' }, otherTask.id);
    await save({ project: 've', tasks: 've' });
    // A project assignment never overrides a narrower task-level restriction.
    await write('tasks', 'e', { status: 'COMPLETED' }, otherTask.id, 403);
    await projectLink(true);
    await save({ delivery: 'v*' });
    const visible = await call(worker, records('delivery'));
    assert.equal(visible.find((r: any) => r.id === asset.id).deliveryLink, undefined);
    await save({ tasks: 've*', crew: 'vs*' });
    await call(worker, records('project'), undefined, 403);
    await write('tasks', 'e', { status: 'COMPLETED' }, otherTask.id, 403);
    await write('crew', 's', { employeeId, role: 'Editor' }, eventId, 403);
  });
  await t.test('independent assignments count by employee ID, cancelled bookings grant nothing', async () => {
    await save({ project: 've' });
    const shoot = await db.event.findUniqueOrThrow({ where: { eventCode: 'Other shoot' } });
    const eventId = shoot.id;
    const booking = await db.eventAssignment.create({ data: { employeeId, eventId } });
    await projectLink(false);
    const options = await call(boss, 'access/links?domain=WEDDING&section=project&employeeId=' + employeeId);
    const linked = options.find((r: any) => r.id === hidden.id);
    assert.ok(linked.assigned && linked.viaWork);
    await projectLink(true);
    assert.equal((await card(hidden.id)).projectAssigned, true);
    await db.eventAssignment.update({ where: { id: booking.id }, data: { status: 'CANCELLED' } });
    assert.equal((await card(hidden.id)).projectAssigned, false);
    const assignment = await db.task.create({
      data: { title: 'Event only', eventId, assignedTo: employeeId },
    });
    assert.equal((await card(hidden.id)).projectAssigned, true);
    await db.task.delete({ where: { id: assignment.id } });
    const asset = await db.deliverable.findFirstOrThrow({ where: { projectId: hidden.id } });
    for (const remove of [false, true]) {
      await call(
        boss,
        'access/links',
        { domain: d, section: 'delivery', employeeId, recordId: asset.id, remove },
        200,
        'PUT'
      );
      assert.equal((await card(hidden.id)).projectAssigned, !remove);
    }
  });
  await t.test('manager preset can book crew and edit roles without financial or owner controls', async () => {
    await save(data.preset.MANAGER);
    const reception = await db.event.findFirstOrThrow({ where: { eventName: 'Reception' } });
    await write('crew', 's', { employeeId, role: 'Editor' }, reception.id);
    const booking = await db.eventAssignment.findFirstOrThrow({
      where: { eventId: reception.id, employeeId },
    });
    const row = (await call(worker, records('crew'))).find((e: any) => e.id === reception.id);
    const assigned = row.bookings.find((b: any) => b.id === booking.id);
    assert.deepEqual(assigned, { id: booking.id, name: employee.name, role: 'Editor' });
    const edit = { bookingId: booking.id, previousRole: assigned.role, role: 'Editor, DRONE' };
    await write('crew', 's', edit, event.id, 403);
    await write('crew', 's', edit, reception.id);
    assert.deepEqual(await db.eventAssignment.findUnique({ where: { id: booking.id } }), { ...booking, role: edit.role });
    await write('crew', 's', edit, reception.id, 403);
    await save({ crew: 'v*' });
    await write('crew', 's', { ...edit, previousRole: edit.role }, reception.id, 403);
    await save(data.preset.MANAGER);
    await call(worker, records('pay'), undefined, 403);
    await call(worker, records('contact'), undefined, 403);
    await call(worker, 'access/admin', undefined, 403);
    await write('crew', 's', { remove: booking.id }, reception.id);
  });
  await t.test('Fashion-only access and restoring a previous Wedding profile', async () => {
    const change = async (rules: any) => {
      const row = await call(
        boss,
        'access/profile/' + staff.id,
        { employeeId, revision, reason: 'Department transfer', rules },
        200,
        'PUT'
      );
      revision = row.revision;
    };
    const fashion = { WEDDING: {}, FASHION: { project: 'v', events: 'v', models: 'vax*' } };
    await change(fashion);
    const unassigned = await db.project.create({
      data: {
        customerId,
        projectType: 'FASHION',
        projectNumber: 'D',
        name: 'Fashion D',
        shootType: 'Private',
      },
    });
    const fashionProjects = await call(worker, 'access/records?domain=FASHION&section=project');
    assert.equal(fashionProjects.length, 2);
    assert.equal(fashionProjects.find((r: any) => r.id === f.id).projectAssigned, true);
    assert.deepEqual(
      fashionProjects.find((r: any) => r.id === unassigned.id),
      {
        id: unassigned.id,
        projectNumber: 'D',
        name: 'Fashion D',
        projectAssigned: false,
        status: 'PLANNING',
      }
    );
    await call(worker, records('project'), undefined, 403);
    const preview = await call(boss, 'access/preview', {
      employeeId,
      userId: staff.id,
      rules: fashion,
      domain: 'FASHION',
      section: 'events',
    });
    assert.deepEqual(
      preview.map((r: any) => r.eventName),
      ['Campaign']
    );
    assert.deepEqual(await call(worker, 'access/records?domain=FASHION&section=events'), preview);
    await call(worker, records('events'), undefined, 403);
    await call(worker, 'access/records', {
      domain: 'FASHION',
      section: 'models',
      action: 'a',
      values: { name: 'Studio model' },
    });
    const models = await call(worker, 'access/records?domain=FASHION&section=models&export=1');
    assert.equal(models[0].name, 'Studio model');
    assert.doesNotMatch(JSON.stringify(models), /phone|dayRate|email/);
    const history = (await admin()).activity.find((a: any) => a.details.after?.revision === revision);
    await change(history.details.before.rules);
    assert.ok((await call(worker, records('events'))).length);
    await call(worker, 'access/records?domain=FASHION&section=models', undefined, 403);
  });
  await t.test(
    'owner can replace a staff password without changing business records or allowing owner resets',
    async () => {
      const replacement = randomUUID();
      const reset = (token: string, id: string, expected = 200) =>
        call(token, 'access/password/' + id, { newPassword: replacement }, expected, 'PUT');
      await reset(worker, staff.id, 403);
      await reset(boss, owner.id, 403);
      await call(boss, 'access/password/' + staff.id, { newPassword }, 400, 'PUT');
      await reset(boss, staff.id);
      await call(worker, 'auth/me', undefined, 401);
      await login(staff, password, 401);
      worker = await login(staff, replacement);
      assert.equal((await call(worker, 'access/me')).active, true);
      assert.equal((await db.task.findUniqueOrThrow({ where: { id: task.id } })).assignedTo, employeeId);
      assert.ok(!JSON.stringify((await admin()).activity).includes(replacement));
      await call(boss, 'access/password/' + staff.id, { newPassword: password }, 200, 'PUT');
      worker = await login(staff);
    }
  );
  await t.test('emergency lockdown prevents workspace use and reactivation', async () => {
    const original = process.env.ACCESS_LOCKDOWN;
    process.env.ACCESS_LOCKDOWN = '1';
    try {
      await call(worker, records('events'), undefined, 403);
      await call(boss, 'access/switch', { enabled: true }, 403);
      assert.equal((await admin()).locked, true);
    } finally {
      if (original === undefined) delete process.env.ACCESS_LOCKDOWN;
      else process.env.ACCESS_LOCKDOWN = original;
    }
  });
  await t.test('revocation, pause and resume, global suspension, audit and reactivation', async () => {
    await save({ events: 'v' });
    await call(worker, records('project'), undefined, 403);
    await db.eventAssignment.delete({ where: { id: event.assignments[0].id } });
    assert.equal((await call(worker, records('events'))).length, 0);
    const toggle = () => call(boss, 'auth/users/' + staff.id + '/toggle', {}, 200, 'PATCH');
    await toggle();
    await toggle();
    await call(worker, 'access/me', undefined, 401);
    worker = await login(staff);
    await call(boss, 'access/switch', { enabled: false });
    await call(worker, 'auth/me', undefined, 401);
    assert.equal((await call(await login(staff), 'access/me')).active, false);
    assert.ok((await admin()).activity.some((a: any) => a.details.before));
    const suspended = await login(staff);
    assert.equal((await call(suspended, 'access/me')).state, 'suspended');
    await call(suspended, records('events'), undefined, 403);
    await call(boss, 'access/switch', { enabled: true });
    assert.deepEqual((await call(suspended, 'access/me')).rules.WEDDING, { events: 'v' });
  });
});
