import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  ChevronRight,
  Download,
  LockKeyhole,
  LogOut,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import toast from 'react-hot-toast';
import Modal from '../components/ui/Modal';
import BookingRoles from '../pages/team/BookingRoles';
import { splitRoles } from '../pages/team/crewSchedule';
import { useAuth } from '../lib/auth';
import api from '../lib/api';

export const message = (e: any) =>
  e.response?.data?.message || 'Unable to load the latest permissions. Please try again.';
export type Rules = Record<string, Record<string, string>>;
export const departments = ['WEDDING', 'FASHION'];
export const pretty = (s: string) =>
  s
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/(^| )\w/g, (c) => c.toUpperCase());
export const actions: Record<string, string> = { v: 'View', a: 'Add', e: 'Edit', s: 'Assign', x: 'Export' };
export function permissionText(s?: string, section?: string) {
  if (!s) return 'Locked';
  const labels = Object.keys(actions).filter((k) => s.includes(k));
  if (section === 'project') {
    const work = labels.filter((k) => k === 'e' || k === 'x').map((k) => actions[k]);
    return [
      'View all projects',
      s.includes('*') ? 'All briefs' : 'Assigned briefs',
      ...(s.includes('a') ? ['Add new'] : []),
      ...(work.length ? [work.join(', ') + ' on assigned only'] : []),
    ].join(' · ');
  }
  return labels.map((k) => actions[k]).join(', ') + ' · ' + (s.includes('*') ? 'All records' : 'Assigned');
}
export const selectedTab = (on: boolean) =>
  on
    ? 'rounded-lg py-2 px-3 font-semibold bg-pink-50 text-pink-700'
    : 'rounded-lg py-2 px-3 font-medium text-gray-600 hover:bg-gray-100';
export const button =
  'inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-pink-700 hover:bg-pink-800 text-white text-sm font-semibold disabled:opacity-50';
export const card = 'bg-white rounded-2xl shadow-sm border border-gray-200 min-w-0';
export function Brand({ sub }: { sub: string }) {
  return (
    <div className="flex gap-3 items-center">
      <div className="font-bold bg-linear-to-br from-pink-500 to-pink-800 text-white p-2.5 rounded-xl">
        PFS
      </div>
      <div>
        <div className="font-bold tracking-tight">Photo Fashion Studio</div>
        <div className="text-xs text-gray-500">{sub}</div>
      </div>
    </div>
  );
}

type Row = Record<string, any>;
type Booking = { id: string; name: string; role: string | null };
type Edit = { action: string; row?: Row; booking?: Booking };
const omitted = ['id', 'bookings', 'expiresAt', 'requestStatus', 'projectAssigned', 'readOnly'];
const readOnly = (section: string, row: Row) =>
  !!row.readOnly || (section === 'project' && row.projectAssigned !== true);
const label = (s: string) => s.replace(/([A-Z])/g, ' $1').replace(/^./, (l) => l.toUpperCase());
function display(k: string, value: any) {
  const s = String(value);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:/.test(s))
    return new Date(s).toLocaleDateString('en-IN', { dateStyle: 'medium', timeZone: 'UTC' });
  if (['netReceipts', 'amount', 'basePrice', 'total', 'subtotal', 'discount', 'tax'].includes(k))
    return '₹' + Number(s).toLocaleString('en-IN');
  if (['role', 'status', 'priority', 'paymentType', 'paymentStatus', 'type'].includes(k)) return pretty(s);
  return s;
}

function RecordDetails({ row }: { row: Row }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!row.expiresAt) return;
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.max(1, Date.parse(row.expiresAt) - Date.now() + 1)
    );
    return () => clearTimeout(timer);
  }, [row.expiresAt]);
  const fields = Object.keys(row).filter(
    (k) =>
      !omitted.includes(k) &&
      row[k] != null &&
      row[k] !== '' &&
      !(k === 'phone' && row.expiresAt && now >= Date.parse(row.expiresAt))
  );
  const heading = fields[0];
  return (
    <>
      <h3 className="text-base font-bold wrap-anywhere">{display(heading, row[heading])}</h3>
      <dl className="mt-3 grid sm:grid-cols-2 gap-2.5 text-sm">
        {fields.slice(1).map((k) => (
          <div key={k} className="min-w-0">
            <dt className="text-xs text-slate-500 mb-0.5">{label(k)}</dt>
            <dd className="wrap-anywhere font-medium">
              {k === 'deliveryLink' && /^https:\/\//i.test(row[k]) ? (
                <a className="text-pink-700 underline" href={row[k]} target="_blank" rel="noreferrer">
                  Open work file
                </a>
              ) : (
                display(k, row[k])
              )}
              {k === 'phone' && row.expiresAt && <p className="text-xs text-emerald-700">Until 6 PM IST</p>}
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}

export function RecordGrid({
  rows,
  rule = '',
  section,
  edit,
}: {
  rows: Row[];
  rule?: string;
  section: string;
  edit?: (v: Edit) => void;
}) {
  if (!rows.length)
    return (
      <p className="p-6 bg-white rounded-xl text-slate-500 border border-gray-200">
        No matching records in this section.
      </p>
    );
  return (
    <div className="grid lg:grid-cols-2 gap-4">
      {rows.map((row) => {
        const locked = readOnly(section, row);
        const editable =
          rule.includes('e') &&
          row.status !== 'DELIVERED' &&
          (section !== 'invoices' || row.status === 'DRAFT') &&
          (section !== 'pay' || (row.paymentStatus === 'PENDING' && row.paymentType !== 'REFUND'));
        return (
          <article key={row.id} className={card + ' p-5 flex flex-col justify-between'}>
            <div>
              {locked ? (
                <span className="inline-flex items-center gap-1 mb-2 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                  <LockKeyhole size={13} /> Read only
                </span>
              ) : section === 'project' ? (
                <span className="inline-flex items-center gap-1 mb-2 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800">
                  <CheckCircle2 size={13} /> Assigned
                </span>
              ) : null}
              <RecordDetails row={row} />
            </div>
            {edit && !locked && (
              <div className="mt-4 flex flex-wrap gap-2 text-xs text-pink-800 items-center">
                {editable && (
                  <button className="btn-outline" onClick={() => edit({ row, action: 'e' })}>
                    {section === 'tasks' ? 'Update status' : 'Edit'}
                  </button>
                )}
                {rule.includes('s') && (
                  <button className="btn-outline" onClick={() => edit({ row, action: 's' })}>
                    Assign
                  </button>
                )}
                {rule.includes('s') && row.bookings?.map((b: Booking) => (
                  <div key={b.id} className="flex flex-wrap items-center gap-3">
                    {row.status !== 'CANCELLED' && b.role !== undefined && (
                      <button className="btn-outline" onClick={() => edit({ row, action: 's', booking: b })}>
                        Edit roles for {b.name}
                      </button>
                    )}
                    <button
                      className="underline"
                      onClick={() =>
                        edit({ row: { ...row, remove: b.id, crewName: b.name }, action: 'remove' })
                      }
                    >
                      Unassign {b.name}
                    </button>
                  </div>
                ))}
                {row.requestStatus &&
                  (['PENDING', 'APPROVED'].includes(row.requestStatus) ? (
                    <span>
                      {row.requestStatus === 'PENDING'
                        ? 'Phone request pending'
                        : 'Phone approved for the shoot day until 6 PM IST'}
                    </span>
                  ) : (
                    <button className="underline" onClick={() => edit({ row, action: 'request' })}>
                      Request client phone for this shoot
                    </button>
                  ))}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

function EditDialog({
  domain,
  section,
  edit,
  close,
  onSaved,
}: {
  domain: string;
  section: string;
  edit: Edit;
  close: () => void;
  onSaved: () => void;
}) {
  const { action, row, booking } = edit;
  const [busy, setBusy] = useState(false);
  const [roles, setRoles] = useState(() => splitRoles(booking?.role));
  const request = action === 'request',
    remove = action === 'remove';
  const { data, error } = useQuery({
    queryKey: ['inputs', domain, section, action],
    gcTime: 0,
    enabled: !request && !remove && !booking,
    queryFn: async () => (await api.get('/access/fields', { params: { domain, section, action } })).data.data,
  });
  const fields = request
    ? [{ key: 'reason', label: 'Why do you need to call the client?', type: 'text' }]
    : remove || booking
      ? []
      : data;
  const noProjects = fields?.some((f: any) => f.key === 'projectId' && f.options?.length === 0);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy || (booking && !roles.length)) return;
    const values = Object.fromEntries([...new FormData(e.currentTarget)].filter(([, val]) => val !== ''));
    setBusy(true);
    try {
      if (request) await api.post('/access/requests', { domain, eventId: row!.id, reason: values.reason });
      else
        await api.post('/access/records', {
          domain,
          section,
          action: remove ? 's' : action,
          id: row?.id,
          values: booking
            ? { bookingId: booking.id, previousRole: booking.role, role: roles.join(', ') }
            : remove ? { remove: row?.remove } : values,
        });
      toast.success(request ? 'Request sent for owner review' : 'Saved');
      onSaved();
    } catch (e) {
      toast.error(message(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      isOpen
      onClose={() => { if (!busy) close(); }}
      title={
        booking ? 'Edit crew booking' : request
          ? 'Request temporary access'
          : remove
            ? 'Remove this booking?'
            : actions[action] + ' · ' + pretty(section)
      }
    >
      <form onSubmit={submit} className="space-y-4">
        {request && (
          <p className="text-sm text-slate-600">
            If approved, the number will be visible only on the shoot day until 6 PM IST.
          </p>
        )}
        {remove && (
          <p>
            Remove {row?.crewName} from {row?.eventName}?
          </p>
        )}
        {booking ? (
          <>
            <p className="text-sm">{row?.eventName} · {display('startDate', row?.startDate)}</p>
            <BookingRoles name={booking.name} original={booking.role} roles={roles} onChange={setRoles} />
          </>
        ) : error ? (
          <p className="text-red-700">{message(error)}</p>
        ) : !fields ? (
          <p>Loading…</p>
        ) : noProjects ? (
          <p className="text-sm text-slate-600">
            You need an assigned project first. Ask your owner to use Assign projects in Employee access.
          </p>
        ) : (
          fields.map((f: any) => {
            const value = action === 'e' ? String(row?.[f.key] ?? '') : '';
            return (
              <label key={f.key} className="label">
                {f.label}
                {!f.optional && ' *'}
                {f.options ? (
                  <select name={f.key} required defaultValue={value} className="input mt-1">
                    <option value="">
                      {!f.options.length ? 'No permitted choices' : 'Select an option'}
                    </option>
                    {f.options.map((o: any) => (
                      <option value={o.id} key={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    name={f.key}
                    type={f.type}
                    min={f.type === 'number' ? 0 : undefined}
                    step={f.type === 'number' ? 0.01 : undefined}
                    className="input mt-1"
                    required={!f.optional}
                    defaultValue={f.type === 'date' ? value.slice(0, 10) : value}
                  />
                )}
              </label>
            );
          })
        )}
        <div className="flex justify-end gap-3">
          <button type="button" className="btn-outline" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button disabled={busy || (booking ? !roles.length : !fields || !!error || noProjects)} className={button}>
            {booking ? 'Save changes' : request ? 'Send request' : remove ? 'Unassign' : 'Save'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function StaffWorkspace() {
  const { user, logout } = useAuth();
  const [area, setArea] = useState(''),
    [tab, setTab] = useState(''),
    [query, setQuery] = useState(''),
    [mine, setMine] = useState(false),
    [edit, setEdit] = useState<Edit | null>(null);
  const me = useQuery({
    queryKey: ['myAccess', user!.id],
    gcTime: 0,
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
    queryFn: async () => (await api.get('/access/me')).data.data,
  });
  const rules: Rules = (!me.error && me.data?.rules) || {};
  const areas = departments.filter((d) => Object.keys(rules[d] || {}).length);
  const domain = areas.includes(area) ? area : areas[0];
  const tabs = Object.keys(me.data?.sections || {}).filter((k) => rules[domain]?.[k]);
  const section = tabs.includes(tab) ? tab : tabs[0],
    rule = rules[domain]?.[section] || '';
  const list = useQuery({
    queryKey: ['work', user!.id, domain, section, rule],
    gcTime: 0,
    enabled: !!section,
    refetchInterval: 15000,
    refetchOnWindowFocus: true,
    queryFn: async () => (await api.get('/access/records', { params: { domain, section } })).data.data,
  });
  const rows: Row[] = list.error ? [] : list.data || [];
  const isProject = section === 'project';
  const assigned = isProject ? rows.filter((r) => r.projectAssigned === true) : [];
  const visible = (isProject && mine ? assigned : rows).filter((r) =>
    Object.entries(r).some(
      ([k, v]) =>
        !omitted.includes(k) && v != null && display(k, v).toLowerCase().includes(query.trim().toLowerCase())
    )
  );
  const editAvailable = !edit?.row || rows.some((r) => r.id === edit.row?.id && !readOnly(section, r));
  useEffect(() => {
    setQuery('');
    setMine(false);
    setEdit(null);
  }, [domain, section, rule, editAvailable]);
  const refresh = () => {
    me.refetch();
    if (section) list.refetch();
  };
  const download = async () => {
    try {
      const { data } = await api.get('/access/records', { params: { domain, section, export: 1 } });
      const out: Row[] = data.data;
      const keys = [...new Set(out.flatMap((r) => Object.keys(r)))].filter((k) => !omitted.includes(k));
      if (!keys.length) {
        toast.error('No records to export');
        return;
      }
      const quote = (v: any) =>
        '"' +
        String(v ?? '')
          .replace(/^[\s]*[=+@\-\t\r]/, "'$&")
          .replaceAll('"', '""') +
        '"';
      const csv = [keys.map(label), ...out.map((r) => keys.map((k) => r[k]))]
        .map((row) => row.map(quote).join(','))
        .join('\r\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' }));
      a.download = domain + '-' + section + '.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    } catch (e) {
      toast.error(message(e));
    }
  };
  return (
    <div className="min-h-screen bg-gray-50 text-slate-900">
      <header className="bg-white border-b border-slate-200">
        <div className="flex flex-wrap gap-3 items-center justify-between max-w-7xl mx-auto p-5">
          <Brand sub={user!.name + ' · ' + pretty(user!.role)} />
          <button className="btn-outline" onClick={logout}>
            <LogOut size={16} />
            Sign out
          </button>
        </div>
      </header>
      <main className="max-w-7xl mx-auto p-4 sm:p-6">
        <div className="flex items-center flex-wrap gap-2 mb-6">
          <h1 className="font-bold text-2xl mr-auto">My workspace</h1>
          {areas.map((d) => (
            <button
              className={selectedTab(d === domain)}
              key={d}
              onClick={() => {
                setTab('');
                setArea(d);
              }}
            >
              {pretty(d)}
            </button>
          ))}
          <button aria-label="Refresh access" className="btn-outline" onClick={refresh}>
            <RefreshCw size={16} />
          </button>
        </div>
        {!section ? (
          <div className={card + ' p-12 text-center'}>
            <LockKeyhole className="mx-auto text-pink-700 mb-3" />
            <p>
              {me.isPending
                ? 'Loading…'
                : me.error
                  ? message(me.error)
                  : me.data?.state === 'suspended'
                    ? 'Staff access is off. Ask your owner to activate staff access in Employee access.'
                    : me.data?.state === 'unlinked'
                      ? 'Ask your owner to link this login to your active crew profile in Employee access.'
                      : 'No sections are available. Ask your owner to choose your permissions in Employee access.'}
            </p>
            <p className="mt-2 text-slate-500">{user!.email}</p>
          </div>
        ) : (
          <div className="grid md:grid-cols-[232px_minmax(0,1fr)] items-start gap-5">
            <nav className={card + ' p-2 flex overflow-auto md:flex-col gap-1 text-sm'}>
              {tabs.map((k) => (
                <button
                  className={
                    selectedTab(k === section) + ' flex items-center justify-between whitespace-nowrap gap-2'
                  }
                  key={k}
                  onClick={() => setTab(k)}
                >
                  {me.data.sections[k][0]}
                  {k === section && <ChevronRight size={15} />}
                </button>
              ))}
            </nav>
            <section className="min-w-0">
              <div className="mb-4 flex flex-wrap items-center gap-3">
                <div className="mr-auto">
                  <h2 className="text-xl font-bold">{me.data.sections[section][0]}</h2>
                  <div className="text-xs text-slate-500">
                    {isProject
                      ? 'You can work only on projects assigned to you.'
                      : (rule.includes('*') ? 'Department records' : 'Assigned work') +
                        ' · ' +
                        rows.length +
                        (rows.length === 1 ? ' record' : ' records')}
                  </div>
                </div>
                {rule.includes('x') && (
                  <button className="btn-outline" onClick={download}>
                    <Download size={16} />
                    {isProject ? 'Export assigned' : 'Export CSV'}
                  </button>
                )}
                {rule.includes('a') && (
                  <button className={button} onClick={() => setEdit({ action: 'a' })}>
                    <Plus size={16} />
                    {isProject ? 'Add project' : 'Add'}
                  </button>
                )}
              </div>
              {isProject && !list.error && !list.isPending && (
                <div className="flex flex-wrap gap-1 mb-3 text-sm" role="group" aria-label="Show projects">
                  <button className={selectedTab(!mine)} aria-pressed={!mine} onClick={() => setMine(false)}>
                    All projects ({rows.length})
                  </button>
                  <button className={selectedTab(mine)} aria-pressed={mine} onClick={() => setMine(true)}>
                    Assigned to me ({assigned.length})
                  </button>
                </div>
              )}
              <label className="relative block mb-4">
                <Search className="absolute left-3 top-3 text-gray-400" size={17} />
                <input
                  className="input pl-10!"
                  type="search"
                  placeholder={isProject ? 'Search by project name, number or status' : 'Search this section'}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              {list.isPending ? (
                <p>Loading…</p>
              ) : list.error ? (
                <p>{message(list.error)}</p>
              ) : isProject && mine && !assigned.length ? (
                <p className={card + ' p-5 text-slate-600'}>
                  No projects are assigned to you yet. Ask your owner to assign you a project.
                </p>
              ) : (
                <RecordGrid rows={visible} section={section} rule={rule} edit={setEdit} />
              )}
            </section>
          </div>
        )}
        {edit && editAvailable && section && !list.error && (
          <EditDialog
            {...{ domain, section, edit }}
            close={() => setEdit(null)}
            onSaved={() => {
              setEdit(null);
              refresh();
            }}
          />
        )}
      </main>
    </div>
  );
}
