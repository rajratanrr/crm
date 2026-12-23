import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { Plus, MapPin, Calendar as CalIcon, Package, Pencil, Trash2, Search } from 'lucide-react'
import { useStore } from '../store'
import toast from 'react-hot-toast'

const statusStyle = {
  LEAD: 'bg-slate-100 text-slate-700',
  CONSULTATION: 'bg-blue-50 text-blue-700',
  PROPOSAL: 'bg-indigo-50 text-indigo-700',
  BOOKING: 'bg-purple-50 text-purple-700',
  PLANNING: 'bg-amber-50 text-amber-700',
  CONFIRMED: 'bg-emerald-50 text-emerald-700',
  SHOOTING: 'bg-brand-100 text-brand-700',
  IN_PROGRESS: 'bg-blue-50 text-blue-700',
  EDITING: 'bg-orange-50 text-orange-700',
  DELIVERY: 'bg-cyan-50 text-cyan-700',
  COMPLETED: 'bg-emerald-50 text-emerald-700',
  CANCELLED: 'bg-rose-50 text-rose-700',
}

export default function Projects({ onCreate, onEdit }) {
  const { projects, clients, deleteProject } = useStore()
  const [search, setSearch] = useState('')

  const remove = async (project) => {
    if (!window.confirm(`Delete ${project.name}? This will remove the project, its events and crew assignments.`)) return
    try {
      await deleteProject(project.id)
      toast.success('Project and events deleted')
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to delete project')
    }
  }

  const weddingProjects = useMemo(() => {
    const clientsById = new Map(clients.map(client => [client.id, client]))
    return projects
      .filter(p => p.projectType === 'WEDDING' || (!p.projectType && !p.name?.toLowerCase().includes('shoot')))
      .map(project => {
        const client = clientsById.get(project.clientId)
        const clientName = [client?.brideName, client?.groomName].filter(Boolean).join(' & ')
          || project.rawProject?.customer?.fullName || 'Client'
        const phone = project.clientPhone || client?.phone
        const email = project.clientEmail || client?.email
        const keywords = [
          project.name, clientName, project.weddingDate, project.venue, email, String(phone || '').replace(/\D/g, ''),
        ].join(' ').toLowerCase()
        return { project, clientName, phone, email, keywords }
      })
  }, [projects, clients])

  const terms = search.toLowerCase().split(/[\s&]+/).filter(term => term && term !== 'and')
  const matches = weddingProjects.filter(({ keywords }) => terms.every(term => keywords.includes(term)))

  return (
    <div className="p-6 lg:p-8 max-w-[1600px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 tracking-tight">Wedding Projects</h1>
          <p className="text-sm text-gray-500 mt-1">Manage every wedding from consultation through delivery.</p>
        </div>
        <button onClick={onCreate} className="btn-primary"><Plus size={15}/> Create Project</button>
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 flex-1">
          <Search size={17} aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input type="search" aria-label="Search wedding projects" className="input pl-10"
            placeholder="Search by project, couple, phone, venue or date"
            value={search} onChange={event => setSearch(event.target.value)} />
        </div>
        {search && <button type="button" className="btn-outline" onClick={() => setSearch('')}>Clear</button>}
        <span role="status" className="w-full text-sm text-gray-500 sm:w-auto">
          {terms.length > 0 ? `${matches.length} of ` : ''}{weddingProjects.length} {weddingProjects.length === 1 ? 'project' : 'projects'}
        </span>
      </div>

      {weddingProjects.length > 0 && matches.length === 0 && (
        <p className="card p-8 text-center text-gray-500">No wedding projects match your search.</p>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {matches.map(({ project: p, clientName, phone, email }) => {
          const budget = Number(p.totalBudget) || 0
          const paid = Number(p.amountPaid) || 0
          const pct = budget > 0 ? Math.min(100, Math.round((paid / budget) * 100)) : 0

          return (
            <motion.div key={p.id} layout whileHover={{ y: -3 }} className="card p-5 hover:shadow-card transition-shadow flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold text-gray-900 truncate" title={p.name}>{p.name}</h3>
                    <p className="text-xs text-gray-500 mt-0.5 truncate">{clientName}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className={`badge ${statusStyle[p.status] || 'bg-gray-100 text-gray-700'}`}>{p.status}</span>
                    <button onClick={() => onEdit(p)} className="p-1.5 text-gray-400 hover:text-brand-600 hover:bg-brand-50 rounded-lg transition-colors" title="Edit project" aria-label={`Edit ${p.name}`}>
                      <Pencil size={15} />
                    </button>
                    <button onClick={() => remove(p)} className="p-1.5 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors" title="Delete project" aria-label={`Delete ${p.name}`}>
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5 text-xs text-gray-600 mb-4">
                  {p.weddingDate && (
                    <div className="flex items-center gap-2 truncate">
                      <CalIcon size={13} className="text-gray-400 shrink-0"/> <span>{p.weddingDate}</span>
                    </div>
                  )}
                  {p.venue && (
                    <div className="flex items-center gap-2 truncate">
                      <MapPin size={13} className="text-gray-400 shrink-0"/> <span>{p.venue}</span>
                    </div>
                  )}
                  {phone && <p>Contact: <a className="text-blue-600 hover:underline" href={`tel:${phone}`}>{phone}</a></p>}
                  {email && <p className="break-all">{email}</p>}
                  {(p.events || []).length > 0 && <details className="pt-2">
                    <summary className="cursor-pointer font-semibold text-brand-700">Shoot schedules & crew</summary>
                    <div className="space-y-3 mt-2">
                      {p.events.map(event => <div key={event.id} className="rounded-lg border border-gray-100 p-2">
                        <p className="font-semibold">{event.name} · {event.date}</p>
                        <p>{[event.startTime, event.endTime].filter(Boolean).join(' – ')} {event.venue}</p>
                        <p>Requirements: {(event.requirements || []).map(req => `${req.role} ×${req.count}`).join(', ') || 'Not specified'}</p>
                        <p>Crew: {(event.assignments || []).map(assignment => `${assignment.employeeName} (${assignment.role?.replace(/_/g, ' ') || 'Crew'})`).join(', ') || 'Not assigned yet'}</p>
                      </div>)}
                    </div>
                  </details>}
                  <div className="flex items-center gap-2 text-gray-500">
                    <Package size={13} className="text-gray-400 shrink-0"/>
                    <span>{(p.deliverables || []).length} deliverables · {(p.events || []).length} events</span>
                  </div>
                </div>
              </div>

              <div>
                <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden mb-2">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${pct}%` }}
                    transition={{ duration: .8, ease: 'easeOut' }}
                    className="h-full bg-gradient-to-r from-brand-500 to-brand-700 rounded-full"
                  />
                </div>
                <div className="flex justify-between text-xs text-gray-500">
                  <span>₹{paid.toLocaleString('en-IN')} / ₹{budget.toLocaleString('en-IN')}</span>
                  <span className="font-semibold text-brand-600">{pct}%</span>
                </div>
              </div>
            </motion.div>
          )
        })}
      </div>

      {weddingProjects.length === 0 && (
        <div className="card p-16 text-center">
          <div className="text-gray-400 mb-3">No wedding projects yet.</div>
          <button onClick={onCreate} className="btn-primary inline-flex"><Plus size={15}/> Create your first project</button>
        </div>
      )}
    </div>
  )
}
