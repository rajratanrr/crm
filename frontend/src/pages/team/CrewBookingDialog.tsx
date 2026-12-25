import { useState } from 'react';
import { Plus } from 'lucide-react';
import toast from 'react-hot-toast';
import Modal from '../../components/ui/Modal';
import { formatDate } from '../../lib/utils';
import { eventApi } from '../../services/api';
import { splitRoles, type Assignment, type Shoot } from './crewSchedule';
import BookingRoles from './BookingRoles';

type Employee = { id: string; name: string; role?: string; isActive?: boolean };
export type BookingStart = {
  employee?: Employee;
  booking?: { event: Shoot; assignment: Assignment };
};
type Props = {
  start: BookingStart;
  employees: Employee[];
  projects: { id: string; name?: string; title?: string }[];
  events: Shoot[];
  onClose: () => void;
  onSaved: (eventId: string, saved: Assignment[]) => void;
  refresh: () => void;
};

function draft(employee: Employee, assignment?: Assignment) {
  const original = assignment ? assignment.role : employee.role || 'OTHER';
  return {
    employee, original,
    roles: splitRoles(original),
    notes: assignment?.notes ?? '',
    previous: assignment
      ? { id: assignment.id, role: assignment.role ?? null, notes: assignment.notes ?? null }
      : null,
  };
}
type Draft = ReturnType<typeof draft>;
const bookingFor = (event: Shoot | undefined, id: string) =>
  event?.assignments?.find(a => a.employeeId === id);

const inputClass = 'mt-1 block w-full rounded-lg border border-gray-200 px-3 py-2 text-sm font-normal focus:ring-2 focus:ring-[#C59B27] outline-none';

function Notes({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return (
    <label className="block text-xs font-semibold text-gray-700">
      {label}
      <textarea rows={2} value={value} onChange={e => onChange(e.target.value)}
        placeholder="Call time, equipment or other instructions" className={inputClass} />
    </label>
  );
}

export default function CrewBookingDialog({ start, employees, projects, events, onClose, onSaved, refresh }: Props) {
  const { booking } = start;
  const [selectedProject, setProjectId] = useState('');
  const [eventId, setEventId] = useState(booking?.event.id ?? '');
  const [members, setMembers] = useState<Draft[]>(() => {
    if (!booking) return start.employee ? [draft(start.employee)] : [];
    const { assignment } = booking;
    const employee = assignment.employee ?? employees.find(e => e.id === assignment.employeeId);
    return [draft(employee ?? { id: assignment.employeeId, name: 'Assigned Crew' }, assignment)];
  });
  const [newNotes, setNewNotes] = useState('');
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const projectId = projects.some(p => p.id === selectedProject) ? selectedProject : '';
  const event = events.find(e => e.id === eventId && (!projectId || e.projectId === projectId));
  const selected = members.filter(m => m.employee.id !== booking?.assignment.employeeId);
  const available = employees.filter(e => e.isActive && (!booking || !bookingFor(event, e.id)));
  const hasNew = members.some(m => !m.previous);

  // Preserve in-progress choices during polling. Never move a saved role or note to a different shoot.
  const chooseEvent = (id: string) => {
    const next = events.find(e => e.id === id);
    setEventId(id);
    setError('');
    setMembers(current => current.map(m => {
      const existing = bookingFor(next, m.employee.id);
      return existing || m.previous ? draft(m.employee, existing) : m;
    }));
  };
  const stale = !!eventId && (!event || members.some(({ employee, previous }) => {
    const current = bookingFor(event, employee.id);
    return current?.id !== previous?.id || (current?.role ?? null) !== (previous?.role ?? null)
      || (current?.notes ?? null) !== (previous?.notes ?? null);
  }));
  const canSave = !saving && !stale && !!event && members.length > 0 && members.every(m => m.roles.length > 0);
  const update = (member: Draft, change: Partial<Pick<Draft, 'roles' | 'notes'>>) =>
    setMembers(current => current.map(m => m === member ? { ...m, ...change } : m));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave || !event) return;
    setSaving(true);
    setError('');
    try {
      const changes = members.map(({ employee, roles, notes, previous }) => ({
        employeeId: employee.id,
        role: roles.join(', '),
        notes: previous ? (notes === '' && previous.notes === null ? null : notes) : newNotes,
        previous,
      }));
      const response = await eventApi.saveAssignments(event.id, changes);
      toast.success(booking ? 'Booking updated' : 'Crew booked successfully');
      onSaved(event.id, response.data.data);
    } catch (err: any) {
      const status = err.response?.status;
      if (status === 404 || status === 409) refresh();
      setError(status === 409 ? 'The booking changed. Reopen it to see the latest details.'
        : err.response?.data?.message || 'Could not save this booking. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const picker = (
    <div>
      <button type="button" aria-expanded={picking} onClick={() => setPicking(!picking)}
        className="flex w-full items-center justify-between rounded-lg border border-gray-200 px-3 py-2 text-left text-sm font-medium text-gray-800 hover:bg-gray-50">
        {booking ? <span className="flex items-center gap-1"><Plus size={16} /> Add another crew member</span>
          : selected.map(m => m.employee.name).join(', ') || 'Select crew members...'}
        <span aria-hidden="true">▾</span>
      </button>
      {picking && (
        <div className="mt-1 rounded-lg border border-gray-200 bg-white shadow-sm">
          <div className="max-h-44 overflow-y-auto">
            {available.map(emp => {
              const checked = selected.some(m => m.employee.id === emp.id);
              const existing = bookingFor(event, emp.id);
              return (
                <label key={emp.id} className="flex items-center gap-2 px-3 py-2 text-xs cursor-pointer hover:bg-amber-50">
                  <input type="checkbox" checked={checked} className="size-4 accent-[#9A7318]"
                    onChange={() => setMembers(checked
                      ? members.filter(m => m.employee.id !== emp.id)
                      : [...members, draft(emp, existing)])} />
                  {emp.name}
                  <span className="text-gray-500">{existing ? 'Already booked · Edit roles' : emp.role?.replace(/_/g, ' ')}</span>
                </label>
              );
            })}
            {!available.length && <p className="p-3 text-xs text-gray-500">No additional crew available.</p>}
          </div>
          <button type="button" onClick={() => setPicking(false)}
            className="w-full border-t border-gray-100 px-3 py-2 text-left text-xs font-semibold text-[#89630E]">
            Done ({selected.length} selected)
          </button>
        </div>
      )}
    </div>
  );

  return (
    <Modal isOpen onClose={() => { if (!saving) onClose(); }} title={booking ? 'Edit crew booking' : 'Book Crew to Shoot'}>
      <form onSubmit={submit}>
        <fieldset disabled={saving} className="min-w-0 space-y-4">
          {booking ? (
            <div className="text-sm text-gray-600">
              <p className="font-semibold text-gray-900">
                {booking.event.eventName} · {formatDate(booking.event.startDate.slice(0, 10) + 'T00:00:00')} {booking.event.startTime}
              </p>
              <p>{booking.event.project?.name || booking.event.customer?.fullName}</p>
              <p className="mt-2 text-xs">Tick another role to add a service. Leave the current roles ticked to keep them.</p>
            </div>
          ) : (
            <>
              <label className="block text-xs font-semibold text-gray-700">
                Select Project
                <select value={projectId} onChange={e => { setProjectId(e.target.value); chooseEvent(''); }} className={inputClass}>
                  <option value="">All Projects</option>
                  {projects.map(p => <option key={p.id} value={p.id}>{p.name || p.title || 'Project #' + p.id.slice(-6)}</option>)}
                </select>
              </label>
              <label className="block text-xs font-semibold text-gray-700">
                Event *
                <select required value={event?.id ?? ''} onChange={e => chooseEvent(e.target.value)} className={inputClass}>
                  <option value="">Select an Event</option>
                  {events.filter(e => !projectId || e.projectId === projectId).map(e => (
                    <option key={e.id} value={e.id}>
                      {e.eventName}{e.customer?.fullName ? ' — ' + e.customer.fullName : ''} | {formatDate(e.startDate)}
                    </option>
                  ))}
                </select>
              </label>
              {picker}
            </>
          )}

          {members.map((member, index) => (
            <div key={member.employee.id} className="space-y-3">
              <BookingRoles name={member.employee.name} original={member.original} roles={member.roles}
                onChange={roles => update(member, { roles })} />
              {member.previous && <Notes label={'Notes for ' + member.employee.name} value={member.notes}
                onChange={notes => update(member, { notes })} />}
              {booking && index === 0 && (available.length > 0 || selected.length > 0) && picker}
            </div>
          ))}
          {hasNew && <Notes label={booking || members.some(m => m.previous) ? 'Notes for new crew' : 'Notes / Call Time / Instructions'}
            value={newNotes} onChange={setNewNotes} />}
          {(stale || error) && (
            <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">
              {stale ? 'This booking changed or was removed. Close this window and open the latest booking.' : error}
            </p>
          )}
          <div className="flex justify-end gap-3 border-t border-gray-100 pt-3">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm border border-gray-200 rounded-lg hover:bg-gray-50 text-gray-600">
              Cancel
            </button>
            <button type="submit" disabled={!canSave}
              className="px-4 py-2 text-sm bg-[#947015] hover:bg-[#805E0C] text-white rounded-lg font-semibold disabled:opacity-50">
              {saving ? 'Saving…' : booking ? 'Save changes' : 'Confirm Shoot Booking'}
            </button>
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
