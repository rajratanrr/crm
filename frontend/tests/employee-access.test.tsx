import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import api from '../src/lib/api';
import LoginPage from '../src/pages/LoginPage';
import EmployeeAccess from '../src/access/EmployeeAccess';
import StaffWorkspace from '../src/access/StaffWorkspace';

vi.mock('../src/lib/api', () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));
const { login } = vi.hoisted(() => ({ login: vi.fn() }));
vi.mock('../src/lib/auth', () => ({
  useAuth: () => ({
    user: { id: 'login', name: 'Priya', role: 'PHOTOGRAPHER', email: 'crew@example.invalid' },
    login,
    logout: vi.fn(),
  }),
}));
const sections = {
  project: ['Project details', 'vaex', 'Project brief'],
  events: ['Calendar & shoots', 'vaex', 'Events'],
  tasks: ['Task status', 've', 'Update progress'],
  pay: ['Payments', 'vaex', 'Record receipts'],
};
const staff = {
  id: 'login',
  name: 'Priya',
  role: 'PHOTOGRAPHER',
  email: 'crew@example.invalid',
  isActive: true,
};
const admin = {
  sections,
  users: [staff],
  employees: [{ ...staff, id: 'crew', domain: 'WEDDING' }],
  preset: { PHOTOGRAPHER: { project: 'v', tasks: 've' } },
  linkable: [],
  requiredForAdd: { events: 'project' },
  active: false,
  locked: false,
  requests: [],
  activity: [],
};
const response = (data: unknown) => ({ data: { data } }) as any;
function show(page: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>{page}</QueryClientProvider>
    </MemoryRouter>
  );
}
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it('keeps unlinked profiles locked and separates Wedding from Fashion edits until reviewed', async () => {
  const u = userEvent.setup();
  vi.mocked(api.get).mockResolvedValue(response(admin));
  show(<EmployeeAccess />);
  const view = (await screen.findByLabelText('Project details · View')) as HTMLInputElement;
  expect(view.disabled).toBe(true);
  await u.selectOptions(screen.getByLabelText('Linked crew profile'), 'crew');
  const addEvent = screen.getByLabelText('Calendar & shoots · Add');
  await u.click(addEvent);
  expect(screen.getByRole('alert').textContent).toContain('enable View for Project details');
  expect((screen.getByRole('button', { name: /Review changes/ }) as HTMLButtonElement).disabled).toBe(true);
  await u.click(screen.getByLabelText('Calendar & shoots · View'));
  await u.selectOptions(screen.getByLabelText('Use a preset'), 'PHOTOGRAPHER');
  expect(view.checked).toBe(true);
  expect((screen.getByLabelText('Task status · Edit') as HTMLInputElement).checked).toBe(true);
  await u.click(screen.getByRole('button', { name: 'Fashion' }));
  expect(view.checked).toBe(false);
  await u.click(screen.getByLabelText('Project details · Edit'));
  expect(view.checked).toBe(true);
  await u.selectOptions(screen.getByLabelText('Project details · Records'), 'all');
  await u.click(view);
  expect((screen.getByLabelText('Project details · Edit') as HTMLInputElement).checked).toBe(false);
  await u.click(screen.getByRole('button', { name: /Review changes/ }));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByText('Wedding · Task status')).toBeTruthy();
  expect(dialog.queryByText('Fashion · Project details')).toBeNull();
  expect(api.put).not.toHaveBeenCalled();
  expect(dialog.queryByLabelText(/password/i)).toBeNull();
  await u.click(dialog.getByRole('button', { name: 'Save permissions' }));
  expect(api.put).toHaveBeenCalledWith('/access/profile/login', {
    employeeId: 'crew',
    revision: 0,
    reason: '',
    rules: { WEDDING: admin.preset.PHOTOGRAPHER, FASHION: {} },
  });
});

it('previews a saved profile with only the permitted request fields', async () => {
  const u = userEvent.setup();
  const rules = { WEDDING: { project: 'v' }, FASHION: {} };
  vi.mocked(api.get).mockResolvedValue(
    response({ ...admin, users: [{ ...staff, accessProfile: { employeeId: 'crew', rules, revision: 4 } }] })
  );
  vi.mocked(api.post).mockResolvedValue(response([{ id: '1', name: 'Example project' }]));
  show(<EmployeeAccess />);
  await u.click(await screen.findByRole('button', { name: 'Preview as Priya' }));
  expect(await screen.findByText('Example project')).toBeTruthy();
  expect(api.post).toHaveBeenCalledWith('/access/preview', {
    employeeId: 'crew',
    userId: 'login',
    rules,
    domain: 'WEDDING',
    section: 'project',
  });
});

it('lets owners assign a project directly without changing the linked employee or permissions', async () => {
  const u = userEvent.setup();
  const rules = { WEDDING: { project: 've' }, FASHION: {} };
  const accessProfile = { employeeId: 'crew', rules, revision: 4 };
  let assigned = false;
  vi.mocked(api.get).mockImplementation(async (path) =>
    path === '/access/admin'
      ? response({ ...admin, active: true, linkable: ['project'], users: [{ ...staff, accessProfile }] })
      : response([
          { id: 'w1', label: 'Wedding A · A', assigned },
          { id: 'w2', label: 'Wedding B · B', assigned: true, viaWork: true },
        ])
  );
  vi.mocked(api.put).mockImplementation(async () => {
    assigned = true;
    return response(true);
  });
  show(<EmployeeAccess />);
  expect(await screen.findByText(/All Wedding projects are visible/)).toBeTruthy();
  await u.click(screen.getByRole('button', { name: 'Assign projects' }));
  const dialog = within(screen.getByRole('dialog'));
  expect((dialog.getByLabelText('Section to link') as HTMLSelectElement).value).toBe('project');
  expect(await dialog.findByText(/Assigned directly and through other work/)).toBeTruthy();
  await u.type(dialog.getByPlaceholderText('Find a project'), 'wedding a');
  expect(dialog.queryByText(/Wedding B/)).toBeNull();
  await u.click(dialog.getByRole('button', { name: 'Assign' }));
  expect(await dialog.findByText('Assigned directly')).toBeTruthy();
  expect(api.put).toHaveBeenCalledExactlyOnceWith('/access/links', {
    employeeId: 'crew',
    domain: 'WEDDING',
    section: 'project',
    recordId: 'w1',
    remove: false,
  });
});

it('shows all projects, searches them and only offers edits on assigned cards', async () => {
  const u = userEvent.setup();
  let assigned = true;
  vi.mocked(api.get).mockImplementation(async (path) => {
    if (path === '/access/me') return response({ sections, rules: { WEDDING: { project: 'vex*' } } });
    if (path === '/access/fields') return response([{ key: 'name', label: 'Name', type: 'text' }]);
    return response([
      { id: 'w1', name: 'Assigned wedding', projectNumber: 'W-101', projectAssigned: assigned },
      { id: 'w2', name: 'Other wedding', projectNumber: 'W-102', projectAssigned: false },
    ]);
  });
  show(<StaffWorkspace />);
  const mine = (await screen.findByText('Assigned wedding')).closest('article')!;
  const other = screen.getByText('Other wedding').closest('article')!;
  expect(within(mine).getByText('Assigned')).toBeTruthy();
  expect(within(other).getByText('Read only')).toBeTruthy();
  expect(within(other).queryByRole('button')).toBeNull();
  expect(screen.queryByText('Project Assigned')).toBeNull();
  expect(screen.getByRole('button', { name: 'Export assigned' })).toBeTruthy();
  await u.click(screen.getByRole('button', { name: 'Assigned to me (1)' }));
  expect(screen.queryByText('Other wedding')).toBeNull();
  await u.click(screen.getByRole('button', { name: 'All projects (2)' }));
  await u.type(screen.getByRole('searchbox'), 'w-102');
  expect(screen.getByText('Other wedding')).toBeTruthy();
  expect(screen.queryByText('Assigned wedding')).toBeNull();
  await u.clear(screen.getByRole('searchbox'));
  await u.click(screen.getByRole('button', { name: 'Edit' }));
  expect(await screen.findByRole('dialog')).toBeTruthy();
  assigned = false;
  await u.click(screen.getByRole('button', { name: 'Refresh access' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  await u.click(screen.getByRole('button', { name: 'Assigned to me (0)' }));
  expect(screen.getByText(/No projects are assigned/)).toBeTruthy();
  expect(api.post).not.toHaveBeenCalled();
});

it('lets an authorized employee add a service to one existing crew booking', async () => {
  const u = userEvent.setup();
  vi.mocked(api.get).mockImplementation(async (path) =>
    path === '/access/me'
      ? response({ sections: { crew: ['Team Booking'] }, rules: { WEDDING: { crew: 'vs*' } } })
      : response([{
          id: 'event', eventName: 'Wedding', startDate: '2027-01-18',
          bookings: [{ id: 'b', name: 'Crew', role: 'CANDID_PHOTOGRAPHER' }],
        }])
  );
  vi.mocked(api.post).mockResolvedValue(response({}));
  show(<StaffWorkspace />);
  await u.click(await screen.findByRole('button', { name: 'Edit roles for Crew' }));
  const dialog = within(screen.getByRole('dialog'));
  await u.click(dialog.getByRole('checkbox', { name: 'Drone' }));
  await u.click(dialog.getByRole('button', { name: 'Save changes' }));
  expect(api.post).toHaveBeenCalledWith('/access/records', {
    domain: 'WEDDING', section: 'crew', action: 's', id: 'event',
    values: { bookingId: 'b', previousRole: 'CANDID_PHOTOGRAPHER', role: 'CANDID_PHOTOGRAPHER, DRONE' },
  });
});

it('hides actions on work belonging to a read-only project even with All records', async () => {
  vi.mocked(api.get).mockImplementation(async (path) =>
    path === '/access/me'
      ? response({ sections: { crew: ['Team Booking'] }, rules: { WEDDING: { crew: 'vs*' } } })
      : response([
          { id: 'event', eventName: 'Other shoot', readOnly: true, bookings: [{ id: 'b', name: 'Crew' }] },
        ])
  );
  show(<StaffWorkspace />);
  const other = (await screen.findByText('Other shoot')).closest('article')!;
  expect(within(other).getByText('Read only')).toBeTruthy();
  expect(within(other).queryByRole('button')).toBeNull();
});

it('limits staff navigation, hides exports and clears work after access is revoked', async () => {
  const u = userEvent.setup();
  let granted = true;
  vi.mocked(api.get).mockImplementation(async (path) =>
    path === '/access/me'
      ? response({
          sections,
          active: granted,
          rules: { WEDDING: granted ? { tasks: 've' } : {}, FASHION: {} },
        })
      : response([{ id: 'task', title: 'Assigned edit', status: 'TODO' }])
  );
  show(<StaffWorkspace />);
  expect(await screen.findByText('Assigned edit')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Update status' })).toBeTruthy();
  expect(screen.queryByText('Payments')).toBeNull();
  expect(screen.queryByText('Export CSV')).toBeNull();
  expect(screen.queryByText('Fashion')).toBeNull();
  granted = false;
  await u.click(screen.getByRole('button', { name: 'Refresh access' }));
  await waitFor(() => expect(screen.queryByText('Assigned edit')).toBeNull());
  expect(screen.getByText(/No sections are available/)).toBeTruthy();
});

it('signs in with just an email and password', async () => {
  const u = userEvent.setup();
  show(<LoginPage />);
  await u.type(screen.getByLabelText('Email Address'), 'owner@example.invalid');
  await u.type(screen.getByLabelText('Password'), 'test-only');
  expect(screen.queryByText(/authenticator|recovery code/i)).toBeNull();
  await u.click(screen.getByRole('button', { name: 'Sign In to Studio' }));
  expect(login).toHaveBeenCalledWith('owner@example.invalid', 'test-only');
});

it('lets owners fix a missing permission explicitly, even across tabs and departments', async () => {
  const u = userEvent.setup();
  const extra = {
    filler: ['Other', 'v', 'Other'],
    filler2: ['Other 2', 'v', 'Other 2'],
    clients: ['Client records', 'v', 'Clients'],
  };
  vi.mocked(api.get).mockResolvedValue(
    response({
      ...admin,
      sections: { ...sections, ...extra },
      requiredForAdd: { project: 'clients' },
    })
  );
  show(<EmployeeAccess />);
  await u.selectOptions(await screen.findByLabelText('Linked crew profile'), 'crew');
  await u.click(screen.getByLabelText('Project details · Add'));
  await u.click(screen.getByRole('button', { name: 'Fashion' }));
  await u.click(screen.getByRole('button', { name: 'Allow assigned client records' }));
  await u.click(screen.getByRole('button', { name: 'Clients & team' }));
  const clients = screen.getByLabelText('Client records · View') as HTMLInputElement;
  expect(clients.checked).toBe(false);
  await u.click(screen.getByRole('button', { name: /^Wedding$/ }));
  await u.click(screen.getByRole('button', { name: 'Clients & team' }));
  expect((screen.getByLabelText('Client records · View') as HTMLInputElement).checked).toBe(true);
  expect((screen.getByLabelText('Client records · Records') as HTMLSelectElement).value).toBe('assigned');
  expect(api.put).not.toHaveBeenCalled();
});

it('shows who is ready and activates only after an explicit owner confirmation', async () => {
  const u = userEvent.setup();
  const accessProfile = { employeeId: 'crew', revision: 1, rules: { WEDDING: { tasks: 'v' }, FASHION: {} } };
  vi.mocked(api.get).mockResolvedValue(response({ ...admin, users: [{ ...staff, accessProfile }] }));
  show(<EmployeeAccess />);
  await u.click(await screen.findByRole('button', { name: 'Activate staff access' }));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByText(/Ready to use the CRM/)).toBeTruthy();
  expect(dialog.getByText(/crew@example.invalid/)).toBeTruthy();
  expect(dialog.queryByLabelText(/password/i)).toBeNull();
  expect(api.post).not.toHaveBeenCalled();
  await u.click(dialog.getByRole('button', { name: 'Confirm activation' }));
  expect(api.post).toHaveBeenCalledWith('/access/switch', { enabled: true });
});

it('requires only the new employee password when an owner resets staff access', async () => {
  const u = userEvent.setup();
  vi.mocked(api.get).mockResolvedValue(response(admin));
  show(<EmployeeAccess />);
  await u.click(await screen.findByRole('button', { name: 'Reset password' }));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getAllByLabelText(/^New employee password/)).toHaveLength(1);
  await u.type(dialog.getByLabelText(/^New employee password/), 'staff-test-only');
  await u.click(dialog.getByRole('button', { name: 'Change employee password' }));
  expect(api.put).toHaveBeenCalledWith('/access/password/login', { newPassword: 'staff-test-only' });
});

it.each([
  ['suspended', /Staff access is off/],
  ['unlinked', /link this login/],
])('explains why a %s workspace has no sections', async (state, text) => {
  vi.mocked(api.get).mockResolvedValue(response({ state, sections, rules: {}, active: false }));
  show(<StaffWorkspace />);
  expect(await screen.findByText(text)).toBeTruthy();
  expect(api.get).toHaveBeenCalledTimes(1);
});
