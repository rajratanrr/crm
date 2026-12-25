export function splitRoles(value?: string | null) {
  const roles = (value || '').split(',').map(role => role.trim()).filter(Boolean);
  return [...new Set(roles)];
}

export type Assignment = {
  id: string;
  employeeId: string;
  employee?: { id: string; name: string };
  role?: string | null;
  notes?: string | null;
  status?: string;
};

export type Shoot = {
  id: string;
  eventName: string;
  projectId?: string | null;
  project?: { name: string };
  customer?: { fullName: string };
  startDate: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
  venue?: string;
  city?: string;
  status?: string;
  assignments?: Assignment[];
};

function bookingStatus(shoot: Shoot, assignment: Assignment, today: string) {
  const statuses = [shoot.status, assignment.status];
  if (statuses.includes('CANCELLED')) return 'Cancelled';
  if (statuses.includes('COMPLETED')) return 'Completed';
  if ((shoot.endDate || shoot.startDate).slice(0, 10) < today) return 'Past';
  return 'Upcoming';
}

export function crewSchedule(events: Shoot[], today: string, showAll?: boolean) {
  const bookings = events.flatMap(event => (event.assignments || []).map(assignment => ({
    event, assignment, status: bookingStatus(event, assignment, today),
    start: event.startDate.slice(0, 10) + (event.startTime || '24:00'),
  })));
  const upcoming = bookings.filter(booking => booking.status === 'Upcoming');
  // Keep the roster useful when the studio has only historical bookings.
  const allDates = showAll ?? upcoming.length === 0;
  const visible = allDates ? bookings : upcoming;
  visible.sort((a, b) => {
    const active = a.status === 'Upcoming';
    if (active !== (b.status === 'Upcoming')) return active ? -1 : 1;
    return active ? a.start.localeCompare(b.start) : b.start.localeCompare(a.start);
  });

  const byEmployee = new Map<string, { name: string; bookings: typeof bookings }>();
  for (const booking of visible) {
    const { employeeId, employee } = booking.assignment;
    const key = employeeId || employee?.id || booking.assignment.id;
    const group = byEmployee.get(key) ?? { name: employee?.name || 'Assigned Crew', bookings: [] };
    group.bookings.push(booking);
    byEmployee.set(key, group);
  }
  return { byEmployee, allDates, upcomingCount: upcoming.length, visibleCount: visible.length, total: bookings.length };
}
