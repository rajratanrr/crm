import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useAutoSync } from '../src/hooks/useAutoSync';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import FashionBookingsPage from '../src/pages/fashion/FashionBookingsPage';
import CalendarPage from '../src/pages/calendar/CalendarPage';
import TeamBookingPage from '../src/pages/team/TeamBookingPage';
import { businessDate } from '../src/lib/finance';
import Sidebar from '../src/components/layout/Sidebar';
import FashionProjectsPage from '../src/pages/fashion/FashionProjectsPage';
import SettingsPage from '../src/pages/SettingsPage';
import InvoicesPage from '../src/pages/invoices/InvoicesPage';
import AllProjectsPage from '../src/pages/projects/AllProjectsPage';
import Deliverables from '../src/wedding/pages/Deliverables';
import WeddingProjects from '../src/wedding/pages/Projects';
import CreateProject from '../src/wedding/pages/CreateProject';
import { projectApi, eventApi, customerApi, employeeApi, fashionBookingApi, modelApi, userAccountApi, invoiceApi, contractApi, paymentApi, leadApi } from '../src/services/api';

const state = vi.hoisted(() => ({
  user: { id: 'owner', name: 'Owner', email: 'owner@example.test', role: 'OWNER' },
  store: {} as any,
}));

vi.mock('../src/hooks/useAutoSync', () => ({ useAutoSync: vi.fn() }));
vi.mock('../src/lib/auth', () => ({ useAuth: () => ({ user: state.user }) }));
vi.mock('../src/wedding/store', () => ({ useStore: () => state.store }));
vi.mock('../src/services/api', async importOriginal => {
  const original = await importOriginal<typeof import('../src/services/api')>();
  const mocked: Record<string, any> = { ...original };
  for (const [key, value] of Object.entries(original)) {
    if (key.endsWith('Api') && value && typeof value === 'object') {
      mocked[key] = Object.fromEntries(Object.keys(value).map(method => [method, vi.fn()]));
    }
  }
  return mocked;
});

const response = (data: any) => ({ data: { success: true, data } });
const today = new Date();
const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
const customer = { id: 'client', fullName: 'Review Couple', phone: '9123456789', clientType: 'WEDDING' };
const wedding = { id: 'wedding', name: 'Review Couple Wedding', projectType: 'WEDDING', status: 'CONFIRMED', customerId: customer.id, customer, budget: 50000 };
const fashion = { id: 'fashion', name: 'Review Brand Campaign', projectType: 'FASHION', customerId: customer.id, customer, budget: 8000, contractAmount: 8000, contractSubtotal: 8000, applyGst: false, status: 'PLANNING', shootDate: date, totalPaid: 2000, studioLocation: 'Meraki Studio', modelAssignments: [], payments: [], deliverables: [] };
const events = ['Sangeet', 'Nikasi', 'Haldi', 'Wedding', 'Reception'].map((eventName, index) => ({
  id: `event-${index}`, projectId: wedding.id, project: wedding, customer, eventName,
  eventType: 'WEDDING', startDate: date, startTime: '10:30', endTime: '18:45', status: 'UPCOMING', venue: 'Jaipur',
  requirements: [{ role: 'Drone', count: 2 }], assignments: [{ id: `assignment-${index}`, employeeId: 'photo', employee: { id: 'photo', name: 'Review Photographer' }, role: 'CANDID_PHOTOGRAPHER' }],
}));

beforeEach(() => {
  vi.resetAllMocks();
  window.scrollTo = vi.fn();
  for (const service of [projectApi, eventApi, customerApi, employeeApi, fashionBookingApi, modelApi, userAccountApi, invoiceApi, contractApi]) {
    for (const method of Object.values(service)) vi.mocked(method).mockResolvedValue(response([]) as any);
  }
  vi.mocked(projectApi.getAll).mockResolvedValue(response([wedding]) as any);
  vi.mocked(customerApi.getAll).mockResolvedValue(response([customer]) as any);
  vi.mocked(eventApi.getCalendar).mockResolvedValue(response(events) as any);
  vi.mocked(eventApi.getAll).mockResolvedValue(response(events) as any);
  state.user.role = 'OWNER';
  state.store = { projects: [], clients: [], team: [], bundles: [], addProject: vi.fn(), updateProject: vi.fn() };
});

afterEach(cleanup);

describe('reported CRM workflows', () => {
  it('removes generic project creation from All Projects', async () => {
    render(<AllProjectsPage />);
    await screen.findByText(wedding.name);
    expect(screen.queryByRole('button', { name: /New Project/ })).toBeNull();
  });

  it('loads wedding contacts and booked crew alongside paginated payment history', async () => {
    const { useStore } = await vi.importActual<any>('../src/wedding/store');
    vi.mocked(leadApi.getAll).mockResolvedValue(response([]) as any);
    vi.mocked(projectApi.getAll).mockResolvedValue(response([{ ...wedding, events, totalPaid: 1000 }]) as any);
    vi.mocked(paymentApi.getAll).mockImplementation(async ({ page }) => ({
      data: { pagination: { pages: 2 }, data: [{ id: String(page), projectId: wedding.id, domain: 'WEDDING', amount: 500, paymentStatus: 'DONE' }] },
    }) as any);
    localStorage.setItem('token', 'test-session');
    localStorage.setItem('user', JSON.stringify(state.user));
    try {
      await useStore.getState().fetchFromDb();
      const { projects, clients, payments } = useStore.getState();
      expect(clients[0].phone).toBe(customer.phone);
      expect(projects[0].events[0].assignments[0].employeeName).toBe('Review Photographer');
      expect(projects[0].events[0].requirements).toEqual([{ role: 'Drone', count: 2 }]);
      expect(payments).toHaveLength(2);
    } finally {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
    }
  });

  it('never starts the wedding owner sync on a staff session', async () => {
    const { useStore } = await vi.importActual<any>('../src/wedding/store');
    localStorage.setItem('token', 'test-session');
    localStorage.setItem('user', JSON.stringify({ ...state.user, role: 'MANAGER' }));
    try {
      await useStore.getState().fetchFromDb();
      expect(customerApi.getAll).not.toHaveBeenCalled();
      expect(projectApi.getAll).not.toHaveBeenCalled();
      expect(paymentApi.getAll).not.toHaveBeenCalled();
    } finally {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
    }
  });

  it('opens every event from +more with project names, contact information and crew details', async () => {
    const user = userEvent.setup();
    render(<CalendarPage initialFilter="WEDDING" />);
    await user.click(await screen.findByRole('button', { name: /\+2 more/ }));
    const agenda = await screen.findByRole('dialog');
    expect(agenda.textContent).toContain('(5 items)');
    for (const event of events) expect(agenda.textContent).toContain(event.eventName);
    expect(within(agenda).getAllByText(wedding.name)).toHaveLength(5);
    expect(agenda.textContent).toContain(customer.phone);
    expect(agenda.textContent).toContain('Drone ×2');
    expect(agenda.textContent).toContain('Review Photographer (CANDID PHOTOGRAPHER)');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('filters wedding cards by project, couple in either order, contact, venue and date', async () => {
    state.store.clients = [{ id: 'pair', brideName: 'Riya', groomName: 'Arjun', phone: '91234 56789' }];
    const project = { ...wedding, name: 'Winter celebration', clientId: 'pair', venue: 'Lake Palace', weddingDate: '2027-01-12' };
    state.store.projects = [project, { ...wedding, id: 'second', name: 'Beach wedding' }, fashion];
    const user = userEvent.setup();
    const onEdit = vi.fn();
    render(<WeddingProjects onEdit={onEdit} onCreate={vi.fn()} />);
    const search = screen.getByRole('searchbox', { name: 'Search wedding projects' });
    for (const query of ['winTer', 'Arjun and RIYA', '34567', 'lake', '2027-01']) {
      await user.clear(search);
      await user.type(search, query);
      expect(screen.getByRole('status').textContent).toBe('1 of 2 projects');
      expect(screen.getByText(project.name)).toBeTruthy();
      expect(screen.queryByText('Beach wedding')).toBeNull();
    }
    await user.click(screen.getByRole('button', { name: 'Edit Winter celebration' }));
    expect(onEdit).toHaveBeenCalledWith(project);
    await user.type(search, 'xyz');
    expect(screen.getByText('No wedding projects match your search.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByText('Beach wedding')).toBeTruthy();
    expect(screen.queryByText(fashion.name)).toBeNull();
  });

  it('searches wedding deliverables and automatically reveals matching items', async () => {
    state.store.projects = [
      { id: 'w1', name: 'Couple One', projectType: 'WEDDING', deliverables: [{ id: 'd1', name: 'Heirloom album', notes: 'Heirloom album', status: 'PENDING' }] },
      { id: 'w2', name: 'Couple Two', projectType: 'WEDDING', deliverables: [{ id: 'd2', name: 'Highlight film', status: 'PENDING' }] },
    ];
    const user = userEvent.setup();
    render(<Deliverables />);
    await user.type(screen.getByRole('searchbox', { name: 'Search deliverables' }), 'heirloom');
    expect(screen.getByText('Heirloom album')).toBeTruthy();
    expect(screen.queryByText('Couple Two')).toBeNull();
    await user.clear(screen.getByRole('searchbox'));
    await user.type(screen.getByRole('searchbox'), 'no such album');
    expect(screen.getByRole('status').textContent).toContain('No deliverables match');
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByText('Couple Two')).toBeTruthy();
  });

  it('groups each employee’s shoots by date and time, with roles and removal scoped to each booking', async ({ onTestFinished }) => {
    const shoot = (id: string, eventName: string, startDate: string, startTime: string, role: string, employeeId = 'one') => ({
      ...events[0], id, eventName, startDate, startTime, endTime: '19:00',
      assignments: [{ id: 'assignment-' + id, employeeId, employee: { id: employeeId, name: 'Tarun' }, role }],
    });
    const today = businessDate();
    const bookings = [
      shoot('later', 'Reception', '2099-04-17', '16:00', 'EDITOR'),
      shoot('pm', 'Sangeet', today, '15:00', 'VIDEOGRAPHER'),
      shoot('am', 'Haldi', today, '08:00', 'CANDID_PHOTOGRAPHER, DRONE'),
      shoot('other', 'Wedding', '2099-05-20', '16:00', 'EDITOR', 'two'),
      shoot('past', 'Past event', '2020-01-01', '12:00', 'EDITOR'),
      { ...shoot('cancelled', 'Cancelled event', '2099-02-02', '12:00', 'EDITOR'), status: 'CANCELLED' },
    ];
    vi.mocked(eventApi.getAll).mockResolvedValue(response(bookings) as any);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    onTestFinished(() => { confirm.mockRestore(); });
    const user = userEvent.setup();
    render(<TeamBookingPage />);
    const table = within(await screen.findByRole('table', { name: 'Shoot schedule by crew member' }));
    expect(table.getAllByRole('rowheader')).toHaveLength(2);
    const row = within(table.getByText('Haldi').closest('tr')!);
    expect(row.getAllByText('Tarun')).toHaveLength(1);
    const cards = row.getAllByRole('listitem');
    expect(cards).toHaveLength(3);
    expect(within(cards[0]).getByText('CANDID PHOTOGRAPHER')).toBeTruthy();
    expect(within(cards[0]).getByText('DRONE')).toBeTruthy();
    expect(cards[0].textContent).toContain('08:00 – 19:00');
    expect(within(cards[1]).getByText('Sangeet')).toBeTruthy();
    expect(within(cards[1]).getByText('VIDEOGRAPHER')).toBeTruthy();
    expect(within(cards[2]).getByText('Reception')).toBeTruthy();
    expect(table.queryByText('Past event')).toBeNull();
    expect(table.queryByText('Cancelled event')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'All dates' }));
    expect(row.getByText('Past event')).toBeTruthy();
    expect(row.getByText('Cancelled event')).toBeTruthy();
    vi.mocked(eventApi.getAll).mockResolvedValue(response(bookings.filter(b => b.id !== 'pm')) as any);
    await user.click(row.getByRole('button', { name: /Unassign Tarun from Sangeet/ }));
    expect(eventApi.removeAssignment).toHaveBeenCalledWith('pm', 'assignment-pm');
    await waitFor(() => expect(row.queryByText('Sangeet')).toBeNull());
    expect(row.getByText('Haldi')).toBeTruthy();
    expect(row.getByText('Reception')).toBeTruthy();
  });

  it('clears a deleted project and event from an open crew picker while keeping standalone events', async () => {
    const user = userEvent.setup();
    render(<TeamBookingPage />);
    await user.click(await screen.findByRole('button', { name: /Book Crew Member/ }));
    const modal = within(screen.getByRole('dialog'));
    const [project, event] = modal.getAllByRole('combobox') as HTMLSelectElement[];
    await user.selectOptions(project, wedding.id);
    await user.selectOptions(event, events[0].id);
    expect(event.value).toBe(events[0].id);
    const standalone = { ...events[1], id: 'single', projectId: null, project: null, eventName: 'Standalone' };
    vi.mocked(projectApi.getAll).mockResolvedValue(response([]) as any);
    vi.mocked(eventApi.getAll).mockResolvedValue(response([standalone]) as any);
    const refresh = vi.mocked(useAutoSync).mock.lastCall![0];
    await act(async () => { await refresh(); });
    expect(project.value).toBe('');
    expect(event.value).toBe('');
    expect(modal.queryByRole('option', { name: /Sangeet/ })).toBeNull();
    expect(modal.getByRole('option', { name: /Standalone/ })).toBeTruthy();
  });

  it('keeps the wedding visible when project deletion fails', async () => {
    const { useStore } = await vi.importActual<any>('../src/wedding/store');
    useStore.setState({ projects: [wedding] });
    vi.mocked(projectApi.delete).mockRejectedValueOnce(new Error('Delete failed'));
    await expect(useStore.getState().deleteProject(wedding.id)).rejects.toThrow('Delete failed');
    expect(useStore.getState().projects).toEqual([wedding]);
    await useStore.getState().deleteProject(wedding.id);
    expect(useStore.getState().projects).toEqual([]);
  });

  it('adds Drone to one date without replacing the original role, notes or other bookings', async () => {
    const user = userEvent.setup();
    const booked = {
      ...events[0].assignments[0], role: 'PHOTOGRAPHER, Custom service', notes: 'Meet by the gate',
    };
    const shoot = { ...events[0], assignments: [booked] };
    vi.mocked(eventApi.getAll).mockResolvedValue(response([shoot, events[1]]) as any);
    render(<TeamBookingPage />);
    await user.click(await screen.findByRole('button', { name: /Edit booking for Review Photographer at Sangeet/ }));
    const modal = within(screen.getByRole('dialog', { name: 'Edit crew booking' }));
    expect(modal.queryByRole('combobox')).toBeNull();
    expect((modal.getByLabelText('Notes for Review Photographer') as HTMLTextAreaElement).value).toBe(booked.notes);
    const box = (name: string) => modal.getByRole('checkbox', { name }) as HTMLInputElement;
    expect(box('PHOTOGRAPHER').checked).toBe(true);
    expect(box('Custom service').checked).toBe(true);
    await user.click(box('Custom service'));
    await user.click(box('Custom service'));
    await user.click(box('Drone'));
    expect(box('Drone Editor').checked).toBe(false);
    const refresh = vi.mocked(useAutoSync).mock.lastCall![0];
    await act(async () => { await refresh(); });
    expect(box('Drone').checked).toBe(true);
    const updated = { ...booked, role: booked.role + ', DRONE' };
    vi.mocked(eventApi.saveAssignments).mockResolvedValue(response([updated]) as any);
    vi.mocked(eventApi.getAll).mockResolvedValue(response([{ ...shoot, assignments: [updated] }, events[1]]) as any);
    await user.click(modal.getByRole('button', { name: 'Save changes' }));
    expect(eventApi.saveAssignments).toHaveBeenCalledWith(shoot.id, [{
      employeeId: booked.employeeId, role: updated.role, notes: booked.notes,
      previous: { id: booked.id, role: booked.role, notes: booked.notes },
    }]);
    expect(eventApi.removeAssignment).not.toHaveBeenCalled();
    const table = within(screen.getByRole('table'));
    expect(within(table.getByText('Sangeet').closest('li')!).getByText('DRONE')).toBeTruthy();
    expect(within(table.getByText('Nikasi').closest('li')!).queryByText('DRONE')).toBeNull();
    expect(table.getAllByRole('rowheader')).toHaveLength(1);
  });

  it('adds a separate drone operator to the same shoot and keeps the existing notes private', async () => {
    const user = userEvent.setup();
    const booked = { ...events[0].assignments[0], notes: 'Camera instructions' };
    const shoot = { ...events[0], assignments: [booked] };
    vi.mocked(eventApi.getAll).mockResolvedValue(response([shoot]) as any);
    vi.mocked(employeeApi.getAll).mockResolvedValue(response([
      { ...booked.employee, isActive: true },
      { id: 'pilot', name: 'Operator', role: 'DRONE', isActive: true },
    ]) as any);
    render(<TeamBookingPage />);
    await user.click(await screen.findByRole('button', { name: /Edit booking/ }));
    const modal = within(screen.getByRole('dialog'));
    await user.click(modal.getByRole('button', { name: 'Add another crew member' }));
    expect(modal.queryByRole('checkbox', { name: /Review Photographer/ })).toBeNull();
    await user.click(modal.getByRole('checkbox', { name: /Operator/ }));
    await user.click(modal.getByRole('button', { name: /Done/ }));
    await user.type(modal.getByLabelText('Notes for new crew'), 'Bring batteries');
    vi.mocked(eventApi.saveAssignments).mockRejectedValueOnce(new Error('offline'));
    await user.click(modal.getByRole('button', { name: 'Save changes' }));
    expect(await modal.findByRole('alert')).toBeTruthy();
    expect((modal.getByLabelText('Notes for new crew') as HTMLTextAreaElement).value).toBe('Bring batteries');
    await user.click(modal.getByRole('button', { name: 'Save changes' }));
    expect(eventApi.saveAssignments).toHaveBeenLastCalledWith(shoot.id, [
      { employeeId: booked.employeeId, role: booked.role, notes: booked.notes,
        previous: { id: booked.id, role: booked.role, notes: booked.notes } },
      { employeeId: 'pilot', role: 'DRONE', notes: 'Bring batteries', previous: null },
    ]);
    expect(eventApi.removeAssignment).not.toHaveBeenCalled();
  });

  it('blocks a removed booking during editing and starts the next booking with an empty form', async () => {
    const user = userEvent.setup();
    render(<TeamBookingPage />);
    await user.click(await screen.findByRole('button', { name: /Edit booking .* at Sangeet/ }));
    const modal = within(screen.getByRole('dialog'));
    const save = modal.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement;
    await user.click(modal.getByRole('checkbox', { name: 'Candid Photographer' }));
    expect(save.disabled).toBe(true);
    await user.click(modal.getByRole('checkbox', { name: 'Drone' }));
    expect(save.disabled).toBe(false);
    vi.mocked(eventApi.getAll).mockResolvedValue(response([{ ...events[0], assignments: [] }]) as any);
    const refresh = vi.mocked(useAutoSync).mock.lastCall![0];
    await act(async () => { await refresh(); });
    expect(save.disabled).toBe(true);
    expect(modal.getByRole('alert').textContent).toMatch(/removed/);
    await user.click(modal.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: /Book Crew Member/ }));
    const next = within(screen.getByRole('dialog'));
    expect((next.getAllByRole('combobox')[1] as HTMLSelectElement).value).toBe('');
    expect(next.queryByRole('checkbox', { name: 'Drone' })).toBeNull();
    expect(eventApi.saveAssignments).not.toHaveBeenCalled();
    expect(eventApi.removeAssignment).not.toHaveBeenCalled();
  });

  it('loads the saved booking when picking existing crew and uses separate roles for new crew', async () => {
    const crew = [
      { id: 'photo', name: 'Review Photographer', role: 'OTHER', isActive: true },
      { id: 'video', name: 'Review Videographer', role: 'CINEMATIC_VIDEOGRAPHER', isActive: true },
    ];
    vi.mocked(employeeApi.getAll).mockResolvedValue(response(crew) as any);
    const user = userEvent.setup();
    render(<TeamBookingPage />);
    await screen.findByText('Review Videographer');
    await user.click(screen.getByRole('button', { name: /Book Crew Member/ }));
    const modal = within(screen.getByRole('dialog'));
    await user.selectOptions(modal.getAllByRole('combobox')[1], events[0].id);
    await user.click(modal.getByRole('button', { name: /Select crew members/ }));
    await user.click(modal.getByRole('checkbox', { name: /Review Photographer/ }));
    await user.click(modal.getByRole('checkbox', { name: /Review Videographer/ }));
    await user.click(modal.getByRole('button', { name: /Done \(2 selected\)/ }));
    const photographerRoles = within(modal.getByRole('group', { name: 'Roles for Review Photographer *' }));
    await user.click(photographerRoles.getByRole('checkbox', { name: 'Drone', exact: true }));
    await user.click(modal.getByRole('button', { name: /Confirm Shoot Booking/ }));
    await waitFor(() => expect(eventApi.saveAssignments).toHaveBeenCalledWith(events[0].id, [
      { employeeId: 'photo', role: 'CANDID_PHOTOGRAPHER, DRONE', notes: null,
        previous: { id: 'assignment-0', role: 'CANDID_PHOTOGRAPHER', notes: null } },
      { employeeId: 'video', role: 'CINEMATIC_VIDEOGRAPHER', notes: '', previous: null },
    ]));
  });

  it('opens the studio rental calendar from both desktop and mobile Fashion menus', () => {
    render(<MemoryRouter><Sidebar /></MemoryRouter>);
    const menus = screen.getAllByRole('navigation');
    expect(menus).toHaveLength(2);
    for (const menu of menus) {
      expect(within(menu).getByRole('link', { name: 'Fashion Shoots' }).getAttribute('href')).toBe('/fashion/projects');
      expect(within(menu).getByRole('link', { name: 'Studio Calendar' }).getAttribute('href')).toBe('/fashion/bookings');
    }
  });

  it('shows fashion shoots without rentals and lets the studio calendar filter both kinds', async () => {
    vi.mocked(projectApi.getAll).mockResolvedValue(response([fashion]) as any);
    vi.mocked(fashionBookingApi.getAll).mockResolvedValue(response([{ id: 'rental', date, studioBay: '2nd Floor', purpose: 'Independent rental', status: 'CONFIRMED' }]) as any);
    const user = userEvent.setup();
    render(<MemoryRouter><FashionBookingsPage /></MemoryRouter>);
    expect(await screen.findByRole('link', { name: 'View shoot' })).toBeTruthy();
    expect(screen.getAllByText('Independent rental')).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Shoot calendar' }));
    expect(screen.queryByText('Independent rental')).toBeNull();
    expect(screen.getByRole('link', { name: 'View shoot' }).getAttribute('href')).toContain('projectId=fashion');
    await user.click(screen.getByRole('button', { name: 'Studio rentals' }));
    expect(screen.queryByRole('link', { name: 'View shoot' })).toBeNull();
    expect(screen.getAllByText('Independent rental')).toHaveLength(2);
  });

  it('books the chosen rental client without inheriting a campaign and clears the shoot on client changes', async () => {
    const renter = { id: 'renter', fullName: 'Test Renter', companyName: 'Test Renter' };
    const campaign = { ...fashion, shootDate: null };
    vi.mocked(projectApi.getAll).mockResolvedValue(response([campaign]) as any);
    vi.mocked(customerApi.getAll).mockResolvedValue(response([customer, renter]) as any);
    const user = userEvent.setup();
    render(<MemoryRouter><FashionBookingsPage /></MemoryRouter>);
    await user.click(await screen.findByRole('button', { name: 'Book this day' }));
    const client = screen.getByLabelText('Client / Brand') as HTMLSelectElement;
    expect(client.value).toBe('');
    await user.selectOptions(client, customer.id);
    await user.selectOptions(screen.getByLabelText('Linked shoot (optional)'), campaign.id);
    await user.selectOptions(client, renter.id);
    expect(screen.queryByRole('option', { name: campaign.name })).toBeNull();
    const existing = { id: 'old', date, studioBay: '2nd Floor', customerId: renter.id, customer: renter, projectId: campaign.id, project: campaign, status: 'CONFIRMED' };
    vi.mocked(fashionBookingApi.getAll).mockResolvedValue(response([existing]) as any);
    await user.click(screen.getByRole('button', { name: 'Save Booking' }));
    expect(fashionBookingApi.create).toHaveBeenCalledWith(expect.objectContaining({ date, customerId: renter.id, projectId: null }));
    expect(await screen.findAllByText(renter.fullName)).toHaveLength(2);
    expect(screen.queryByText(campaign.name)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Edit rental for Test Renter' }));
    await user.click(screen.getByRole('button', { name: 'Save Booking' }));
    expect(fashionBookingApi.update).toHaveBeenCalledWith(existing.id, expect.objectContaining({ customerId: renter.id, projectId: null }));
  });

  it('tells the user when a chosen shoot became unavailable but the rental was saved', async ({ onTestFinished }) => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    onTestFinished(() => { vi.unstubAllGlobals(); });
    vi.mocked(projectApi.getAll).mockResolvedValue(response([fashion]) as any);
    vi.mocked(fashionBookingApi.create).mockResolvedValue(response({ customerId: customer.id, projectId: null }) as any);
    const user = userEvent.setup();
    render(<MemoryRouter><Toaster /><FashionBookingsPage /></MemoryRouter>);
    await user.click(await screen.findByRole('button', { name: 'Book this day' }));
    await user.selectOptions(screen.getByLabelText('Client / Brand'), customer.id);
    await user.selectOptions(screen.getByLabelText('Linked shoot (optional)'), fashion.id);
    await user.click(screen.getByRole('button', { name: 'Save Booking' }));
    expect(fashionBookingApi.create).toHaveBeenCalledWith(expect.objectContaining({ customerId: customer.id, projectId: fashion.id }));
    expect(await screen.findByText(/Rental saved without a shoot/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save Booking' })).toBeNull();
  });

  it('shows a rental on its saved date and removes only the confirmed cancellation', async ({ onTestFinished }) => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    onTestFinished(() => confirm.mockRestore());
    const booking = { id: 'meraki', date: '2030-04-09', studioBay: 'Meraki', purpose: 'Lookbook', status: 'CONFIRMED', cost: 5000 };
    const user = userEvent.setup();
    render(<MemoryRouter><FashionBookingsPage /></MemoryRouter>);
    await user.click(await screen.findByRole('button', { name: 'Shoot calendar' }));
    await user.click(await screen.findByRole('button', { name: 'Book this day' }));
    await user.selectOptions(screen.getByLabelText(/Studio Bay/), booking.studioBay);
    fireEvent.change(screen.getByLabelText('Date *'), { target: { value: booking.date } });
    await user.type(screen.getByLabelText(/Rental Cost/), String(booking.cost));
    await user.type(screen.getByLabelText('Purpose / Shoot Details'), booking.purpose);
    vi.mocked(fashionBookingApi.getAll).mockResolvedValue(response([booking]) as any);
    await user.click(screen.getByRole('button', { name: 'Save Booking' }));
    expect(fashionBookingApi.create).toHaveBeenCalledWith(expect.objectContaining({
      studioBay: 'Meraki', date: booking.date, cost: 5000, purpose: 'Lookbook', projectId: null, customerId: null,
    }));
    expect(await screen.findByRole('heading', { name: '9 April 2030' })).toBeTruthy();
    const cancel = await screen.findByRole('button', { name: 'Cancel rental for Lookbook' });
    await user.click(cancel);
    expect(fashionBookingApi.delete).not.toHaveBeenCalled();
    vi.mocked(fashionBookingApi.getAll).mockResolvedValue(response([]) as any);
    await user.click(cancel);
    expect(fashionBookingApi.delete).toHaveBeenCalledWith(booking.id);
    await waitFor(() => expect(screen.queryByText('Lookbook')).toBeNull());
  });

  it('keeps shoots and existing reservations on the shared calendar without a rental form', async () => {
    vi.mocked(projectApi.getAll).mockResolvedValue(response([fashion]) as any);
    vi.mocked(fashionBookingApi.getAll).mockResolvedValue(response([{
      id: 'rental', date, studioBay: '2nd Floor', customerId: 'renter',
      customer: { fullName: 'Existing renter' }, projectId: fashion.id, status: 'CONFIRMED',
    }]) as any);
    render(<MemoryRouter><CalendarPage initialFilter="FASHION" /></MemoryRouter>);
    expect(await screen.findByText(fashion.name)).toBeTruthy();
    expect(screen.getByText('Existing renter')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Book Studio Rental/ })).toBeNull();
  });

  it('saves GST, reloads the saved checkbox and keeps the entered base amount unchanged', async () => {
    let saved = { ...fashion };
    vi.mocked(projectApi.getAll).mockImplementation(async () => response([saved]) as any);
    vi.mocked(projectApi.getOne).mockImplementation(async () => response(saved) as any);
    vi.mocked(projectApi.update).mockImplementation(async (_id, body) => {
      const total = body.contractSubtotal + (body.applyGst ? 1440 : 0);
      saved = { ...saved, ...body, budget: total, contractAmount: total };
      return response(saved) as any;
    });
    const user = userEvent.setup();
    render(<MemoryRouter><FashionProjectsPage /></MemoryRouter>);
    await screen.findByText(fashion.name);
    await user.click(screen.getByRole('button', { name: `Edit ${fashion.name}` }));
    const modal = within(await screen.findByRole('dialog'));
    expect(modal.getByDisplayValue('8000')).toBeTruthy();
    await user.click(modal.getByRole('checkbox', { name: 'Apply 18% GST' }));
    expect(modal.getAllByText('₹9,440').length).toBeGreaterThan(0);
    expect(modal.getByText('₹7,440')).toBeTruthy();
    await user.click(modal.getByRole('button', { name: /Save Changes/ }));
    await waitFor(() => expect(projectApi.update).toHaveBeenCalledWith(fashion.id, expect.objectContaining({ applyGst: true, budget: 8000, contractSubtotal: 8000 })));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(screen.getByRole('button', { name: `Edit ${fashion.name}` }));
    const reopened = within(await screen.findByRole('dialog'));
    expect((reopened.getByRole('checkbox', { name: 'Apply 18% GST' }) as HTMLInputElement).checked).toBe(true);
    expect(reopened.getByDisplayValue('8000')).toBeTruthy();
  });

  it('creates invoices using saved contract tax without applying GST twice', async () => {
    vi.mocked(contractApi.getAll).mockResolvedValue(response([{ id: 'contract', customerId: customer.id, customer, contractNumber: 'CON-TEST', subtotal: 8000, tax: 1440, discount: 0, finalAmount: 9440 }]) as any);
    const user = userEvent.setup();
    render(<InvoicesPage />);
    await user.click(await screen.findByRole('button', { name: 'Create Invoice' }));
    const modal = within(screen.getByRole('dialog'));
    await user.selectOptions(modal.getAllByRole('combobox')[0], 'contract');
    expect(modal.getByDisplayValue('8000')).toBeTruthy();
    expect(modal.getByDisplayValue('1440')).toBeTruthy();
    expect(modal.getByText('₹9,440')).toBeTruthy();
    await user.click(modal.getByRole('button', { name: 'Save Invoice' }));
    await waitFor(() => expect(invoiceApi.create).toHaveBeenCalledWith(expect.objectContaining({ subtotal: 8000, tax: 1440, discount: 0 })));
  });

  it('creates employee login details using the current website URL and an eight-character minimum', async () => {
    const user = userEvent.setup();
    render(<SettingsPage />);
    await user.click(screen.getByRole('button', { name: /Add Employee Login/ }));
    const modal = within(screen.getByRole('dialog'));
    await user.type(modal.getByPlaceholderText('e.g. Rahul Verma'), 'Review Employee');
    await user.type(modal.getByPlaceholderText('e.g. rahul@studiocrm.com'), 'employee@example.test');
    const password = modal.getByPlaceholderText('Set an initial password') as HTMLInputElement;
    expect(password.minLength).toBe(8);
    await user.type(password, 'ReviewOnly123!');
    await user.click(modal.getByRole('button', { name: 'Create Account' }));
    await waitFor(() => expect(userAccountApi.create).toHaveBeenCalledWith(expect.objectContaining({ email: 'employee@example.test', password: 'ReviewOnly123!' })));
    expect((await screen.findAllByText('http://crm.test/login')).length).toBeGreaterThan(0);
  });

  it('reopens wedding contact and requirements and keeps the editor open when saving fails', async () => {
    const updateProject = vi.fn().mockRejectedValue(new Error('Database unavailable'));
    state.store.updateProject = updateProject;
    const onDone = vi.fn();
    const project = { ...wedding, clientId: customer.id, clientPhone: customer.phone, totalBudget: 50000, amountPaid: 1000, brideName: 'Review Bride', groomName: 'Review Groom', deliverables: [], events: [{ id: 'event', name: 'Wedding', date, startTime: '10:30', endTime: '18:45', venue: 'Jaipur', requirements: [{ role: 'Drone', count: 2 }], assignments: [{ employeeName: 'Review Photographer', role: 'CANDID_PHOTOGRAPHER' }] }] };
    const user = userEvent.setup();
    render(<CreateProject project={project} onDone={onDone} />);
    expect(screen.getByDisplayValue(customer.phone)).toBeTruthy();
    expect(screen.getByText('Drone')).toBeTruthy();
    expect(screen.getByText(/Review Photographer \(CANDID PHOTOGRAPHER\)/)).toBeTruthy();
    await user.click(screen.getAllByRole('button', { name: 'Save Project' })[0]);
    expect(await screen.findByText('Database unavailable')).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
    expect(updateProject).toHaveBeenCalledWith(wedding.id, expect.objectContaining({ clientPhone: customer.phone, events: expect.arrayContaining([expect.objectContaining({ requirements: [{ role: 'Drone', count: 2 }] })]) }));
  });
});
