import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Eye,
  History,
  Inbox,
  LockKeyhole,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../lib/api';
import Modal from '../components/ui/Modal';
import PasswordField from '../components/ui/PasswordField';
import {
  actions,
  Brand,
  button,
  card,
  departments,
  message,
  permissionText,
  pretty,
  RecordGrid,
  selectedTab,
  type Rules,
} from './StaffWorkspace';

type Draft = { employeeId: string | null; rules: Rules };
type Person = {
  id: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  domain?: string;
  accessProfile?: Draft & { revision: number };
};
type Admin = {
  users: Person[];
  employees: Person[];
  sections: Record<string, string[]>;
  active: boolean;
  locked: boolean;
  requests: any[];
  activity: any[];
  preset: Rules;
  linkable: string[];
  requiredForAdd: Record<string, string>;
};
const blank = (): Draft => ({ employeeId: null, rules: { WEDDING: {}, FASHION: {} } });
const nowLabel = (v: string) =>
  new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }) +
  ' IST';
const pink = 'text-sm text-pink-700 font-semibold hover:underline';
const text = 'text-sm text-slate-500';
function Avatar({ user }: { user: Person }) {
  return (
    <span className="grid place-items-center w-9 h-9 shrink-0 rounded-full text-pink-800 font-bold text-xs bg-pink-100">
      {user.name
        .split(' ')
        .map((v) => v[0])
        .slice(0, 2)
        .join('')
        .toUpperCase()}
    </span>
  );
}
function changeList(admin: Admin, from: Draft, to: Draft) {
  const rows = [];
  const label = (id: string | null) =>
    id ? admin.employees.find((e) => e.id === id)?.name + ' · ' + id.slice(-6) : 'Unlinked';
  if (from.employeeId !== to.employeeId)
    rows.push({
      title: 'Crew profile',
      before: label(from.employeeId),
      after: label(to.employeeId),
      risk: true,
    });
  for (const d of departments) {
    for (const [k, [title]] of Object.entries(admin.sections)) {
      const a = from.rules[d][k] || '',
        b = to.rules[d][k] || '';
      if (a !== b)
        rows.push({
          title: pretty(d) + ' · ' + title,
          before: permissionText(a, k),
          after: permissionText(b, k),
          risk: [...b].some(
            (x) =>
              !a.includes(x) &&
              ('xs*'.includes(x) ||
                ['project', 'contact', 'pay', 'invoices', 'expenses', 'reports'].includes(k))
          ),
        });
    }
  }
  return rows;
}

function Preview({
  admin,
  user,
  draft,
  area,
  close,
}: {
  admin: Admin;
  user: Person;
  draft: Draft;
  area: string;
  close: () => void;
}) {
  const keys = Object.keys(admin.sections).filter((k) => draft.rules[area][k]);
  const [section, setSection] = useState(keys[0]);
  const { data, error } = useQuery({
    queryKey: ['preview', user.id, area, section, draft],
    gcTime: 0,
    enabled: !!section,
    queryFn: async () =>
      (
        await api.post('/access/preview', {
          employeeId: draft.employeeId,
          rules: draft.rules,
          userId: user.id,
          domain: area,
          section,
        })
      ).data.data,
  });
  return (
    <Modal isOpen onClose={close} title={'Preview as ' + user.name} size="xl">
      <p className={text}>
        Read-only preview of the proposed {pretty(area)} permissions. This shows eligible records even while
        all staff workspaces are suspended.
      </p>
      <div className="flex gap-2 flex-wrap my-4 text-sm">
        {keys.map((k) => (
          <button className={selectedTab(section === k)} key={k} onClick={() => setSection(k)}>
            {admin.sections[k][0]}
          </button>
        ))}
      </div>
      {section && <p className="mb-4 text-sm">{permissionText(draft.rules[area][section], section)}</p>}
      {!section ? (
        'No permitted sections.'
      ) : error ? (
        message(error)
      ) : data ? (
        <RecordGrid rows={data} section={section} />
      ) : (
        'Loading…'
      )}
    </Modal>
  );
}

function Links({
  admin,
  area,
  employee,
  initialSection,
  close,
  updated,
}: {
  admin: Admin;
  area: string;
  employee: Person;
  initialSection: string;
  close: () => void;
  updated: () => void;
}) {
  const [section, setSection] = useState(initialSection),
    [q, setQ] = useState(''),
    [busy, setBusy] = useState(false);
  const projects = section === 'project';
  const params = { domain: area, section, employeeId: employee.id };
  const { data, error, refetch } = useQuery({
    queryKey: ['links', params],
    gcTime: 0,
    queryFn: async () => (await api.get('/access/links', { params })).data.data,
  });
  const matches = data?.filter((r: any) => r.label.toLowerCase().includes(q.trim().toLowerCase()));
  async function toggle(item: any) {
    setBusy(true);
    try {
      await api.put('/access/links', { ...params, recordId: item.id, remove: item.assigned });
      await refetch();
      updated();
      toast.success(
        !projects
          ? 'Work links updated'
          : !item.assigned
            ? 'Project assigned'
            : item.viaWork
              ? 'Direct link removed. Still assigned through other work.'
              : 'Project is now read only'
      );
    } catch (e) {
      toast.error(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      isOpen
      onClose={close}
      title={(projects ? 'Assign projects · ' : 'Assigned work · ') + employee.name}
      size="lg"
    >
      <p className={text}>
        {projects
          ? 'Changes apply immediately in ' +
            pretty(area) +
            '. A shoot booking, task or deliverable can also assign a project. Removing a direct link leaves those assignments in place.'
          : 'Link ' +
            pretty(area) +
            ' records to this crew profile. Changes apply immediately. Team Booking, Tasks and Leads use existing assignments.'}
      </p>
      <div className="flex gap-3 my-4">
        <select
          className="input"
          aria-label="Section to link"
          disabled={busy}
          value={section}
          onChange={(e) => {
            setSection(e.target.value);
            setQ('');
          }}
        >
          {admin.linkable
            .filter((k) => area === 'FASHION' || k !== 'models')
            .map((k) => (
              <option key={k} value={k}>
                {admin.sections[k][0]}
              </option>
            ))}
        </select>
        <input
          type="search"
          placeholder={projects ? 'Find a project' : 'Find a record'}
          className="input min-w-0"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      {error
        ? message(error)
        : !data
          ? 'Loading…'
          : !matches.length
            ? 'No matching records.'
            : matches.map((r: any) => (
                <div
                  key={r.id}
                  className="flex gap-4 justify-between items-center border-t border-slate-100 py-3 text-sm"
                >
                  <div className="min-w-0 wrap-anywhere">
                    <span className="font-medium">{r.label}</span>
                    {projects && (
                      <p
                        className={
                          'mt-1 text-xs ' + (r.viaWork || r.assigned ? 'text-emerald-800' : 'text-slate-500')
                        }
                      >
                        {r.cancelled
                          ? 'Cancelled · Read only'
                          : r.viaWork && r.assigned
                            ? 'Assigned directly and through other work'
                            : r.viaWork
                              ? 'Assigned through other work'
                              : r.assigned
                                ? 'Assigned directly'
                                : 'Read only'}
                      </p>
                    )}
                  </div>
                  <button
                    className={(r.assigned ? 'btn-outline' : button) + ' shrink-0'}
                    disabled={busy || (r.cancelled && !r.assigned)}
                    onClick={() => toggle(r)}
                  >
                    {projects
                      ? r.assigned
                        ? 'Remove link'
                        : r.viaWork
                          ? 'Assign directly'
                          : 'Assign'
                      : r.assigned
                        ? 'Unlink'
                        : 'Link'}
                  </button>
                </div>
              ))}
    </Modal>
  );
}

function Editor({
  user,
  admin,
  updated,
  markDirty,
  restore,
}: {
  user: Person;
  admin: Admin;
  updated: () => Promise<any>;
  markDirty: (v: boolean) => void;
  restore?: Draft;
}) {
  const current = user.accessProfile ?? blank();
  const [draft, setDraft] = useState<Draft>(restore || current),
    [area, setArea] = useState('WEDDING'),
    [group, setGroup] = useState(0);
  const [modal, setModal] = useState(''),
    [hint, setHint] = useState(''),
    [busy, setBusy] = useState(false);
  const employee = admin.employees.find((e) => e.id === draft.employeeId);
  const diff = changeList(admin, current, draft);
  const dirty = !!diff.length;
  const missing = departments.flatMap((d) =>
    Object.entries(admin.requiredForAdd || {})
      .filter(([key, parent]) => draft.rules[d][key]?.includes('a') && !draft.rules[d][parent])
      .map(([key, parent]) => ({ department: d, key, parent }))
  );
  useEffect(() => {
    markDirty(dirty);
    return () => markDirty(false);
  }, [dirty, markDirty]);
  const list = Object.keys(admin.sections);
  const groups = [
    list.slice(0, 6),
    list.slice(6, 13).filter((k) => area === 'FASHION' || k !== 'models'),
    list.slice(13),
  ];
  const policy = draft.rules[area];
  function update(next: Record<string, string>, department = area) {
    setDraft({ ...draft, rules: { ...draft.rules, [department]: next } });
  }
  function tick(k: string, code: string) {
    const flags = new Set(policy[k] || '');
    if (flags.has(code)) {
      if (code === 'v') flags.clear();
      else flags.delete(code);
    } else {
      flags.add('v');
      flags.add(code);
    }
    const next = { ...policy };
    if (!flags.size) delete next[k];
    else next[k] = [...'vaesx*'].filter((c) => flags.has(c)).join('');
    update(next);
  }
  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await api.put('/access/profile/' + user.id, {
        employeeId: draft.employeeId,
        rules: draft.rules,
        revision: user.accessProfile?.revision || 0,
        reason: new FormData(e.currentTarget).get('reason'),
      });
      setModal('');
      markDirty(false);
      await updated();
      toast.success(admin.active ? 'Permissions saved' : 'Permissions saved. Staff access is still off.');
      if (!admin.active) document.getElementById('staff-status')?.scrollIntoView?.({ block: 'center' });
    } catch (e) {
      toast.error(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function resetPassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const newPassword = new FormData(e.currentTarget).get('newPassword');
    setBusy(true);
    try {
      await api.put('/access/password/' + user.id, { newPassword });
      setModal('');
      await updated();
      toast.success('Staff password changed');
    } catch (e) {
      toast.error(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function pause() {
    setBusy(true);
    try {
      await api.patch('/auth/users/' + user.id + '/toggle', {});
      setModal('');
      await updated();
      toast.success(user.isActive ? 'Login paused' : 'Login resumed');
    } catch (e) {
      toast.error(message(e));
    } finally {
      setBusy(false);
    }
  }
  const close = () => setModal('');
  return (
    <>
      <section className={card}>
        <div className="p-5 space-y-4">
          <div className="flex items-center gap-3 flex-wrap">
            <Avatar user={user} />
            <div className="mr-auto">
              <h2 className="text-lg font-bold">{user.name}</h2>
              <p className={text}>
                {pretty(user.role)} · {user.email}
              </p>
            </div>
            <button className={pink} onClick={() => setModal('password')}>
              Reset password
            </button>
            <button className="btn-outline" onClick={() => setModal('pause')}>
              {user.isActive ? <PauseCircle size={16} /> : <PlayCircle size={16} />}
              {user.isActive ? 'Pause login' : 'Resume login'}
            </button>
          </div>
          <label className="block">
            <span className="label">Linked crew profile</span>
            <select
              className="input"
              value={draft.employeeId || ''}
              onChange={(e) => setDraft({ ...blank(), employeeId: e.target.value || null })}
            >
              <option value="">Unlinked · No access</option>
              {admin.employees.map((p) => (
                <option
                  key={p.id}
                  value={p.id}
                  disabled={admin.users.some((u) => u.id !== user.id && u.accessProfile?.employeeId === p.id)}
                >
                  {p.name} · {p.domain} · {p.email || pretty(p.role)} · {p.id.slice(-6)}
                </option>
              ))}
            </select>
          </label>
          {!employee ? (
            <p className="text-sm text-amber-800">
              Select the matching crew profile before granting access.{' '}
              <Link className="underline" to="/employees">
                Manage crew
              </Link>
            </p>
          ) : (
            <p className="text-xs text-gray-500">
              Verify the profile carefully. Changing it clears both departments and ends previous sessions on
              save.
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1 text-sm">
              {departments.map((d) => (
                <button
                  key={d}
                  className={selectedTab(area === d)}
                  onClick={() => {
                    setArea(d);
                    setGroup(0);
                    setHint('');
                  }}
                >
                  {pretty(d)}{' '}
                  {!Object.keys(draft.rules[d]).length && <LockKeyhole className="inline" size={13} />}
                </button>
              ))}
            </div>
            <select
              className="text-sm font-semibold text-pink-700 max-w-44"
              disabled={!employee}
              aria-label="Use a preset"
              value=""
              onChange={(e) => {
                const role = e.target.value;
                if (
                  role &&
                  (!Object.keys(policy).length ||
                    confirm('Replace the ' + pretty(area) + ' draft with this preset?'))
                )
                  update({ ...admin.preset[role] });
              }}
            >
              <option value="">Use a preset</option>
              {Object.keys(admin.preset).map((r) => (
                <option key={r} value={r}>
                  {pretty(r)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="px-4 py-2 flex gap-1 flex-wrap text-sm border-y border-gray-100">
          {['Work', 'Clients & team', 'Finance'].map((g, i) => (
            <button
              key={g}
              className={selectedTab(group === i)}
              onClick={() => {
                setGroup(i);
                setHint('');
              }}
            >
              {g}
            </button>
          ))}
        </div>
        {group === 0 && employee && policy.project && (
          <div className="flex flex-wrap items-center gap-3 border-b border-pink-100 bg-pink-50/50 px-4 py-3">
            <div className="flex-1 min-w-[190px]">
              <p className="text-sm font-semibold">All {pretty(area)} projects are visible</p>
              <p className="text-xs leading-relaxed text-slate-600 mt-1">
                Only assigned projects can be changed or exported. Choose which briefs to show under Records.
                {policy.project.includes('a') && ' New projects are assigned to their creator.'}
              </p>
            </div>
            <button
              className="btn-outline bg-white shrink-0"
              disabled={dirty || !user.isActive}
              onClick={() => setModal('projects')}
            >
              Assign projects
            </button>
            {dirty && (
              <p className="text-xs w-full text-pink-800">Save permissions before assigning projects.</p>
            )}
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="text-center text-sm w-full sm:min-w-[545px] max-sm:block">
            <thead className="bg-gray-50 text-xs text-gray-500 max-sm:sr-only">
              <tr>
                <th className="p-3 text-left">Section</th>
                {Object.values(actions).map((a) => (
                  <th key={a} className="px-1.5">
                    {a}
                  </th>
                ))}
                <th>Records</th>
              </tr>
            </thead>
            <tbody className="max-sm:block">
              {groups[group].map((k) => {
                const [title, allowed, tip] = admin.sections[k],
                  rule = policy[k] || '';
                return (
                  <tr
                    key={k}
                    className="border-b border-slate-100 hover:bg-slate-50 max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:p-3 max-sm:gap-y-3"
                  >
                    <th className="text-left sm:px-3 sm:py-3 text-[13px] font-semibold max-sm:w-3/5">
                      <button title={tip} onClick={() => setHint(hint === tip ? '' : tip)}>
                        {title}
                      </button>
                    </th>
                    {Object.keys(actions).map((a) => (
                      <td
                        key={a}
                        className={
                          'max-sm:order-last max-sm:w-1/5 ' + (!allowed.includes(a) ? 'max-sm:hidden' : '')
                        }
                      >
                        {allowed.includes(a) ? (
                          <label className="max-sm:flex max-sm:flex-col max-sm:items-center max-sm:gap-1">
                            <span className="text-xs text-slate-600 sm:hidden">{actions[a]}</span>
                            <input
                              type="checkbox"
                              aria-label={title + ' · ' + actions[a]}
                              checked={rule.includes(a)}
                              disabled={!employee}
                              onChange={() => tick(k, a)}
                              className="size-[17px] cursor-pointer align-middle accent-pink-700 disabled:opacity-40"
                            />
                          </label>
                        ) : (
                          <span className="text-slate-300">–</span>
                        )}
                      </td>
                    ))}
                    <td className="sm:pr-2 max-sm:text-right max-sm:w-2/5">
                      <select
                        aria-label={title + ' · Records'}
                        value={rule.includes('*') ? 'all' : 'assigned'}
                        disabled={!rule || !employee}
                        className={
                          'text-xs p-1.5 border rounded-md max-w-full disabled:text-slate-400 ' +
                          (rule.includes('*')
                            ? 'text-amber-800 border-amber-300 bg-amber-50'
                            : 'border-slate-200')
                        }
                        onChange={() => tick(k, '*')}
                      >
                        <option value="assigned">
                          {!rule ? 'Off' : k === 'project' ? 'Assigned briefs' : 'Assigned'}
                        </option>
                        <option value="all">{k === 'project' ? 'All briefs' : 'All records'}</option>
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="p-4 space-y-3">
          {missing.map(({ department, key, parent }) => (
            <div
              key={department + key}
              role="alert"
              className="rounded-lg bg-amber-50 text-amber-900 p-3 text-sm"
            >
              <p>
                {pretty(department)} · To add {admin.sections[key][0]}, enable View for{' '}
                {admin.sections[parent][0]} or clear Add.
              </p>
              <div className="flex flex-wrap gap-4 mt-2">
                <button
                  className={pink}
                  onClick={() => update({ ...draft.rules[department], [parent]: 'v' }, department)}
                >
                  {parent === 'project'
                    ? 'Show all ' + pretty(department) + ' projects'
                    : 'Allow assigned ' + admin.sections[parent][0].toLowerCase()}
                </button>
                <button
                  className={pink}
                  onClick={() =>
                    update(
                      {
                        ...draft.rules[department],
                        [key]: draft.rules[department][key].replace('a', ''),
                      },
                      department
                    )
                  }
                >
                  Clear Add for {admin.sections[key][0]}
                </button>
              </div>
            </div>
          ))}
          {hint && <p className="bg-slate-50 rounded-lg p-3 text-xs">{hint}</p>}
          <p className="text-xs leading-relaxed text-slate-500">
            Assigned limits this row to linked work. All records shows this section in {pretty(area)}.
            Unassigned projects stay read only. Removing View clears the row. Select a section name for
            details.
          </p>
          <div className="flex gap-3 items-center flex-wrap justify-between">
            <button className={pink} disabled={!employee} onClick={() => update({})}>
              Clear {pretty(area)}
            </button>
            {dirty && (
              <button className="btn-ghost" onClick={() => setDraft(current)}>
                Discard draft
              </button>
            )}
            <button
              className={button}
              disabled={!dirty || busy || missing.length > 0}
              onClick={() => setModal('review')}
            >
              Review changes {dirty ? '(' + diff.length + ')' : ''}
              <ArrowRight size={16} />
            </button>
          </div>
        </div>
      </section>
      <aside className={card + ' p-5'}>
        <h3 className="font-bold flex gap-2 items-center">
          <Eye size={18} className="text-pink-700" />
          Employee preview
        </h3>
        <p className="text-xs text-gray-500 mt-1">
          {pretty(area)} · {dirty ? 'Draft' : 'Saved rules'}
        </p>
        {!user.isActive ? (
          <p className="my-4">Sign-in paused</p>
        ) : !employee || !Object.keys(policy).length ? (
          <div className="py-8 text-center text-gray-500">
            <LockKeyhole size={22} className="mx-auto mb-2" />
            <p className="text-sm">No access</p>
          </div>
        ) : (
          <div className="my-3 divide-y divide-slate-100">
            {list
              .filter((k) => policy[k])
              .map((k) => (
                <div className="text-sm py-2" key={k}>
                  <b>{admin.sections[k][0]}</b>
                  <p className="text-xs text-gray-500 mt-0.5">{permissionText(policy[k], k)}</p>
                </div>
              ))}
          </div>
        )}
        <button
          className="btn-outline w-full justify-center"
          disabled={!employee || !user.isActive || !Object.keys(policy).length || missing.length > 0}
          onClick={() => setModal('preview')}
        >
          Preview as {user.name.split(' ')[0]}
        </button>
        <hr className="my-4 border-gray-100" />
        <button
          className={pink + ' disabled:text-gray-400'}
          disabled={!employee || dirty}
          onClick={() => setModal('links')}
        >
          Manage assigned work
        </button>
        <p className="text-xs text-slate-500 mt-2">
          {dirty
            ? 'Save your changes before linking records.'
            : 'Link individual records, including deliverables previously assigned by name.'}
        </p>
        <div className="bg-gray-50 p-3 mt-5 rounded-xl text-xs text-slate-600 leading-relaxed">
          <b>Owner only</b>
          <br />
          Login controls, permissions, deletion, refunds and final delivery.
        </div>
      </aside>
      {modal === 'preview' && <Preview {...{ admin, user, draft, area, close }} />}
      {(modal === 'links' || modal === 'projects') && employee && (
        <Links
          {...{ admin, area, employee, close, updated }}
          initialSection={modal === 'projects' ? 'project' : 'delivery'}
        />
      )}
      {modal === 'password' && (
        <Modal isOpen onClose={close} title={'Reset password for ' + user.name}>
          <form onSubmit={resetPassword} className="space-y-4 text-sm">
            <p className={text}>
              This ends all sessions for {user.email} and revokes temporary phone access. Their bookings,
              permissions and paused status stay unchanged. Share the new password privately.
            </p>
            <PasswordField name="newPassword" label="New employee password" minLength={14} />
            <button className={button} disabled={busy}>
              Change employee password
            </button>
          </form>
        </Modal>
      )}
      {modal === 'pause' && (
        <Modal isOpen onClose={close} title={(user.isActive ? 'Pause ' : 'Resume ') + user.name + '?'}>
          <p className="mb-4 text-sm">
            {user.isActive
              ? 'This ends their sessions and cancels temporary requests. Crew bookings stay intact.'
              : 'Resume the last saved permissions. Previous sessions and temporary access stay revoked.'}
          </p>
          <button className={button} disabled={busy} onClick={pause}>
            Confirm
          </button>
        </Modal>
      )}
      {modal === 'review' && (
        <Modal isOpen onClose={close} title={'Review access · ' + user.name}>
          <form onSubmit={save} className="space-y-4 text-sm">
            {diff.some((i) => i.risk) && (
              <p className="p-3 bg-amber-50 text-amber-900 rounded-lg">
                Check the profile and any expanded permissions carefully. Exported files can remain available
                after access ends.
              </p>
            )}
            {diff.map((r) => (
              <div key={r.title} className="border-b border-gray-100 pb-2">
                <b>{r.title}</b>
                <p className="text-gray-500">
                  {r.before} → <span className="text-pink-700">{r.after}</span>
                </p>
              </div>
            ))}
            <label className="block">
              Reason for change{' '}
              <input
                name="reason"
                className="input mt-1"
                maxLength={250}
                placeholder="Optional note for activity history"
              />
            </label>
            {!admin.active && (
              <p className="text-amber-900 bg-amber-50 rounded-lg p-3">
                Staff access is off. Save these permissions first, then activate staff access when ready.
              </p>
            )}
            <button className={button} disabled={busy}>
              Save permissions
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}

export default function EmployeeAccess() {
  const {
    data: admin,
    error,
    refetch,
  } = useQuery<Admin>({
    queryKey: ['accessAdmin'],
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async () => (await api.get('/access/admin')).data.data,
  });
  const [uid, setUid] = useState(''),
    [q, setQ] = useState(''),
    [tab, setTab] = useState('Employees'),
    [modal, setModal] = useState(''),
    [busy, setBusy] = useState(false);
  const [restore, setRestore] = useState<Draft>(),
    [dirty, setDirty] = useState(false),
    [version, setVersion] = useState(0);
  const user = admin?.users.find((p) => p.id === uid) || admin?.users[0];
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  if (error || !admin)
    return (
      <div className="p-10">
        {error ? message(error) : 'Loading employee access…'}{' '}
        <button className={pink} onClick={() => refetch()}>
          Refresh
        </button>
      </div>
    );
  const current = admin;
  const ready = admin.users.filter(
    ({ isActive, accessProfile }) =>
      isActive &&
      accessProfile?.employeeId &&
      admin.employees.some((person) => person.id === accessProfile.employeeId) &&
      departments.some((d) => Object.keys(accessProfile.rules[d] || {}).length > 0)
  );
  const employees = admin.users.filter((u) =>
    [u.name, u.email, u.role].join(' ').toLowerCase().includes(q.trim().toLowerCase())
  );
  const pending = admin.requests.filter((r) => r.status === 'PENDING').length;
  function move(t: string, id = uid, old?: Draft) {
    if (dirty && !confirm('Discard unsaved permission changes?')) return;
    setDirty(false);
    setTab(t);
    setUid(id);
    setRestore(old);
    setVersion((v) => v + 1);
    setQ('');
  }
  async function request(id: string, status: string) {
    setBusy(true);
    try {
      await api.patch('/access/requests/' + id, { status });
      await refetch();
      toast.success('Request updated');
    } catch (e) {
      toast.error(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function switchAccess(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post('/access/switch', { enabled: !current.active });
      await refetch();
      setModal('');
      toast.success(current.active ? 'Staff access suspended' : 'Staff access activated');
    } catch (e) {
      toast.error(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    setRestore(undefined);
    return refetch();
  }
  const close = () => setModal('');
  return (
    <div className="min-h-screen bg-[#f5f6f9] text-slate-900">
      <header className="bg-white border-b border-slate-200">
        <div className="flex flex-wrap items-center justify-between gap-3 mx-auto px-4 sm:px-8 max-w-[1500px] py-4">
          <Brand sub="Owner workspace" />
          <nav className="flex flex-wrap gap-1 text-sm order-last lg:order-0">
            {Object.entries({ Employees: Users, Requests: Inbox, Activity: History }).map(([name, Icon]) => (
              <button
                key={name}
                className={selectedTab(tab === name) + ' flex gap-1.5 items-center'}
                onClick={() => move(name)}
              >
                <Icon size={16} />
                {name}
                {name === 'Requests' && pending > 0 && ' (' + pending + ')'}
              </button>
            ))}
          </nav>
          <Link className="btn-outline" to="/settings">
            <ArrowLeft size={15} />
            Settings
          </Link>
        </div>
      </header>
      <main className="max-w-[1500px] px-4 sm:px-8 py-6 mx-auto">
        <div className="flex items-center gap-3 justify-between flex-wrap mb-5">
          <div>
            <h1 className="text-[28px] font-bold tracking-tight">
              {tab === 'Employees'
                ? 'Employee access'
                : tab === 'Requests'
                  ? 'Access requests'
                  : 'Activity history'}
            </h1>
            <p className={text}>Choose who can see and change each part of your CRM.</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button className="btn-outline" aria-label="Refresh" disabled={dirty} onClick={() => refresh()}>
              <RefreshCw size={16} />
            </button>
            <button
              disabled={admin.locked || dirty || busy}
              className={admin.active ? 'btn-outline' : button}
              onClick={() => setModal('switch')}
            >
              {admin.active ? 'Suspend all staff' : 'Activate staff access'}
            </button>
          </div>
        </div>
        {!admin.active && (
          <div
            id="staff-status"
            role="status"
            className="mb-5 px-4 py-3 bg-amber-50 border border-amber-100 rounded-xl text-sm text-amber-900"
          >
            {admin.locked ? (
              'Staff access is locked on the server.'
            ) : (
              <>
                <strong>Staff access is off.</strong>{' '}
                {dirty
                  ? 'Review and save your changes before you activate staff access.'
                  : 'Select Activate staff access to let employees use their saved permissions.'}
              </>
            )}
          </div>
        )}
        {tab === 'Employees' && (
          <div className="grid grid-cols-1 lg:grid-cols-[228px_minmax(0,1fr)] xl:grid-cols-[234px_minmax(0,1fr)_263px] items-start gap-4">
            <aside className={card + ' p-3'}>
              <div className="flex justify-between items-center p-2">
                <h3 className="font-bold">Employees</h3>
                <span className="text-xs rounded-full bg-gray-100 px-2 py-1">{admin.users.length}</span>
              </div>
              <label className="relative block mt-2 mb-3">
                <Search size={16} className="absolute top-3.5 left-3 text-gray-400" />
                <input
                  type="search"
                  placeholder="Find name or role"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  className="input pl-9!"
                />
              </label>
              <div className="max-h-52 lg:max-h-[58vh] overflow-y-auto">
                {employees.map((p) => (
                  <button
                    key={p.id}
                    className={
                      'flex p-2.5 gap-2 w-full items-center rounded-xl text-left text-sm border mb-1 ' +
                      (p.id === user?.id
                        ? 'border-pink-200 bg-pink-50 text-pink-800'
                        : 'border-transparent hover:bg-slate-50')
                    }
                    onClick={() => move('Employees', p.id)}
                  >
                    <Avatar user={p} />
                    <div className="min-w-0 flex-1">
                      <b className="block truncate">{p.name}</b>
                      <p className="text-xs text-gray-500">
                        {pretty(p.role)}
                        {!p.isActive ? ' · Paused' : !p.accessProfile?.employeeId ? ' · Unlinked' : ''}
                      </p>
                    </div>
                    {p.id === user?.id && <ChevronRight size={14} />}
                  </button>
                ))}
                {!employees.length && <p className="text-sm text-slate-500 p-3">No matching logins</p>}
              </div>
              <Link to="/settings" className={pink + ' p-2 block mt-2'}>
                Create a login →
              </Link>
            </aside>
            {user ? (
              <Editor
                key={user.id + '-' + version + '-' + user.accessProfile?.revision}
                {...{ user, admin, restore, updated: refresh, markDirty: setDirty }}
              />
            ) : (
              <div className={card + ' p-6'}>
                Create a staff login in Settings to start assigning permissions.
              </div>
            )}
          </div>
        )}
        {tab === 'Requests' && (
          <section className={card + ' p-6 space-y-4'}>
            <p className={text}>
              Only the selected client phone number is visible on the shoot date until 6 PM IST. Regular
              contact permissions are separate.
            </p>
            {!admin.requests.length && <p>No pending or active phone requests.</p>}
            {admin.requests.map((r) => (
              <article
                key={r.id}
                className="border-t border-gray-100 pt-4 flex gap-4 flex-wrap justify-between items-center"
              >
                <div>
                  <b>
                    {r.user.name} · {r.assignment.event.eventName} · {r.assignment.event.customer.fullName}
                  </b>
                  <p className={text}>
                    {pretty(r.domain)} · {pretty(r.status)} · Ends {nowLabel(r.expiresAt)}
                  </p>
                  <p className="my-2 break-all">{r.reason}</p>
                </div>
                {r.status === 'PENDING' ? (
                  <div className="flex gap-2">
                    <button className="btn-outline" disabled={busy} onClick={() => request(r.id, 'DECLINED')}>
                      Decline
                    </button>
                    <button
                      className={button}
                      disabled={busy || !admin.active}
                      onClick={() => request(r.id, 'APPROVED')}
                    >
                      Allow until 6 PM
                    </button>
                  </div>
                ) : (
                  <button className="btn-outline" disabled={busy} onClick={() => request(r.id, 'REVOKED')}>
                    Revoke now
                  </button>
                )}
              </article>
            ))}
          </section>
        )}
        {tab === 'Activity' && (
          <section className={card + ' p-6 divide-y divide-slate-100'}>
            <h3 className="text-base font-bold pb-3">Latest 150 actions</h3>
            {!admin.activity.length && <p className="py-4">No decisions yet.</p>}
            {admin.activity.map((r) => (
              <article key={r.id} className="py-4 text-sm">
                <div className="flex flex-wrap gap-2 justify-between">
                  <b>
                    {r.action} · {r.subject}
                  </b>
                  <span className={text}>
                    {r.actor} · {nowLabel(r.createdAt)}
                  </span>
                </div>
                {r.details.before ? (
                  <details className="mt-2">
                    <summary className={pink}>Review changes</summary>
                    {changeList(admin, r.details.before, r.details.after).map((a) => (
                      <p className="py-1" key={a.title}>
                        {a.title} · {a.before} → {a.after}
                      </p>
                    ))}
                    <p className={text}>{r.details.reason}</p>
                    {admin.users.some((u) => u.id === r.details.userId) && (
                      <button
                        className="btn-outline mt-2"
                        onClick={() => move('Employees', r.details.userId, r.details.before)}
                      >
                        Restore previous rules as draft
                      </button>
                    )}
                  </details>
                ) : (
                  <p className="text-xs text-gray-500 break-all">
                    {Object.entries(r.details)
                      .map(([k, v]) => pretty(k) + ' ' + v)
                      .join(' · ')}
                  </p>
                )}
              </article>
            ))}
          </section>
        )}
      </main>
      {modal === 'switch' && (
        <Modal
          isOpen
          title={admin.active ? 'Suspend staff access?' : 'Activate reviewed access?'}
          onClose={close}
        >
          <form className="space-y-4" onSubmit={switchAccess}>
            <p>
              {admin.active
                ? 'This immediately blocks staff workspaces, ends staff sessions and cancels temporary requests. Saved permissions and projects stay intact.'
                : 'Only active logins linked to an active employee will receive their saved permissions. Unlinked accounts remain locked.'}
            </p>
            {!admin.active && (
              <div className="text-sm rounded-lg bg-slate-50 p-3">
                <b>Ready to use the CRM ({ready.length})</b>
                {ready.length ? (
                  ready.map((person) => (
                    <p key={person.id} className="mt-1 break-words">
                      {person.name} · {person.email}
                    </p>
                  ))
                ) : (
                  <p>Link a crew profile and save permissions for each employee who needs access.</p>
                )}
              </div>
            )}
            <button className={button} disabled={busy}>
              {admin.active ? 'Confirm suspension' : 'Confirm activation'}
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
