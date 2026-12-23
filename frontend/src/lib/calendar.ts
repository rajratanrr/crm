export type CalendarItem = {
  id: string;
  title: string;
  eventName?: string;
  dateKey: string;
  type: 'WEDDING' | 'FASHION';
  kind: 'EVENT' | 'SHOOT' | 'RENTAL';
  subType: string;
  location: string;
  client?: string;
  phone?: string;
  email?: string;
  status: string;
  raw: any;
};

const dayKey = (value: unknown) => value ? String(value).slice(0, 10) : '';

export function rentalClientName(customer?: { fullName?: string; companyName?: string } | null) {
  const name = customer?.fullName?.trim();
  const brand = customer?.companyName?.trim();
  return name && brand && name !== brand ? `${name} (${brand})` : name || brand || '';
}

export function buildCalendarItems(events: any[], bookings: any[], projects: any[]): CalendarItem[] {
  const projectMap = new Map(projects.map(project => [project.id, project]));
  const items: CalendarItem[] = [];
  for (const event of events) {
    if (!event.startDate) continue;
    const project = projectMap.get(event.projectId) || event.project;
    items.push({
      id: `event-${event.id}`, title: project?.name || event.eventName,
      eventName: event.eventName, dateKey: dayKey(event.startDate),
      type: project?.projectType === 'FASHION' || event.eventType === 'FASHION' ? 'FASHION' : 'WEDDING',
      kind: 'EVENT', subType: [event.startTime, event.endTime].filter(Boolean).join(' – ') || event.eventType?.replace(/_/g, ' ') || 'Shoot',
      location: event.venue || event.city || 'Venue to be confirmed',
      client: event.customer?.fullName, phone: event.customer?.phone, email: event.customer?.email,
      status: event.status, raw: event,
    });
  }
  for (const project of projects) {
    if (project.projectType !== 'FASHION' || !project.shootDate) continue;
    if (events.some(event => event.projectId === project.id && dayKey(event.startDate) === dayKey(project.shootDate))) continue;
    items.push({
      id: `shoot-${project.id}`, title: project.name, dateKey: dayKey(project.shootDate), type: 'FASHION', kind: 'SHOOT',
      subType: project.shootType || 'Fashion shoot', location: project.studioLocation || 'Location to be confirmed',
      client: project.customer?.fullName, phone: project.customer?.phone, email: project.customer?.email,
      status: project.status, raw: project,
    });
  }
  for (const booking of bookings) {
    if (!booking.date) continue;
    const project = projectMap.get(booking.projectId) || booking.project;
    // Older rentals can carry an unrelated project ID. The renter takes precedence.
    const client = rentalClientName(booking.customer);
    const projectName = !booking.customerId || project?.customerId === booking.customerId ? project?.name : undefined;
    items.push({
      id: `rental-${booking.id}`, title: client || booking.purpose || projectName || booking.bookedBy || 'Studio rental',
      dateKey: dayKey(booking.date), type: 'FASHION', kind: 'RENTAL',
      subType: [booking.startTime, booking.endTime].filter(Boolean).join(' – ') || 'Studio rental',
      location: booking.studioBay || 'Studio', client,
      phone: booking.customer?.phone, email: booking.customer?.email, status: booking.status, raw: booking,
    });
  }
  return items.sort((a, b) => a.dateKey.localeCompare(b.dateKey) || a.title.localeCompare(b.title));
}
