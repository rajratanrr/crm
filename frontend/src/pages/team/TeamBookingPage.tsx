import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  Users,
  Search,
  Plus,
  MapPin,
  Calendar,
  CheckCircle2,
  Phone,
  Mail,
  Camera,
  Pencil,
  Trash2,
} from 'lucide-react';
import { employeeApi, eventApi, projectApi } from '../../services/api';
import { formatDate } from '../../lib/utils';
import { businessDate } from '../../lib/finance';
import { crewSchedule, splitRoles, type Assignment, type Shoot } from './crewSchedule';
import CrewBookingDialog, { type BookingStart } from './CrewBookingDialog';
import toast from 'react-hot-toast';
import { useAutoSync } from '../../hooks/useAutoSync';

export default function TeamBookingPage() {
  const [employees, setEmployees] = useState<any[]>([]);
  const [events, setEvents] = useState<Shoot[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAll, setShowAll] = useState<boolean>();
  const [search, setSearch] = useState('');
  const [selectedRole, setSelectedRole] = useState<string>('ALL');
  const [dialog, setDialog] = useState<BookingStart | null>(null);

  const latestLoad = useRef(0);
  const loadData = async () => {
    const request = ++latestLoad.current;
    try {
      const [empRes, evtRes, projRes] = await Promise.all([
        employeeApi.getAll({ domain: 'WEDDING' }),
        eventApi.getAll(),
        projectApi.getAll({ type: 'WEDDING' }),
      ]);

      if (request !== latestLoad.current) return;
      const allProjects = projRes.data?.data || [];
      const weddingProjects = allProjects.filter(
        (p: any) =>
          p.projectType === 'WEDDING' ||
          (!p.projectType &&
            !p.name?.toLowerCase().includes('shoot') &&
            !p.name?.toLowerCase().includes('garment'))
      );
      const weddingProjectIds = new Set(weddingProjects.map((p: any) => p.id));
      const allEvents = evtRes.data?.data || [];
      const weddingEvents = allEvents.filter(
        (ev: any) => !ev.projectId || weddingProjectIds.has(ev.projectId)
      );

      setEmployees(empRes.data?.data || []);
      setEvents(weddingEvents);
      setProjects(weddingProjects);
    } catch (err) {
      console.error('Failed to load team booking data', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openBooking = (start: BookingStart) => {
    setDialog(start);
    loadData();
  };

  useAutoSync(loadData);

  const today = businessDate();
  const schedule = useMemo(() => crewSchedule(events, today, showAll), [events, today, showAll]);

  const handleSaved = (eventId: string, saved: Assignment[]) => {
    setDialog(null);
    const changes = new Set(saved.map(assignment => assignment.employeeId));
    setEvents(current => current.map(event => {
      if (event.id !== eventId) return event;
      const others = (event.assignments || []).filter(a => !changes.has(a.employeeId));
      return { ...event, assignments: [...others, ...saved] };
    }));
    loadData();
  };

  const handleRemoveAssignment = async (eventId: string, assignmentId: string) => {
    if (!confirm('Remove this crew assignment?')) return;
    try {
      await eventApi.removeAssignment(eventId, assignmentId);
      toast.success('Assignment removed');
      loadData();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to remove');
    }
  };

  const filteredEmployees = employees.filter((emp) => {
    const matchesSearch =
      emp.name?.toLowerCase().includes(search.toLowerCase()) ||
      emp.specialization?.toLowerCase().includes(search.toLowerCase()) ||
      emp.role?.toLowerCase().includes(search.toLowerCase());
    const matchesRole = selectedRole === 'ALL' || emp.role === selectedRole;
    return matchesSearch && matchesRole;
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-gray-900">
              Team Booking & Shoot Rosters
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#FAF5EB] text-[#9A7318] border border-[#C59B27]/30">
              Studio Crew
            </span>
          </div>
          <p className="text-sm text-gray-500 mt-0.5">
            Schedule photographers, videographers, editors & crew to Wedding & Fashion shoots
          </p>
        </div>
        <button
          onClick={() => openBooking({})}
          className="flex items-center gap-2 px-4 py-2.5 bg-[#C59B27] hover:bg-[#B3891F] text-white rounded-xl text-sm font-semibold shadow-sm shadow-[#C59B27]/20 transition-colors"
        >
          <Plus className="w-4 h-4" /> Book Crew Member
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm flex items-center gap-4">
          <div className="w-10 h-10 rounded-lg bg-amber-50 border border-amber-100 flex items-center justify-center text-amber-600">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-gray-500">Total Crew</p>
            <p className="text-lg font-bold text-gray-900">{employees.length}</p>
          </div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm flex items-center gap-4">
          <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-gray-500">Active Shoot Bookings</p>
            <p className="text-lg font-bold text-gray-900">{schedule.upcomingCount}</p>
          </div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm flex items-center gap-4">
          <div className="w-10 h-10 rounded-lg bg-purple-50 border border-purple-100 flex items-center justify-center text-purple-600">
            <Camera className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-gray-500">Photographers</p>
            <p className="text-lg font-bold text-gray-900">
              {employees.filter((e) => e.role === 'PHOTOGRAPHER').length}
            </p>
          </div>
        </div>
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm flex items-center gap-4">
          <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600">
            <Calendar className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-gray-500">Scheduled Events</p>
            <p className="text-lg font-bold text-gray-900">{events.length}</p>
          </div>
        </div>
      </div>

      {/* Roster & Scheduled Assignments Tabs */}
      <div className="space-y-4">
        <section aria-label="Shoot assignments" className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="p-4 border-b border-gray-100 bg-gray-50/50 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <CalendarDays className="w-4 h-4 text-[#C59B27]" />
              <h2 className="text-sm font-bold text-gray-900">Shoot Assignments</h2>
              <span className="text-xs text-gray-500">
                {schedule.byEmployee.size} crew · {schedule.visibleCount} {schedule.visibleCount === 1 ? 'booking' : 'bookings'}
              </span>
            </div>
            <div className="inline-flex gap-1 rounded-lg bg-gray-100 p-1" role="group" aria-label="Assignment dates">
              {['Upcoming', 'All dates'].map(label => {
                const all = label === 'All dates';
                const selected = schedule.allDates === all;
                return (
                  <button key={label} type="button" aria-pressed={selected} onClick={() => setShowAll(all)}
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold ${selected ? 'bg-white text-[#89630E] shadow-sm' : 'text-gray-600 hover:text-gray-900'}`}>
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {loading ? (
            <p className="p-8 text-center text-sm text-gray-500">Loading assignments…</p>
          ) : schedule.visibleCount === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm text-gray-500">
                {schedule.total ? 'No upcoming assignments. Select All dates to see earlier bookings.' : 'No crew assignments recorded yet.'}
              </p>
              <button onClick={() => openBooking({})} className="mt-2 text-xs font-semibold text-[#9A7318] hover:underline">
                + Assign crew
              </button>
            </div>
          ) : (
            <table aria-label="Shoot schedule by crew member" className="w-full table-fixed text-left">
              <thead className="hidden sm:table-header-group">
                <tr className="border-b border-gray-100 text-[11px] font-semibold text-gray-500 uppercase tracking-wider">
                  <th scope="col" className="w-44 py-3 px-4">Crew member</th>
                  <th scope="col" className="py-3 px-4">Shoot dates &amp; assigned roles</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 text-xs">
                {Array.from(schedule.byEmployee, ([id, member]) => (
                  <tr key={id} className="align-top max-sm:block">
                    <th scope="row" className="px-4 pt-4 sm:pb-4 max-sm:block break-words">
                      <span className="text-sm font-semibold text-gray-900">{member.name}</span>
                      <span className="mt-1 block font-normal text-gray-500">
                        {member.bookings.length} {member.bookings.length === 1 ? 'booking' : 'bookings'}
                      </span>
                    </th>
                    <td className="p-3 sm:px-4 max-sm:block">
                      <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-2.5">
                        {member.bookings.map(({ event, assignment, status }) => {
                          const start = event.startDate.slice(0, 10);
                          const end = event.endDate?.slice(0, 10);
                          const date = formatDate(start + 'T00:00:00');
                          const project = event.project?.name || event.customer?.fullName;
                          const roles = splitRoles(assignment.role || 'Crew').map(role => role.replace(/_/g, ' '));
                          return (
                            <li key={assignment.id} className="rounded-lg border border-gray-200 bg-gray-50/50 p-3 min-w-0 break-words">
                              <div className="flex items-start justify-between gap-1">
                                <div>
                                  <p className="font-bold text-gray-900">
                                    <time dateTime={start}>{date}</time>
                                    {end && end !== start && <time dateTime={end}> – {formatDate(end + 'T00:00:00')}</time>}
                                  </p>
                                  <div className="mt-0.5 flex flex-wrap gap-x-2 text-gray-600">
                                    {[event.startTime, event.endTime].filter(Boolean).join(' – ')}
                                    {status !== 'Upcoming' && <span className="font-medium">{status}</span>}
                                  </div>
                                </div>
                                <div className="-mt-1 -mr-1 flex shrink-0 items-center gap-1">
                                  <button type="button" className="flex items-center gap-1 rounded-md border border-gray-200 bg-white px-2 py-1.5 font-semibold text-gray-700 hover:bg-amber-50 hover:text-[#89630E]"
                                    aria-label={`Edit booking for ${member.name} at ${event.eventName} on ${date}`}
                                    onClick={() => openBooking({ booking: { event, assignment } })}>
                                    <Pencil className="w-3.5 h-3.5" /> Edit
                                  </button>
                                  <button type="button" className="p-2 text-gray-400 hover:text-red-600"
                                    aria-label={`Unassign ${member.name} from ${event.eventName} on ${date}`}
                                    title="Unassign from this shoot" onClick={() => handleRemoveAssignment(event.id, assignment.id)}>
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                              <p className="mt-2 font-semibold text-gray-800">{event.eventName || 'Shoot'}</p>
                              {project && <p className="mt-0.5 text-gray-600">{project}</p>}
                              <div className="my-2 flex flex-wrap gap-1">
                                {roles.map(role => (
                                  <span key={role} className="rounded-lg px-2 py-0.5 text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                                    {role}
                                  </span>
                                ))}
                              </div>
                              <div className="flex items-start gap-1 text-gray-600">
                                <MapPin className="w-3.5 h-3.5 shrink-0 text-gray-400" />
                                <span>{event.venue || event.city || 'Studio'}</span>
                              </div>
                              {assignment.notes && <p className="mt-2 whitespace-pre-wrap text-gray-500">{assignment.notes}</p>}
                            </li>
                          );
                        })}
                      </ul>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {/* Crew Availability Roster */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-3">
            <div>
              <h2 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                <Users className="w-4 h-4 text-[#C59B27]" />
                Studio Crew Roster & Availability
              </h2>
              <p className="text-xs text-gray-500">
                View photographers, videographers, editors and their current workload
              </p>
            </div>
            {/* Filters */}
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  placeholder="Search crew..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-gray-200 focus:outline-none focus:ring-1 focus:ring-[#C59B27] w-44"
                />
              </div>
              <select
                value={selectedRole}
                onChange={(e) => setSelectedRole(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-gray-200 focus:outline-none focus:ring-1 focus:ring-[#C59B27] bg-white font-medium"
              >
                <option value="ALL">All Roles</option>
                <option value="PHOTOGRAPHER">Photographers</option>
                <option value="VIDEOGRAPHER">Videographers</option>
                <option value="DRONE_OPERATOR">Drone Operators</option>
                <option value="EDITOR">Editors</option>
                <option value="ALBUM_DESIGNER">Album Designers</option>
                <option value="MANAGER">Managers</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredEmployees.map((emp) => (
              <div
                key={emp.id}
                className="p-3.5 rounded-xl border border-gray-100 bg-gray-50/40 hover:bg-white hover:border-[#C59B27]/40 hover:shadow-sm transition-all flex flex-col justify-between"
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-full bg-amber-100 text-amber-800 font-bold text-xs flex items-center justify-center flex-shrink-0">
                      {emp.name?.slice(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <p className="text-xs font-bold text-gray-900">{emp.name}</p>
                      <p className="text-[10px] text-gray-500 font-medium">
                        {emp.role?.replace(/_/g, ' ')}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`w-2 h-2 rounded-full ${
                      emp.isActive ? 'bg-emerald-500' : 'bg-gray-300'
                    }`}
                    title={emp.isActive ? 'Active' : 'Inactive'}
                  />
                </div>

                <div className="mt-3 space-y-1 text-[11px] text-gray-600">
                  <div className="flex items-center gap-1.5">
                    <Phone className="w-3 h-3 text-gray-400" />
                    <span>{emp.phone || 'No phone'}</span>
                  </div>
                  {emp.email && (
                    <div className="flex items-center gap-1.5 truncate">
                      <Mail className="w-3 h-3 text-gray-400 flex-shrink-0" />
                      <span className="truncate">{emp.email}</span>
                    </div>
                  )}
                  {emp.specialization && (
                    <div className="text-[10px] text-[#9A7318] bg-[#FAF5EB] px-2 py-0.5 rounded font-medium mt-1 inline-block">
                      {emp.specialization}
                    </div>
                  )}
                </div>

                <div className="mt-3 pt-2 border-t border-gray-100 flex items-center justify-between text-[10px] text-gray-500">
                  <span>{emp._count?.assignments || 0} events assigned</span>
                  <button
                    onClick={() => openBooking({ employee: emp })}
                    className="text-[#9A7318] font-semibold hover:underline"
                  >
                    + Book to shoot
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {dialog && (
        <CrewBookingDialog
          start={dialog}
          employees={employees}
          projects={projects}
          events={events}
          onClose={() => setDialog(null)}
          onSaved={handleSaved}
          refresh={loadData}
        />
      )}
    </div>
  );
}
