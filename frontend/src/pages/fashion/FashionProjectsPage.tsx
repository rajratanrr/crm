import { businessDate, inPaise, moneySum, receiptAmount } from '../../lib/finance';
import { useEffect, useState, useCallback } from 'react';
import {
  Plus, Search, Shirt, ChevronRight, X, Trash2, Edit2,
  IndianRupee, Calendar, Link2, MapPin, Film, PackagePlus,
  UserCircle, CheckCircle2, AlertCircle, Loader2, Tag, Clock,
  Building2, ExternalLink, Image as ImageIcon, Users, Settings,
} from 'lucide-react';
import {
  allPages, projectApi, customerApi, paymentApi, modelApi,
  fashionApi, deliverableApi, formatCurrency, formatDate,
} from '../../services/api';
import { useAutoSync } from '../../hooks/useAutoSync';
import Modal from '../../components/ui/Modal';
import toast from 'react-hot-toast';
import { useSearchParams } from 'react-router-dom';


// ─── Constants ──────────────────────────────────────────────────────────────
const PROJECT_STATUS = ['PLANNING', 'CONFIRMED', 'IN_PROGRESS', 'EDITING', 'COMPLETED', 'CANCELLED'];
const STUDIO_LOCATIONS = [
  'Ground Floor Bay',
  'Second Floor Bay',
  'Meraki Studio',
  'Outdoor Location',
  'Client Location',
  'Other',
];
const SHOOT_TYPES = [
  { value: 'PHOTO', label: 'Photo Only' },
  { value: 'PHOTO_VIDEO', label: 'Photo + Video' },
  { value: 'VIDEO', label: 'Video Only' },
  { value: 'UGC_CREATIVE', label: 'UGC / Creative' },
  { value: 'LOOKBOOK', label: 'Lookbook' },
  { value: 'ECOM_CATALOG', label: 'E-Commerce / Catalog' },
  { value: 'CAMPAIGN', label: 'Campaign / Editorial' },
  { value: 'REEL', label: 'Reels / Short Video' },
  { value: 'FLAT_LAY', label: 'Flat Lay / Mannequin' },
  { value: 'PREMIUM', label: 'Premium Shoot' },
  { value: 'AI_SHOOT', label: 'AI Shoot' },
];
const PRODUCT_TYPES = [
  'Saree',
  'Kurti',
  'Lehenga',
  'Western / Gown',
  'Shirt / Top',
  'Bottom / Pants',
  'Sherwani / Men',
  'Fusion / Indo-Western',
  'Kids Wear',
  'Jewellery / Accessories',
  'Footwear',
  'Other',
];
const CLOTH_TYPES = ['Saree', 'Kurti', 'Bottom', 'Shirt', 'Lehenga', 'Sherwani', 'Western', 'Fusion', 'Accessories', 'Other'];
const STATUS_COLORS: Record<string, string> = {
  PLANNING: 'bg-blue-50 text-blue-700 border-blue-200',
  IN_PROGRESS: 'bg-purple-50 text-purple-700 border-purple-200',
  COMPLETED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  CONFIRMED: 'bg-amber-50 text-amber-700 border-amber-200',
  EDITING: 'bg-orange-50 text-orange-700 border-orange-200',
  CANCELLED: 'bg-red-50 text-red-700 border-red-200',
};

// ─── Types ───────────────────────────────────────────────────────────────────
interface GarmentRow { id?: string; clothType: string; dressName: string; quantity: number; }
interface ModelAssignment { id?: string; modelId: string; modelRate: number; notes: string; model?: any; }
interface TeamRequirement { role: string; count: number; }

const CREW_ROLES = [
  'Traditional Photographer',
  'Traditional Videographer',
  'Candid Photographer',
  'Cinematic Videographer',
  'Drone',
  'Mobile Content Creator',
  'Traditional Photo Editor',
  'Traditional Video Editor',
  'Candid Photo Editor',
  'Cinematic Video Editor',
  'Drone Editor',
  'Mobile/Reel Content Editor',
];

function emptyProject() {
  return {
    name: '',
    customerId: '',
    brand: '',
    status: 'PLANNING',
    budget: '',       // contractAmount (client-facing)
    baseBudget: '',   // internal production budget
    studioAmount: '', // studio production amount
    advanceAmount: '', // advance payment received upfront
    quantity: '',     // total dresses / looks
    productType: '',  // product type(s)
    shootDate: '',
    clothInDate: '',
    clothOutDate: '',
    studioLocation: '',
    shootType: '',
    driveLink: '',
    notes: '',
    applyGst: false,  // 18% GST toggle
  };
}

// ─── Main Component ───────────────────────────────────────────────────────────
export default function FashionProjectsPage() {
  const [searchParams] = useSearchParams();
  const [projects, setProjects] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedProject, setSelectedProject] = useState<any>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Create / Edit project modal
  const [isProjectModalOpen, setIsProjectModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<any>(null);
  const [projectForm, setProjectForm] = useState(emptyProject());
  const [customers, setCustomers] = useState<any[]>([]);
  const [selectedClientData, setSelectedClientData] = useState<any>(null);
  const [modalModelAssignments, setModalModelAssignments] = useState<ModelAssignment[]>([]);
  const [formSaving, setFormSaving] = useState(false);

  // Garment requirements (inline in detail panel)
  const [garments, setGarments] = useState<GarmentRow[]>([]);
  const [garmentSaving, setGarmentSaving] = useState(false);

  // Model assignments (inline in detail panel)
  const [modelAssignments, setModelAssignments] = useState<ModelAssignment[]>([]);
  const [allModels, setAllModels] = useState<any[]>([]);
  const [modelSaving, setModelSaving] = useState(false);

  // Team requirements (role + count, stored as JSON in creativeTeam)
  const [teamRequirements, setTeamRequirements] = useState<TeamRequirement[]>([]);
  const [teamReqSaving, setTeamReqSaving] = useState(false);
  const [teamReqModalOpen, setTeamReqModalOpen] = useState(false);

  // Quick payment modal & inline advance entry
  const [isPayModalOpen, setIsPayModalOpen] = useState(false);
  const [payForm, setPayForm] = useState({ amount: '', paymentMethod: 'UPI', paymentStatus: 'ADVANCE', notes: '' });
  const [paySaving, setPaySaving] = useState(false);
  const [quickAdvanceAmount, setQuickAdvanceAmount] = useState('');
  const [quickAdvanceMethod, setQuickAdvanceMethod] = useState('UPI');
  const [quickAdvanceSaving, setQuickAdvanceSaving] = useState(false);

  // Deliverables modal
  const [isDeliverableModalOpen, setIsDeliverableModalOpen] = useState(false);
  const [deliverableForm, setDeliverableForm] = useState({
    type: 'LOOKBOOK',
    quantity: 1,
    dueDate: new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0],
    deliveryLink: '',
    notes: '',
  });
  const [delivSaving, setDelivSaving] = useState(false);


  // ─── Loaders ────────────────────────────────────────────────────────────────
  const loadProjects = useCallback(async () => {
    try {
      const [projRes, custRes, modsRes] = await Promise.all([
        projectApi.getAll({ type: 'FASHION', search: search || undefined }),
        allPages(customerApi.getAll, { clientType: 'FASHION' }),
        modelApi.getAll(),
      ]);
      setProjects((projRes.data.data || []).filter((p: any) => p.projectType === 'FASHION'));
      setCustomers(custRes);
      setAllModels(modsRes.data.data || []);
    } catch {
      // Silent fail on auto-sync
    } finally {
      setLoading(false);
    }
  }, [search]);

  const loadDetail = async (id: string) => {
    setDetailLoading(true);
    try {
      const projRes = await projectApi.getOne(id);
      setSelectedProject(projRes.data.data);

      try {
        const [garReqs, modAssigns, modsRes] = await Promise.all([
          projectApi.getGarments(id),           // /api/projects/:id/garments
          projectApi.getModels(id),             // /api/projects/:id/models
          allModels.length > 0 ? Promise.resolve({ data: { data: allModels } }) : modelApi.getAll(),
        ]);
        setGarments(
          (garReqs.data?.data || []).map((g: any) => ({
            id: g.id, clothType: g.clothType, dressName: g.dressName, quantity: g.quantity,
          }))
        );
        setModelAssignments(
          (modAssigns.data?.data || []).map((a: any) => ({
            id: a.id, modelId: a.modelId, modelRate: Number(a.modelRate), notes: a.notes || '', model: a.model,
          }))
        );
        if (modsRes?.data?.data && allModels.length === 0) {
          setAllModels(modsRes.data.data);
        }
      } catch (subErr) {
        console.warn('Sub-resource fetch warning:', subErr);
      }
      // Parse team requirements from creativeTeam JSON
      try {
        const ct = projRes.data.data?.creativeTeam;
        if (ct) {
          const parsed = JSON.parse(ct);
          if (Array.isArray(parsed)) setTeamRequirements(parsed);
          else setTeamRequirements([]);
        } else {
          setTeamRequirements([]);
        }
      } catch { setTeamRequirements([]); }
    } catch (err: any) {
      console.error('Failed to load project details:', err);
      toast.error(err.response?.data?.message || 'Failed to load project details');
    } finally {
      setDetailLoading(false);
    }
  };

  useEffect(() => { setLoading(true); loadProjects(); }, [loadProjects]);

  // Auto-sync: refresh every 10s + on tab focus for cross-employee real-time updates
  useAutoSync(async () => {
    await loadProjects();
    if (selectedProject && !detailLoading) {
      const id = selectedProject.id;
      try {
        const { data } = await projectApi.getOne(id);
        // Refresh saved details without replacing unsaved inline forms.
        setSelectedProject((current: any) => current?.id === id ? data.data : current);
      } catch {
        // Keep the last loaded details while a background refresh is unavailable.
      }
    }
  }, 10000);

  // ─── Project CRUD ────────────────────────────────────────────────────────────
  const openCreateModal = async () => {
    setEditingProject(null);
    setProjectForm(emptyProject());
    setSelectedClientData(null);
    setModalModelAssignments([]);
    if (customers.length === 0) {
      try {
        setCustomers(await allPages(customerApi.getAll, { clientType: 'FASHION' }));
      } catch {}
    }
    if (allModels.length === 0) {
      try {
        const { data } = await modelApi.getAll();
        setAllModels(data.data || []);
      } catch {}
    }
    setIsProjectModalOpen(true);
  };

  const gstContract = (p: any) => p?.contracts?.find((c: any) => c.status !== 'CANCELLED' &&
    Number(c.tax) > 0 && Number(c.discount) === 0 && inPaise(c.tax) === Math.round(inPaise(c.subtotal) * 18 / 100) &&
    inPaise(c.subtotal) + inPaise(c.tax) === inPaise(p.budget));

  const openEditModal = async (p: any) => {
    const taxed = gstContract(p);
    const foundCust = customers.find((c) => c.id === p.customerId) || p.customer;
    setSelectedClientData(foundCust || null);

    setEditingProject(p);
    setProjectForm({
      name: p.name || '',
      customerId: p.customerId || '',
      brand: p.brand || foundCust?.companyName || '',
      status: p.status || 'PLANNING',
      budget: String(p.contractSubtotal ?? taxed?.subtotal ?? p.contractAmount ?? p.budget ?? 0),
      baseBudget: p.baseBudget ? String(p.baseBudget) : '',
      studioAmount: p.studioAmount ? String(p.studioAmount) : (p.baseBudget ? String(p.baseBudget) : ''),
      applyGst: p.applyGst ?? !!taxed,
      advanceAmount: '',
      quantity: p.quantity != null ? String(p.quantity) : '',
      productType: p.productType || '',
      shootDate: p.shootDate ? p.shootDate.split('T')[0] : '',
      clothInDate: p.clothInDate ? p.clothInDate.split('T')[0] : '',
      clothOutDate: p.clothOutDate ? p.clothOutDate.split('T')[0] : '',
      studioLocation: p.studioLocation || '',
      shootType: p.shootType || '',
      driveLink: p.driveLink || '',
      notes: p.notes || '',
    });

    try {
      const { data } = await projectApi.getModels(p.id);
      setModalModelAssignments(
        (data.data || []).map((a: any) => ({
          id: a.id,
          modelId: a.modelId,
          modelRate: Number(a.modelRate) || 0,
          notes: a.notes || '',
          model: a.model,
        }))
      );
    } catch {
      toast.error('Could not load assigned models. Please try opening the project again.');
      return;
    }

    if (customers.length === 0) {
      try {
        setCustomers(await allPages(customerApi.getAll, { clientType: 'FASHION' }));
      } catch {}
    }
    if (allModels.length === 0) {
      try {
        const { data } = await modelApi.getAll();
        setAllModels(data.data || []);
      } catch {}
    }
    setIsProjectModalOpen(true);
  };

  const toggleProjectShootType = (val: string) => {
    const current = projectForm.shootType ? projectForm.shootType.split(',').map((s) => s.trim()).filter(Boolean) : [];
    let updated: string[];
    if (current.includes(val)) {
      updated = current.filter((x) => x !== val);
    } else {
      updated = [...current, val];
    }
    setProjectForm((prev) => ({ ...prev, shootType: updated.join(', ') }));
  };

  const toggleProjectProductType = (val: string) => {
    const current = projectForm.productType ? projectForm.productType.split(',').map((s) => s.trim()).filter(Boolean) : [];
    let updated: string[];
    if (current.includes(val)) {
      updated = current.filter((x) => x !== val);
    } else {
      updated = [...current, val];
    }
    setProjectForm((prev) => ({ ...prev, productType: updated.join(', ') }));
  };

  const toggleModalModel = (modelId: string) => {
    if (modalModelAssignments.some((a) => a.modelId === modelId)) {
      setModalModelAssignments((prev) => prev.filter((a) => a.modelId !== modelId));
    } else {
      const found = allModels.find((m) => m.id === modelId);
      const clientRateObj = selectedClientData?.fashionClientModels?.find((cm: any) => cm.modelId === modelId);
      const defaultRate = clientRateObj ? Number(clientRateObj.defaultRate) : 0;
      setModalModelAssignments((prev) => [
        ...prev,
        { modelId, modelRate: defaultRate, notes: clientRateObj?.notes || '', model: found },
      ]);
    }
  };

  const updateModalModelRate = (index: number, rate: string) => {
    setModalModelAssignments((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], modelRate: Number(rate) || 0 };
      return copy;
    });
  };

  const updateModalModelNotes = (index: number, notes: string) => {
    setModalModelAssignments((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], notes };
      return copy;
    });
  };

  const removeModalModel = (index: number) => {
    setModalModelAssignments((prev) => prev.filter((_, i) => i !== index));
  };

  const handleClientSelect = async (customerId: string) => {
    setProjectForm((prev) => ({ ...prev, customerId }));
    if (!customerId) {
      setSelectedClientData(null);
      setModalModelAssignments([]);
      return;
    }

    let client = customers.find((c) => c.id === customerId);
    if (!client || !client.fashionClientModels) {
      try {
        const { data } = await customerApi.getOne(customerId);
        client = data.data;
      } catch {}
    }
    setSelectedClientData(client || null);

    // Auto-prefill all shoot specifications from client profile
    if (client) {
      const brandOrName = client.companyName || client.fullName;
      setProjectForm((prev) => ({
        ...prev,
        customerId,
        name: prev.name || `${brandOrName} Campaign`,
        brand: client.companyName || prev.brand || '',
        shootType: prev.shootType || client.shootType || '',
        productType: prev.productType || client.productType || '',
        quantity: prev.quantity || (client.garmentCount ? String(client.garmentCount) : ''),
        budget: prev.budget || (client.projectAmount ? String(client.projectAmount) : ''),
        studioAmount: prev.studioAmount || (client.studioAmount ? String(client.studioAmount) : ''),
        baseBudget: prev.baseBudget || (client.studioAmount ? String(client.studioAmount) : ''),
        shootDate: prev.shootDate || (client.shootDate ? client.shootDate.split('T')[0] : ''),
        clothInDate: prev.clothInDate || (client.clothInDate ? client.clothInDate.split('T')[0] : ''),
        clothOutDate: prev.clothOutDate || (client.clothOutDate ? client.clothOutDate.split('T')[0] : ''),
        driveLink: prev.driveLink || client.driveLink || '',
      }));
    }

    // Auto-load client default models and agreed rates from backend
    if (client?.fashionClientModels && client.fashionClientModels.length > 0) {
      const assigns: ModelAssignment[] = client.fashionClientModels.map((cm: any) => ({
        modelId: cm.modelId,
        modelRate: Number(cm.defaultRate) || 0,
        notes: cm.notes || '',
        model: cm.model || allModels.find((m) => m.id === cm.modelId),
      }));
      setModalModelAssignments(assigns);
    } else {
      try {
        const { data } = await fashionApi.getClientModels(customerId);
        const assigns: ModelAssignment[] = (data.data || []).map((cm: any) => ({
          modelId: cm.modelId,
          modelRate: Number(cm.defaultRate) || 0,
          notes: cm.notes || '',
          model: cm.model || allModels.find((m) => m.id === cm.modelId),
        }));
        setModalModelAssignments(assigns);
      } catch {
        setModalModelAssignments([]);
      }
    }
  };

  const handleProjectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectForm.customerId) {
      toast.error('Fashion Client is required');
      return;
    }

    const client = customers.find((c) => c.id === projectForm.customerId);
    const clientName = client?.companyName || client?.fullName || 'Client';
    const shootLabel = projectForm.brand || projectForm.shootType || 'Fashion Shoot';
    const finalName = projectForm.name?.trim() || `${clientName} - ${shootLabel}`;

    setFormSaving(true);
    try {
      const resolvedStudioAmount = Number(projectForm.studioAmount) || Number(projectForm.baseBudget) || 0;
      const payload = {
        ...projectForm,
        name: finalName,
        projectType: 'FASHION',
        contractSubtotal: Number(projectForm.budget) || 0,
        budget: budgetBaseForGst,
        baseBudget: Number(projectForm.baseBudget) || resolvedStudioAmount || 0,
        studioAmount: resolvedStudioAmount,
        quantity: projectForm.quantity !== '' ? parseInt(String(projectForm.quantity), 10) || 0 : 0,
        advanceAmount: editingProject ? 0 : Number(projectForm.advanceAmount) || 0,
        removeGst: !!gstContract(editingProject) && !projectForm.applyGst,
        shootDate: projectForm.shootDate || null,
        clothInDate: projectForm.clothInDate || null,
        clothOutDate: projectForm.clothOutDate || null,
        productType: projectForm.productType || null,
        shootType: projectForm.shootType || null,
        brand: projectForm.brand || null,
        driveLink: projectForm.driveLink || null,
        endDate: null,
        modelAssignments: modalModelAssignments.map((a) => ({
          modelId: a.modelId,
          modelRate: Number(a.modelRate) || 0,
          notes: a.notes || '',
        })),
      };
      if (editingProject) {
        await projectApi.update(editingProject.id, payload);
        toast.success('Fashion shoot updated');
      } else {
        await projectApi.create(payload);
        toast.success('Fashion shoot created');
      }
      setIsProjectModalOpen(false);
      loadProjects();
      if (selectedProject && editingProject?.id === selectedProject.id) {
        loadDetail(editingProject.id);
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Error saving project');
    } finally {
      setFormSaving(false);
    }
  };

  const handleDeleteProject = async (id: string, name: string) => {
    if (!window.confirm(`Delete project "${name}" and its events and crew assignments? This cannot be undone.`)) return;
    try {
      await projectApi.delete(id);
      toast.success('Project deleted');
      if (selectedProject?.id === id) setSelectedProject(null);
      loadProjects();
    } catch { toast.error('Failed to delete project'); }
  };

  // ─── Garment Requirements ────────────────────────────────────────────────────
  const addGarmentRow = () => {
    setGarments((prev) => [...prev, { clothType: CLOTH_TYPES[0], dressName: '', quantity: 1 }]);
  };

  const updateGarmentRow = (idx: number, field: keyof GarmentRow, value: any) => {
    setGarments((prev) => prev.map((g, i) => i === idx ? { ...g, [field]: value } : g));
  };

  const removeGarmentRow = async (idx: number) => {
    const row = garments[idx];
    if (row.id) {
      try { await fashionApi.deleteGarmentRequirement(row.id); } catch {}
    }
    setGarments((prev) => prev.filter((_, i) => i !== idx));
  };

  const saveGarments = async () => {
    if (!selectedProject) return;
    setGarmentSaving(true);
    try {
      await projectApi.bulkGarments(selectedProject.id, garments.map(g => ({
        clothType: g.clothType, dressName: g.dressName, quantity: g.quantity,
      })));
      toast.success('Garment requirements saved');
      loadDetail(selectedProject.id);
    } catch { toast.error('Failed to save garment requirements'); }
    finally { setGarmentSaving(false); }
  };

  // ─── Model Assignments ───────────────────────────────────────────────────────
  const addModelAssignment = () => {
    if (allModels.length === 0) { toast.error('No models in roster. Add models first.'); return; }
    const used = modelAssignments.map(a => a.modelId);
    const available = allModels.filter(m => !used.includes(m.id));
    if (available.length === 0) { toast.error('All models are already assigned'); return; }
    setModelAssignments(prev => [...prev, { modelId: available[0].id, modelRate: 0, notes: '' }]);
  };

  const updateModelAssignment = (idx: number, field: keyof ModelAssignment, value: any) => {
    setModelAssignments(prev => prev.map((a, i) => i === idx ? { ...a, [field]: value } : a));
  };

  const removeModelAssignment = async (idx: number) => {
    const row = modelAssignments[idx];
    if (row.id) {
      try { await projectApi.removeModel(selectedProject!.id, row.id); toast.success('Model removed'); } catch {}
    }
    setModelAssignments(prev => prev.filter((_, i) => i !== idx));
  };

  const saveModelAssignments = async () => {
    if (!selectedProject) return;
    setModelSaving(true);
    try {
      for (const assignment of modelAssignments) {
        // Uses upsert — safe to call for both new and existing
        await projectApi.addModel(selectedProject.id, {
          modelId: assignment.modelId,
          modelRate: Number(assignment.modelRate) || 0,
          notes: assignment.notes,
        });
      }
      toast.success('Model assignments saved');
      loadDetail(selectedProject.id);
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to save model assignments');
    } finally { setModelSaving(false); }
  };

  // ─── Team Requirements ───────────────────────────────────────────────────────
  const toggleTeamRole = (role: string) => {
    setTeamRequirements(prev => {
      const exists = prev.find(r => r.role === role);
      if (exists) return prev.filter(r => r.role !== role);
      return [...prev, { role, count: 1 }];
    });
  };

  const updateTeamRoleCount = (role: string, count: number) => {
    setTeamRequirements(prev => prev.map(r => r.role === role ? { ...r, count: Math.max(1, count) } : r));
  };

  const saveTeamRequirements = async () => {
    if (!selectedProject) return;
    setTeamReqSaving(true);
    try {
      await projectApi.update(selectedProject.id, {
        creativeTeam: JSON.stringify(teamRequirements),
      });
      toast.success('Team requirements saved');
      loadDetail(selectedProject.id);
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to save team requirements');
    } finally { setTeamReqSaving(false); }
  };

  // ─── Quick Payment ────────────────────────────────────────────────────────────
  const openPayModal = () => {
    setPayForm({ amount: '', paymentMethod: 'UPI', paymentStatus: 'ADVANCE', notes: '' });
    setIsPayModalOpen(true);
  };

  const handlePaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payForm.amount || Number(payForm.amount) <= 0) { toast.error('Enter a valid amount'); return; }
    setPaySaving(true);
    try {
      await paymentApi.create({
        customerId: selectedProject.customerId,
        projectId: selectedProject.id,
        domain: 'FASHION',
        amount: Number(payForm.amount),
        paymentMethod: payForm.paymentMethod,
        paymentType: payForm.paymentStatus === 'DONE' ? 'INSTALLMENT' : 'ADVANCE',
        paymentStatus: payForm.paymentStatus,
        paymentDate: businessDate(),
        notes: payForm.notes,
      });
      toast.success('Payment recorded');
      setIsPayModalOpen(false);
      loadDetail(selectedProject.id);
      loadProjects();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to record payment');
    } finally { setPaySaving(false); }
  };

  const handleQuickAdvanceSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!selectedProject || !quickAdvanceAmount) return;
    const amt = Number(quickAdvanceAmount);
    if (isNaN(amt) || amt <= 0) {
      toast.error('Enter a valid advance amount');
      return;
    }
    setQuickAdvanceSaving(true);
    try {
      await paymentApi.create({
        customerId: selectedProject.customerId,
        projectId: selectedProject.id,
        domain: 'FASHION',
        amount: amt,
        paymentMethod: quickAdvanceMethod,
        paymentType: 'ADVANCE',
        paymentStatus: 'ADVANCE',
        paymentDate: businessDate(),
        notes: 'Advance payment recorded',
      });
      toast.success(`Advance payment of ${formatCurrency(amt)} recorded`);
      setQuickAdvanceAmount('');
      loadDetail(selectedProject.id);
      loadProjects();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to record advance');
    } finally {
      setQuickAdvanceSaving(false);
    }
  };

  // ─── Deliverables Handlers ───────────────────────────────────────────────────
  const openDeliverableModal = () => {
    setDeliverableForm({
      type: 'LOOKBOOK',
      quantity: 1,
      dueDate: new Date(Date.now() + 14 * 86400000).toISOString().split('T')[0],
      deliveryLink: selectedProject?.driveLink || '',
      notes: '',
    });
    setIsDeliverableModalOpen(true);
  };

  const handleCreateDeliverable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject) return;
    setDelivSaving(true);
    try {
      await deliverableApi.create({
        projectId: selectedProject.id,
        domain: 'FASHION',
        type: deliverableForm.type,
        quantity: Number(deliverableForm.quantity) || 1,
        dueDate: deliverableForm.dueDate || null,
        deliveryLink: deliverableForm.deliveryLink || null,
        notes: deliverableForm.notes || null,
        status: 'PENDING',
      });
      toast.success('Deliverable added');
      setIsDeliverableModalOpen(false);
      loadDetail(selectedProject.id);
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to add deliverable');
    } finally {
      setDelivSaving(false);
    }
  };

  const handleDeliverableStatusChange = async (delivId: string, status: string) => {
    try {
      await deliverableApi.updateStatus(delivId, status);
      toast.success('Status updated');
      if (selectedProject) loadDetail(selectedProject.id);
    } catch {
      toast.error('Failed to update status');
    }
  };

  const handleDeleteDeliverable = async (delivId: string) => {
    if (!window.confirm('Delete this deliverable?')) return;
    try {
      await deliverableApi.delete(delivId);
      toast.success('Deliverable deleted');
      if (selectedProject) loadDetail(selectedProject.id);
    } catch {
      toast.error('Failed to delete deliverable');
    }
  };

  useEffect(() => {
    const projectId = searchParams.get('projectId');
    if (projectId) loadDetail(projectId);
  }, [searchParams]);

  // ─── Modal Calculations ───────────────────────────────────────────────────────
  const modalTotalModelCost = moneySum(modalModelAssignments, a => a.modelRate || 0);
  const budgetBaseForGst = Number(projectForm.budget) || 0;
  const gstAmount = Math.round(inPaise(budgetBaseForGst) * 18 / 100) / 100;
  const budgetWithGst = (inPaise(budgetBaseForGst) + inPaise(gstAmount)) / 100;
  const effectiveTarget = Number(selectedProject?.contractAmount ?? selectedProject?.budget ?? 0);
  const effectivePending = Number(selectedProject?.remainingAmount ?? 0);

  // ─── Render ───────────────────────────────────────────────────────────────────
  return (
    <div className="flex h-[calc(100vh-48px)] overflow-hidden">
      {/* Left Panel — Project List */}
      <div className={`flex flex-col bg-white border-r border-gray-100 transition-all duration-200 ${selectedProject ? 'w-[380px] flex-shrink-0' : 'flex-1'}`}>
        {/* Header */}
        <div className="p-4 border-b border-gray-100 flex items-center justify-between gap-3">
          <div className="flex-1">
            <h1 className="text-lg font-bold text-gray-900">Fashion Shoots</h1>
            <p className="text-xs text-gray-500">Studio Fashion lookbooks & campaigns</p>
          </div>
          <button
            onClick={openCreateModal}
            className="flex items-center gap-1.5 px-3 py-2 bg-[#C59B27] hover:bg-[#b58c1e] text-white rounded-xl text-xs font-semibold shadow-sm transition-all flex-shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> New Shoot
          </button>
        </div>

        {/* Search */}
        <div className="p-3 border-b border-gray-50">
          <div className="flex items-center bg-gray-50 rounded-lg px-3 py-2 border border-gray-200 focus-within:border-[#C59B27] transition-all">
            <Search className="w-4 h-4 text-gray-400 mr-2 flex-shrink-0" />
            <input
              type="text" placeholder="Search shoots, clients, brands..."
              value={search} onChange={(e) => setSearch(e.target.value)}
              className="bg-transparent text-xs outline-none w-full"
            />
          </div>
        </div>

        {/* Project List */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex justify-center py-16">
              <div className="w-7 h-7 border-2 border-[#C59B27]/30 border-t-[#C59B27] rounded-full animate-spin" />
            </div>
          ) : projects.length === 0 ? (
            <div className="text-center py-16 px-4">
              <Shirt className="w-10 h-10 mx-auto mb-3 text-purple-300" />
              <p className="font-semibold text-gray-700">No fashion shoots yet</p>
              <p className="text-xs text-gray-400 mt-1">Create your first lookbook or campaign shoot.</p>
              <button onClick={openCreateModal} className="mt-4 px-4 py-2 bg-[#C59B27] text-white text-xs font-semibold rounded-xl">
                Create First Shoot
              </button>
            </div>
          ) : (
            <div className="divide-y divide-gray-50">
              {projects.map((p) => {
                const paid = Number(p.totalPaid) || 0;
                const effectiveBgt = Number(p.contractAmount ?? p.budget);
                const pending = Number(p.remainingAmount);
                const pct = effectiveBgt > 0 ? Math.min(100, Math.round((paid / effectiveBgt) * 100)) : 0;
                const isSelected = selectedProject?.id === p.id;
                return (
                  <div
                    key={p.id}
                    onClick={() => { setSelectedProject(null); loadDetail(p.id); }}
                    className={`p-4 cursor-pointer transition-all hover:bg-gray-50/80 ${isSelected ? 'bg-purple-50/60 border-l-2 border-purple-500' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-sm text-gray-900 truncate">{p.name}</span>
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border uppercase ${STATUS_COLORS[p.status] || STATUS_COLORS.PLANNING}`}>
                            {p.status?.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-gray-500 mt-0.5 truncate">
                          <span>{p.customer?.fullName}</span>
                          {(p.brand || p.customer?.companyName) && (
                            <span className="text-gray-400 font-medium">· {p.brand || p.customer?.companyName}</span>
                          )}
                        </div>

                        {/* Specs Badges Strip */}
                        <div className="flex flex-wrap items-center gap-1 mt-1.5">
                          {p.shootType && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200/60 truncate max-w-[150px]">
                              🎬 {p.shootType}
                            </span>
                          )}
                          {p.productType && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-pink-50 text-pink-700 border border-pink-200/60 truncate max-w-[150px]">
                              🏷️ {p.productType}
                            </span>
                          )}
                          {Boolean(p.quantity && p.quantity > 0) && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200/60">
                              👗 {p.quantity} looks
                            </span>
                          )}
                          {p.shootDate && (
                            <span className="text-[10px] text-purple-600 font-medium flex items-center gap-0.5">
                              <Calendar className="w-2.5 h-2.5" /> {formatDate(p.shootDate)}
                            </span>
                          )}
                          {(p.clothInDate || p.clothOutDate) && (
                            <span className="text-[10px] text-indigo-600 font-medium flex items-center gap-0.5">
                              <Clock className="w-2.5 h-2.5" /> In: {p.clothInDate ? formatDate(p.clothInDate) : '—'}
                            </span>
                          )}
                          {p.driveLink && (
                            <span className="text-[10px] text-blue-600 font-medium flex items-center gap-0.5">
                              <Link2 className="w-2.5 h-2.5" /> Drive
                            </span>
                          )}
                        </div>

                        {effectiveBgt > 0 && (
                          <div className="mt-2">
                            <div className="flex justify-between text-[10px] text-gray-500 mb-0.5 font-medium">
                              <span>{formatCurrency(paid)} paid {pending > 0 && <span className="text-amber-700 font-semibold">· {formatCurrency(pending)} left</span>}</span>
                              <span className="text-gray-400">{pct}%</span>
                            </div>
                            <div className="h-1 bg-gray-100 rounded-full">
                              <div className="h-1 bg-purple-500 rounded-full transition-all" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <button aria-label={`Edit ${p.name}`} onClick={(e) => { e.stopPropagation(); openEditModal(p); }} className="p-1 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg">
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button aria-label={`Delete ${p.name}`} onClick={(e) => { e.stopPropagation(); handleDeleteProject(p.id, p.name); }} className="p-1 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        <ChevronRight className="w-4 h-4 text-gray-300" />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right Panel — Project Detail */}
      {selectedProject !== null && (
        <div className="flex-1 overflow-y-auto bg-gray-50/40">
          {detailLoading ? (
            <div className="flex justify-center items-center h-full">
              <Loader2 className="w-8 h-8 text-[#C59B27] animate-spin" />
            </div>
          ) : selectedProject && (
            <div className="max-w-3xl mx-auto p-6 space-y-6">
              {/* Detail Header */}
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-xl font-bold text-gray-900">{selectedProject.name}</h2>
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md border uppercase ${STATUS_COLORS[selectedProject.status] || STATUS_COLORS.PLANNING}`}>
                      {selectedProject.status?.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p className="text-sm text-gray-500 mt-0.5">
                    {selectedProject.projectNumber} · {selectedProject.customer?.fullName}
                    {(selectedProject.brand || selectedProject.customer?.companyName) && (
                      <span className="font-semibold text-gray-700"> · Brand: {selectedProject.brand || selectedProject.customer?.companyName}</span>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <button onClick={() => openEditModal(selectedProject)} className="p-2 text-gray-500 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors" title="Edit Project & Shoot Specs">
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button onClick={() => setSelectedProject(null)} className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* ─── Photoshoot Specifications (All 11 Fields) ─── */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-gray-900 text-sm flex items-center gap-2">
                    <Film className="w-4 h-4 text-[#C59B27]" /> Photoshoot Specifications &amp; Requirements
                  </h3>
                  <button
                    onClick={() => openEditModal(selectedProject)}
                    className="text-xs text-[#C59B27] font-semibold hover:underline flex items-center gap-1"
                  >
                    <Edit2 className="w-3 h-3" /> Edit Specs
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 bg-gray-50 rounded-xl border border-gray-100">
                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Client &amp; Brand</p>
                    <p className="text-xs font-bold text-gray-900 mt-1 truncate">{selectedProject.customer?.fullName}</p>
                    <p className="text-[11px] text-[#C59B27] font-semibold truncate">
                      {selectedProject.brand || selectedProject.customer?.companyName || 'No brand set'}
                    </p>
                  </div>

                  <div className="p-3 bg-blue-50/50 rounded-xl border border-blue-100/70">
                    <p className="text-[10px] font-bold text-blue-500 uppercase tracking-wider">Type of Shoot</p>
                    <p className="text-xs font-bold text-blue-900 mt-1">
                      {selectedProject.shootType || 'Standard Shoot'}
                    </p>
                    <p className="text-[10px] text-blue-400">Production format</p>
                  </div>

                  <div className="p-3 bg-amber-50/50 rounded-xl border border-amber-100/70">
                    <p className="text-[10px] font-bold text-amber-600 uppercase tracking-wider">Qty / Looks</p>
                    <p className="text-base font-bold text-amber-900 mt-0.5">
                      {selectedProject.quantity || (garments.length > 0 ? garments.reduce((s, g) => s + g.quantity, 0) : 0)}
                      <span className="text-xs font-normal text-amber-700 ml-1">looks/dresses</span>
                    </p>
                    <p className="text-[10px] text-amber-500">Garment count</p>
                  </div>

                  <div className="p-3 bg-pink-50/50 rounded-xl border border-pink-100/70">
                    <p className="text-[10px] font-bold text-pink-600 uppercase tracking-wider">Product Type</p>
                    <p className="text-xs font-bold text-pink-900 mt-1 truncate">
                      {selectedProject.productType || 'Fashion Apparel'}
                    </p>
                    <p className="text-[10px] text-pink-400">Outfits / category</p>
                  </div>

                  <div className="p-3 bg-purple-50/50 rounded-xl border border-purple-100/70">
                    <p className="text-[10px] font-bold text-purple-600 uppercase tracking-wider">Models Assigned</p>
                    <p className="text-xs font-bold text-purple-900 mt-1">
                      {modelAssignments.length} Model{modelAssignments.length !== 1 ? 's' : ''}
                    </p>
                    <p className="text-[10px] text-purple-400">Total: {formatCurrency(selectedProject.totalModelCost || 0)}</p>
                  </div>

                  <div className="p-3 bg-gray-50 rounded-xl border border-gray-100">
                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Shoot Date &amp; Bay</p>
                    <p className="text-xs font-bold text-gray-900 mt-1">
                      {selectedProject.shootDate ? formatDate(selectedProject.shootDate) : 'Date not set'}
                    </p>
                    <p className="text-[10px] text-gray-500 truncate">{selectedProject.studioLocation || 'Studio'}</p>
                  </div>

                  <div className="p-3 bg-indigo-50/50 rounded-xl border border-indigo-100/70">
                    <p className="text-[10px] font-bold text-indigo-600 uppercase tracking-wider">Cloth In Date</p>
                    <p className="text-xs font-bold text-indigo-900 mt-1">
                      {selectedProject.clothInDate ? formatDate(selectedProject.clothInDate) : 'Not recorded'}
                    </p>
                    <p className="text-[10px] text-indigo-400">Arrival at studio</p>
                  </div>

                  <div className="p-3 bg-emerald-50/50 rounded-xl border border-emerald-100/70">
                    <p className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider">Cloth Out Date</p>
                    <p className="text-xs font-bold text-emerald-900 mt-1">
                      {selectedProject.clothOutDate ? formatDate(selectedProject.clothOutDate) : 'Not dispatched'}
                    </p>
                    <p className="text-[10px] text-emerald-400">Returned to client</p>
                  </div>
                </div>

                {/* Studio Amount vs Contract Amount & Drive Link strip */}
                <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-gray-50/80 rounded-xl border border-gray-100 text-xs">
                  <div className="flex flex-wrap items-center gap-4">
                    <div>
                      <span className="text-gray-400 text-[10px] uppercase font-bold block">Studio Amount (Internal)</span>
                      <span className="font-bold text-gray-800">
                        {formatCurrency(selectedProject.studioAmount || selectedProject.baseBudget || 0)}
                      </span>
                    </div>
                    <div className="h-6 w-px bg-gray-200 hidden sm:block" />
                    <div>
                      <span className="text-gray-400 text-[10px] uppercase font-bold block">Shoot / Contract Amount</span>
                      <span className="font-bold text-[#C59B27]">{formatCurrency(effectiveTarget)}</span>
                    </div>
                  </div>

                  <div>
                    {selectedProject.driveLink ? (
                      <a
                        href={selectedProject.driveLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-xs transition-all"
                      >
                        <Link2 className="w-3.5 h-3.5" /> Open Google Drive ↗
                      </a>
                    ) : (
                      <span className="text-gray-400 text-[11px] italic">No Drive delivery link added</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Financial Summary — 6 metrics */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-bold text-gray-900 flex items-center gap-2">
                    <IndianRupee className="w-4 h-4 text-[#C59B27]" /> Financial Summary
                  </h3>
                  <button onClick={openPayModal} className="flex items-center gap-1.5 px-3 py-1.5 bg-[#C59B27] hover:bg-[#b58c1e] text-white text-xs font-semibold rounded-lg transition-all">
                    <Plus className="w-3.5 h-3.5" /> Record Payment
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-3 mb-4">
                  <div className="text-center p-3 rounded-xl" style={{ background: 'var(--color-bg-secondary)' }}>
                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Base Budget</p>
                    <p className="text-base font-bold text-gray-700 mt-1">{formatCurrency(selectedProject.baseBudget || selectedProject.studioAmount || 0)}</p>
                    <p className="text-[10px] text-gray-400">Internal production</p>
                  </div>
                  <div className="text-center p-3 rounded-xl" style={{ background: 'var(--color-bg-secondary)' }}>
                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Model Cost</p>
                    <p className="text-base font-bold text-purple-600 mt-1">{formatCurrency(selectedProject.totalModelCost || 0)}</p>
                    <p className="text-[10px] text-gray-400">{modelAssignments.length} model{modelAssignments.length !== 1 ? 's' : ''}</p>
                  </div>
                  <div className="text-center p-3 rounded-xl bg-indigo-50 border border-indigo-100">
                    <p className="text-[10px] font-bold text-indigo-400 uppercase tracking-wider">Total Budget</p>
                    <p className="text-base font-bold text-indigo-700 mt-1">{formatCurrency(selectedProject.totalBudget)}</p>
                    <p className="text-[10px] text-indigo-400">Base + Models</p>
                  </div>
                  <div className="text-center p-3 rounded-xl" style={{ background: 'var(--color-bg-secondary)' }}>
                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Contract Amount</p>
                    <p className="text-base font-bold text-gray-900 mt-1">{formatCurrency(effectiveTarget)}</p>
                    <p className="text-[10px] text-gray-400">{selectedProject.applyGst ? 'Includes 18% GST' : 'Client-facing'}</p>
                  </div>
                  <div className="text-center p-3 rounded-xl bg-emerald-50 border border-emerald-100">
                    <p className="text-[10px] font-bold text-emerald-500 uppercase tracking-wider">Total Received</p>
                    <p className="text-base font-bold text-emerald-600 mt-1">{formatCurrency(selectedProject.totalPaid || 0)}</p>
                    <p className="text-[10px] text-emerald-400">ADVANCE + DONE</p>
                  </div>
                  <div className={`text-center p-3 rounded-xl ${effectivePending > 0 ? 'bg-amber-50 border border-amber-100' : 'bg-emerald-50 border border-emerald-100'}`}>
                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Pending Balance</p>
                    <p className={`text-base font-bold mt-1 ${effectivePending > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                      {formatCurrency(effectivePending)}
                    </p>
                    <p className="text-[10px] text-gray-400">Not yet received</p>
                  </div>
                </div>
                {/* Progress bar */}
                {effectiveTarget > 0 && (
                  <div className="mb-4">
                    <div className="h-2 bg-gray-100 rounded-full">
                      <div
                        className="h-2 bg-emerald-500 rounded-full transition-all"
                        style={{ width: `${Math.min(100, Math.round((Number(selectedProject.totalPaid || 0) / effectiveTarget) * 100))}%` }}
                      />
                    </div>
                    <p className="text-[10px] text-gray-400 mt-1 text-right">
                      {Math.min(100, Math.round((Number(selectedProject.totalPaid || 0) / effectiveTarget) * 100))}% of contract collected {effectivePending > 0 && `(${formatCurrency(effectivePending)} left)`}
                    </p>
                  </div>
                )}

                {/* Quick Advance / Payment Entry */}
                <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3.5 mb-4">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                      <IndianRupee className="w-3.5 h-3.5 text-amber-600" />
                      Record Advance Received
                    </span>
                    <span className="text-[11px] font-semibold text-amber-800">
                      Pending Balance: <strong>{formatCurrency(effectivePending)}</strong>
                    </span>
                  </div>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <div className="relative flex-1">
                      <span className="absolute left-2.5 top-2 text-xs text-gray-400 font-medium">₹</span>
                      <input
                        type="number"
                        min="0.01" step="0.01"
                        value={quickAdvanceAmount}
                        onChange={(e) => setQuickAdvanceAmount(e.target.value)}
                        placeholder="Enter advance received..."
                        className="w-full pl-6 pr-3 py-1.5 text-xs bg-white border border-gray-200 rounded-lg outline-none focus:border-[#C59B27] font-semibold text-gray-800"
                      />
                    </div>
                    <select
                      value={quickAdvanceMethod}
                      onChange={(e) => setQuickAdvanceMethod(e.target.value)}
                      className="px-2.5 py-1.5 text-xs bg-white border border-gray-200 rounded-lg outline-none focus:border-[#C59B27] font-medium text-gray-700"
                    >
                      <option value="UPI">UPI / GPay</option>
                      <option value="CASH">Cash</option>
                      <option value="BANK_TRANSFER">Bank Transfer</option>
                      <option value="CARD">Card</option>
                      <option value="CHEQUE">Cheque</option>
                    </select>
                    <button
                      type="button"
                      onClick={handleQuickAdvanceSubmit}
                      disabled={quickAdvanceSaving || !quickAdvanceAmount}
                      className="px-4 py-1.5 bg-[#C59B27] hover:bg-[#b58c1e] text-white text-xs font-semibold rounded-lg transition-all disabled:opacity-50 flex items-center justify-center gap-1.5 shadow-xs flex-shrink-0"
                    >
                      {quickAdvanceSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                      Save Advance
                    </button>
                  </div>
                  <p className="text-[10px] text-gray-500 mt-1.5">
                    Saving advance automatically deducts from the pending balance and updates all reports.
                  </p>
                </div>

                {/* Payment history */}
                {selectedProject.payments?.length > 0 ? (
                  <div className="space-y-2 mt-2">
                    {selectedProject.payments.map((pay: any) => {
                      const st = pay.paymentStatus || 'ADVANCE';
                      const stColors: Record<string, string> = {
                        ADVANCE: 'bg-blue-50 text-blue-700',
                        PENDING: 'bg-amber-50 text-amber-700',
                        DONE: 'bg-emerald-50 text-emerald-700',
                      };
                      return (
                        <div key={pay.id} className="flex items-center justify-between py-2 px-3 bg-gray-50 rounded-lg text-xs">
                          <div className="flex items-center gap-2">
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded uppercase ${stColors[st]}`}>{st}</span>
                            <span className="text-gray-600">{pay.paymentMethod?.replace(/_/g, ' ')}</span>
                            <span className="text-gray-400">{formatDate(pay.paymentDate)}</span>
                          </div>
                          <span className="font-bold text-gray-900">{formatCurrency(receiptAmount(pay))}</span>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-gray-400 text-center py-3">No payments recorded yet.</p>
                )}
              </div>

              {/* Garment Requirements */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-bold text-gray-900 flex items-center gap-2">
                    <PackagePlus className="w-4 h-4 text-purple-600" /> Garment Requirements
                  </h3>
                  <button onClick={addGarmentRow} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-purple-700 bg-purple-50 hover:bg-purple-100 rounded-lg border border-purple-200 transition-all">
                    <Plus className="w-3.5 h-3.5" /> Add Row
                  </button>
                </div>
                {garments.length === 0 ? (
                  <p className="text-xs text-gray-400 py-4 text-center">No garments listed yet. Add rows to specify cloth types and quantities.</p>
                ) : (
                  <div className="space-y-2">
                    <div className="grid grid-cols-[1fr_2fr_80px_36px] gap-2 text-[10px] font-bold text-gray-400 uppercase tracking-wider px-1 mb-1">
                      <span>Cloth Type</span><span>Dress / Item Name</span><span>Qty</span><span />
                    </div>
                    {garments.map((g, idx) => (
                      <div key={idx} className="grid grid-cols-[1fr_2fr_80px_36px] gap-2 items-center">
                        <select
                          value={g.clothType}
                          onChange={(e) => updateGarmentRow(idx, 'clothType', e.target.value)}
                          className="px-2 py-1.5 text-xs border border-gray-200 rounded-lg outline-none bg-white focus:border-purple-400"
                        >
                          {CLOTH_TYPES.map(c => <option key={c} value={c}>{c}</option>)}
                        </select>
                        <input
                          type="text" value={g.dressName}
                          onChange={(e) => updateGarmentRow(idx, 'dressName', e.target.value)}
                          placeholder="e.g. Banarasi Silk Saree"
                          className="px-2 py-1.5 text-xs border border-gray-200 rounded-lg outline-none focus:border-purple-400"
                        />
                        <input
                          type="number" min={0} value={g.quantity}
                          onChange={(e) => updateGarmentRow(idx, 'quantity', parseInt(e.target.value) || 0)}
                          className="px-2 py-1.5 text-xs border border-gray-200 rounded-lg outline-none focus:border-purple-400"
                        />
                        <button onClick={() => removeGarmentRow(idx)} className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {garments.length > 0 && (
                  <div className="mt-3 flex justify-end">
                    <button onClick={saveGarments} disabled={garmentSaving} className="flex items-center gap-1.5 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold rounded-lg transition-all disabled:opacity-60">
                      {garmentSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                      Save Garments
                    </button>
                  </div>
                )}
              </div>

              {/* Team Requirements */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-bold text-gray-900 flex items-center gap-2">
                    <Users className="w-4 h-4 text-indigo-600" /> Team Requirements
                    {teamRequirements.length > 0 && (
                      <span className="text-xs text-gray-500 font-normal">· {teamRequirements.reduce((s, r) => s + r.count, 0)} crew</span>
                    )}
                  </h3>
                  <button
                    onClick={() => setTeamReqModalOpen(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg border border-indigo-200 transition-all"
                  >
                    <Settings className="w-3.5 h-3.5" /> Manage Requirements
                  </button>
                </div>

                {teamRequirements.length === 0 ? (
                  <p className="text-xs text-gray-400 py-4 text-center">No team requirements set. Click "Manage Requirements" to add roles.</p>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-2 mb-3">
                      {teamRequirements.map((r) => (
                        <div key={r.role} className="flex items-center justify-between px-3 py-2 bg-indigo-50/60 border border-indigo-100 rounded-lg">
                          <span className="text-xs font-semibold text-indigo-800">{r.role}</span>
                          <span className="text-xs font-bold text-indigo-600 bg-white px-2 py-0.5 rounded-md border border-indigo-200">×{r.count}</span>
                        </div>
                      ))}
                    </div>
                    <div className="flex justify-end">
                      <button
                        onClick={saveTeamRequirements}
                        disabled={teamReqSaving}
                        className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg transition-all disabled:opacity-60"
                      >
                        {teamReqSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                        Save Team
                      </button>
                    </div>
                  </>
                )}
              </div>

              {/* Team Requirements Modal */}
              <Modal isOpen={teamReqModalOpen} onClose={() => setTeamReqModalOpen(false)} title="Manage Requirements" size="md">
                <div className="space-y-4">
                  <p className="text-xs text-gray-500">Select roles and set the count of persons needed for each.</p>

                  <div className="space-y-2 max-h-[320px] overflow-y-auto">
                    {CREW_ROLES.map((role) => {
                      const active = teamRequirements.find(r => r.role === role);
                      return (
                        <div key={role} className={`flex items-center justify-between px-3 py-2.5 rounded-lg border cursor-pointer transition-all ${
                          active ? 'bg-indigo-50 border-indigo-300' : 'bg-white border-gray-200 hover:bg-gray-50'
                        }`}>
                          <label className="flex items-center gap-2.5 cursor-pointer flex-1">
                            <input
                              type="checkbox"
                              checked={!!active}
                              onChange={() => toggleTeamRole(role)}
                              className="accent-indigo-600 w-4 h-4"
                            />
                            <span className={`text-xs font-medium ${active ? 'text-indigo-800' : 'text-gray-700'}`}>{role}</span>
                          </label>
                          {active && (
                            <div className="flex items-center gap-1.5">
                              <span className="text-[10px] text-gray-500 font-medium">Count:</span>
                              <input
                                type="number"
                                min={1}
                                max={20}
                                value={active.count}
                                onChange={(e) => updateTeamRoleCount(role, parseInt(e.target.value) || 1)}
                                className="w-14 px-2 py-1 text-xs border border-indigo-200 rounded-md text-center font-bold text-indigo-700 outline-none focus:ring-1 focus:ring-indigo-400"
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Selected tags */}
                  {teamRequirements.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-2 border-t border-gray-100">
                      {teamRequirements.map(r => (
                        <span
                          key={r.role}
                          className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 bg-indigo-100 text-indigo-700 rounded-md border border-indigo-200"
                        >
                          {r.role} ×{r.count}
                          <button onClick={() => toggleTeamRole(r.role)} className="ml-0.5 hover:text-red-600">
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex justify-end pt-2 border-t border-gray-100">
                    <button
                      onClick={() => { saveTeamRequirements(); setTeamReqModalOpen(false); }}
                      className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg transition-all"
                    >
                      Done
                    </button>
                  </div>
                </div>
              </Modal>

              {/* Model Assignments */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-bold text-gray-900 flex items-center gap-2">
                    <UserCircle className="w-4 h-4 text-purple-600" /> Assigned Models
                    {selectedProject.totalModelCost > 0 && (
                      <span className="text-xs text-gray-500 font-normal">· Total: {formatCurrency(selectedProject.totalModelCost)}</span>
                    )}
                  </h3>
                  <button onClick={addModelAssignment} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-purple-700 bg-purple-50 hover:bg-purple-100 rounded-lg border border-purple-200 transition-all">
                    <Plus className="w-3.5 h-3.5" /> Assign Model
                  </button>
                </div>
                {modelAssignments.length === 0 ? (
                  <p className="text-xs text-gray-400 py-4 text-center">No models assigned. Add models from the roster and set per-project rates.</p>
                ) : (
                  <div className="space-y-2">
                    <div className="grid grid-cols-[2fr_120px_1fr_36px] gap-2 text-[10px] font-bold text-gray-400 uppercase tracking-wider px-1 mb-1">
                      <span>Model</span><span>Rate (₹/shoot)</span><span>Notes</span><span />
                    </div>
                    {modelAssignments.map((a, idx) => (
                      <div key={idx} className="grid grid-cols-[2fr_120px_1fr_36px] gap-2 items-center">
                        <select
                          value={a.modelId}
                          onChange={(e) => updateModelAssignment(idx, 'modelId', e.target.value)}
                          className="px-2 py-1.5 text-xs border border-gray-200 rounded-lg outline-none bg-white focus:border-purple-400"
                        >
                          {allModels.map(m => <option key={m.id} value={m.id}>{m.name} {m.gender ? `(${m.gender})` : ''}</option>)}
                        </select>
                        <input
                          type="number" min={0} step="0.01" value={a.modelRate}
                          onChange={(e) => updateModelAssignment(idx, 'modelRate', parseFloat(e.target.value) || 0)}
                          placeholder="e.g. 15000"
                          className="px-2 py-1.5 text-xs border border-gray-200 rounded-lg outline-none focus:border-purple-400"
                        />
                        <input
                          type="text" value={a.notes}
                          onChange={(e) => updateModelAssignment(idx, 'notes', e.target.value)}
                          placeholder="Optional notes"
                          className="px-2 py-1.5 text-xs border border-gray-200 rounded-lg outline-none focus:border-purple-400"
                        />
                        <button onClick={() => removeModelAssignment(idx)} className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {modelAssignments.length > 0 && (
                  <div className="mt-3 flex justify-end">
                    <button onClick={saveModelAssignments} disabled={modelSaving} className="flex items-center gap-1.5 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold rounded-lg transition-all disabled:opacity-60">
                      {modelSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                      Save Assignments
                    </button>
                  </div>
                )}
              </div>

              {/* Deliverables & Client Files */}
              <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-bold text-gray-900 flex items-center gap-2">
                    <ImageIcon className="w-4 h-4 text-[#C59B27]" /> Deliverables &amp; Client Files
                    {selectedProject.deliverables?.length > 0 && (
                      <span className="text-xs text-gray-400 font-normal">
                        ({selectedProject.deliverables.length})
                      </span>
                    )}
                  </h3>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={openDeliverableModal}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#B8860B] bg-amber-50 hover:bg-amber-100 rounded-lg border border-amber-200 transition-all"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Deliverable
                    </button>
                    <a
                      href="/fashion/deliverables"
                      className="text-xs text-gray-500 hover:text-gray-900 font-medium flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-gray-50 transition-all"
                    >
                      All Deliverables <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>

                {!selectedProject.deliverables || selectedProject.deliverables.length === 0 ? (
                  <div className="text-center py-5 bg-gray-50/50 rounded-xl border border-dashed border-gray-200">
                    <p className="text-xs text-gray-500 font-medium">No deliverables added for this shoot yet.</p>
                    <p className="text-[11px] text-gray-400 mt-0.5">
                      Add Lookbook, E-commerce catalog, or Campaign deliverables to track milestones.
                    </p>
                    <button
                      onClick={openDeliverableModal}
                      className="mt-3 inline-flex items-center gap-1 px-3 py-1.5 bg-[#C59B27] hover:bg-[#b58c1e] text-white rounded-lg text-xs font-semibold shadow-xs transition-all"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add First Deliverable
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {selectedProject.deliverables.map((del: any) => (
                      <div
                        key={del.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-gray-50 rounded-xl border border-gray-100 text-xs"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-gray-900">
                              {del.type?.replace(/_/g, ' ')}
                            </span>
                            <span className="text-[10px] text-gray-500 bg-white border border-gray-200 px-1.5 py-0.5 rounded">
                              Qty: {del.quantity}
                            </span>
                          </div>
                          {del.notes && <p className="text-[11px] text-gray-500">{del.notes}</p>}
                          {del.dueDate && (
                            <p className="text-[10px] text-gray-400 flex items-center gap-1">
                              <Clock className="w-3 h-3 text-gray-400" /> Due: {formatDate(del.dueDate)}
                            </p>
                          )}
                        </div>

                        <div className="flex items-center gap-3">
                          {del.deliveryLink ? (
                            <a
                              href={del.deliveryLink}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-blue-600 hover:underline font-semibold text-xs"
                            >
                              <Link2 className="w-3.5 h-3.5" /> Drive Link ↗
                            </a>
                          ) : (
                            <span className="text-gray-400 text-[11px]">No link</span>
                          )}

                          <select
                            value={del.status}
                            onChange={(e) => handleDeliverableStatusChange(del.id, e.target.value)}
                            className={`text-[11px] font-bold border rounded-lg px-2 py-1 outline-none ${
                              del.status === 'DELIVERED'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : del.status === 'READY'
                                ? 'bg-blue-50 text-blue-700 border-blue-200'
                                : del.status === 'IN_PRODUCTION'
                                ? 'bg-amber-50 text-amber-700 border-amber-200'
                                : 'bg-white text-gray-700 border-gray-200'
                            }`}
                          >
                            <option value="PENDING">PENDING</option>
                            <option value="IN_PRODUCTION">IN PRODUCTION</option>
                            <option value="READY">READY</option>
                            <option value="DELIVERED">DELIVERED</option>
                          </select>

                          <button
                            onClick={() => handleDeleteDeliverable(del.id)}
                            className="p-1 text-gray-400 hover:text-red-600 rounded transition-colors"
                            title="Delete deliverable"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Notes */}

              {selectedProject.notes && (
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                  <h3 className="font-bold text-gray-900 mb-2 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-gray-400" /> Notes
                  </h3>
                  <p className="text-sm text-gray-600 whitespace-pre-wrap">{selectedProject.notes}</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Create / Edit Project Modal */}
      <Modal
        isOpen={isProjectModalOpen}
        onClose={() => setIsProjectModalOpen(false)}
        title={editingProject ? `Edit Shoot — ${editingProject.name}` : 'New Fashion Shoot'}
      >
        <form onSubmit={handleProjectSubmit} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Client and Brand */}
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Fashion Client *</label>
              <select
                required
                value={projectForm.customerId}
                onChange={(e) => handleClientSelect(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg outline-none bg-white focus:border-[#C59B27]"
              >
                <option value="">— Select Client —</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName} {c.companyName ? `(${c.companyName})` : ''} {c.garmentCount ? `· 👗 ${c.garmentCount} dresses` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Brand Name</label>
              <div className="relative">
                <Building2 className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={projectForm.brand}
                  onChange={(e) => setProjectForm({ ...projectForm, brand: e.target.value })}
                  placeholder="e.g. Zara, Manyavar, Sabyasachi..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-gray-200 rounded-lg outline-none focus:border-[#C59B27]"
                />
              </div>
            </div>

            {/* Selected Client Information Banner */}
            {selectedClientData && (
              <div className="md:col-span-2 bg-purple-50/60 border border-purple-100 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-bold text-purple-900">
                    {selectedClientData.companyName
                      ? `${selectedClientData.companyName} (${selectedClientData.fullName})`
                      : selectedClientData.fullName}
                  </span>
                  <div className="flex flex-wrap items-center gap-3 text-gray-500 text-[11px] mt-0.5">
                    {selectedClientData.phone && <span>📞 {selectedClientData.phone}</span>}
                    {selectedClientData.email && <span>✉️ {selectedClientData.email}</span>}
                    {selectedClientData.city && <span>📍 {selectedClientData.city}</span>}
                    {Boolean(selectedClientData.garmentCount && selectedClientData.garmentCount > 0) && (
                      <span className="font-semibold text-purple-800 bg-white/80 px-2 py-0.5 rounded border border-purple-200">
                        👗 {selectedClientData.garmentCount} photoshoot dresses/garments
                      </span>
                    )}
                    {selectedClientData.shootType && (
                      <span className="font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                        🎬 {selectedClientData.shootType}
                      </span>
                    )}
                    {selectedClientData.productType && (
                      <span className="font-semibold text-pink-700 bg-pink-50 px-2 py-0.5 rounded border border-pink-200">
                        🏷️ {selectedClientData.productType}
                      </span>
                    )}
                  </div>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-white text-purple-700 font-semibold border border-purple-200">
                  Client Details Auto-Loaded
                </span>
              </div>
            )}

            {/* ─── Model Selection (moved to top, right after Client) ─── */}
            <div className="md:col-span-2 border border-gray-200 rounded-xl p-3 bg-gray-50/50">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-2">
                <div>
                  <label className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                    <UserCircle className="w-4 h-4 text-[#C59B27]" />
                    Select Model
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) {
                        toggleModalModel(e.target.value);
                        e.target.value = '';
                      }
                    }}
                    className="px-2.5 py-1 text-xs border border-gray-200 rounded-lg outline-none bg-white focus:border-[#C59B27] font-medium text-gray-700"
                  >
                    <option value="">+ Assign Model from List...</option>
                    {allModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} {m.gender ? `(${m.gender})` : ''} {m.agency ? `· ${m.agency}` : ''}
                      </option>
                    ))}
                  </select>
                  {modalModelAssignments.length > 0 && (
                    <span className="text-xs font-semibold px-2 py-1 bg-purple-50 text-purple-700 border border-purple-200 rounded-lg whitespace-nowrap">
                      {modalModelAssignments.length} Linked
                    </span>
                  )}
                </div>
              </div>

              {modalModelAssignments.length === 0 ? (
                <div className="p-3 bg-gray-50 border border-dashed border-gray-200 rounded-xl text-center">
                  <p className="text-xs text-gray-500">No models selected yet — select from dropdown above to assign models</p>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="grid grid-cols-[2fr_1.5fr_1.5fr_32px] gap-2 px-3 py-1.5 bg-gray-100/80 rounded-lg text-[10px] font-bold text-gray-500 uppercase tracking-wider">
                    <span>Model</span>
                    <span>Rate (₹)</span>
                    <span>Notes</span>
                    <span />
                  </div>
                  {modalModelAssignments.map((a, idx) => {
                    const modelObj = a.model || allModels.find((m) => m.id === a.modelId);
                    return (
                      <div
                        key={a.modelId || idx}
                        className="grid grid-cols-[2fr_1.5fr_1.5fr_32px] gap-2 items-center bg-white px-3 py-2 rounded-xl border border-gray-100"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-gray-900 truncate">{modelObj?.name || 'Model'}</p>
                          <p className="text-[10px] text-gray-400 truncate">{modelObj?.gender || ''} {modelObj?.agency ? `· ${modelObj.agency}` : ''}</p>
                        </div>
                        <div>
                          <div className="relative">
                            <span className="absolute left-2.5 top-2 text-xs text-gray-400">₹</span>
                            <input
                              type="number" min={0} step="0.01"
                              value={a.modelRate}
                              onChange={(e) => updateModalModelRate(idx, e.target.value)}
                              placeholder="e.g. 15000"
                              className="w-full pl-6 pr-2 py-1 text-xs bg-white border border-gray-200 rounded-lg outline-none focus:border-[#C59B27] font-semibold"
                            />
                          </div>
                        </div>
                        <div>
                          <input
                            type="text" value={a.notes}
                            onChange={(e) => updateModalModelNotes(idx, e.target.value)}
                            placeholder="Notes"
                            className="w-full px-2 py-1 text-xs bg-white border border-gray-200 rounded-lg outline-none focus:border-[#C59B27]"
                          />
                        </div>
                        <div className="flex justify-center">
                          <button type="button" onClick={() => removeModalModel(idx)}
                            className="p-1 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* ─── Type of Shoot (Dropdown Selector) ─── */}
            <div className="md:col-span-2 bg-blue-50/40 border border-blue-100 rounded-xl p-3">
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
                    <Film className="w-4 h-4 text-blue-600" />
                    Type of Shoot
                  </label>
                  <select
                    value=""
                    onChange={(e) => { if (e.target.value) { toggleProjectShootType(e.target.value); } }}
                    className="px-2.5 py-1 text-xs border border-gray-200 rounded-lg outline-none bg-white focus:border-[#C59B27] font-medium text-gray-700"
                  >
                    <option value="">+ Select Shoot Type from Dropdown...</option>
                    {SHOOT_TYPES.map((st) => (
                      <option key={st.value} value={st.label}>{st.label}</option>
                    ))}
                  </select>
                </div>
                {projectForm.shootType ? (
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    {projectForm.shootType.split(',').map((s) => s.trim()).filter(Boolean).map((label) => (
                      <span
                        key={label}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-blue-600 text-white shadow-xs"
                      >
                        <span>{label}</span>
                        <button
                          type="button"
                          onClick={() => toggleProjectShootType(label)}
                          className="hover:bg-blue-700 rounded p-0.5"
                          title="Remove"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-gray-400 italic">No shoot type selected yet — choose from dropdown above</p>
                )}
              </div>
            </div>

            {/* ─── Product Type / Outfits (Dropdown Selector) ─── */}
            <div className="md:col-span-2 bg-pink-50/40 border border-pink-100 rounded-xl p-3">
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
                    <Tag className="w-4 h-4 text-pink-600" />
                    Product Type / Outfits
                  </label>
                  <select
                    value=""
                    onChange={(e) => { if (e.target.value) { toggleProjectProductType(e.target.value); } }}
                    className="px-2.5 py-1 text-xs border border-gray-200 rounded-lg outline-none bg-white focus:border-[#C59B27] font-medium text-gray-700"
                  >
                    <option value="">+ Select Product Type from Dropdown...</option>
                    {PRODUCT_TYPES.map((pt) => (
                      <option key={pt} value={pt}>{pt}</option>
                    ))}
                  </select>
                </div>
                {projectForm.productType ? (
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    {projectForm.productType.split(',').map((s) => s.trim()).filter(Boolean).map((label) => (
                      <span
                        key={label}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#C59B27] text-white shadow-xs"
                      >
                        <span>{label}</span>
                        <button
                          type="button"
                          onClick={() => toggleProjectProductType(label)}
                          className="hover:bg-[#a88219] rounded p-0.5"
                          title="Remove"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-gray-400 italic">No product type selected yet — choose from dropdown above</p>
                )}
              </div>
            </div>

            {/* Qty / Looks Count */}
            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-gray-700 mb-1">
                <Shirt className="w-3.5 h-3.5 text-gray-500" />
                <span>Qty / Looks Count</span>
                <span className="text-gray-400 font-normal">— dresses</span>
              </label>
              <input
                type="number"
                min={0}
                value={projectForm.quantity}
                onChange={(e) => setProjectForm({ ...projectForm, quantity: e.target.value })}
                placeholder="e.g. 20"
                className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg outline-none focus:border-[#C59B27]"
              />
            </div>

            {/* Status */}
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Status</label>
              <select
                value={projectForm.status}
                onChange={(e) => setProjectForm({ ...projectForm, status: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg outline-none bg-white focus:border-[#C59B27] cursor-pointer"
              >
                {PROJECT_STATUS.map((s) => (
                  <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>
                ))}
              </select>
            </div>

            {/* Shoot Date + Studio Bay/Location — same row */}
            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-gray-700 mb-1">
                <Calendar className="w-3.5 h-3.5 text-gray-500" />
                <span>Shoot Date</span>
              </label>
              <input
                type="date"
                value={projectForm.shootDate}
                onChange={(e) => setProjectForm({ ...projectForm, shootDate: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg outline-none focus:border-[#C59B27]"
              />
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-gray-700 mb-1">
                <MapPin className="w-3.5 h-3.5 text-[#C59B27]" />
                <span>Studio Bay / Location</span>
              </label>
              <select
                value={projectForm.studioLocation}
                onChange={(e) => setProjectForm({ ...projectForm, studioLocation: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg outline-none bg-white focus:border-[#C59B27] cursor-pointer"
              >
                <option value="">— Select Location —</option>
                {STUDIO_LOCATIONS.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
                {projectForm.studioLocation && !STUDIO_LOCATIONS.includes(projectForm.studioLocation) && (
                  <option value={projectForm.studioLocation}>{projectForm.studioLocation}</option>
                )}
              </select>
            </div>

            {/* Cloth In & Out Dates — same row */}
            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-indigo-900 mb-1">
                <Clock className="w-3.5 h-3.5 text-indigo-500" />
                <span>Cloth In Date</span>
                <span className="text-gray-400 font-normal">— arrival</span>
              </label>
              <input
                type="date"
                value={projectForm.clothInDate}
                onChange={(e) => setProjectForm({ ...projectForm, clothInDate: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-indigo-200 bg-indigo-50/20 rounded-lg outline-none focus:border-indigo-400"
              />
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-medium text-emerald-900 mb-1">
                <Clock className="w-3.5 h-3.5 text-emerald-500" />
                <span>Cloth Out Date</span>
                <span className="text-gray-400 font-normal">— dispatched</span>
              </label>
              <input
                type="date"
                value={projectForm.clothOutDate}
                onChange={(e) => setProjectForm({ ...projectForm, clothOutDate: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-emerald-200 bg-emerald-50/20 rounded-lg outline-none focus:border-emerald-400"
              />
            </div>

            {/* Shoot / Contract Amount — BILLED TO CLIENT */}
            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-gray-900 mb-1 flex items-center gap-1.5">
                <IndianRupee className="w-4 h-4 text-emerald-600" />
                Shoot / Contract Amount (₹)
                <span className="text-[11px] font-normal text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                  Billed to Client
                </span>
              </label>
              <div className="relative">
                <IndianRupee className="w-4 h-4 text-emerald-500 absolute left-3 top-2.5" />
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={projectForm.budget}
                  onKeyDown={(e) => {
                    if (['e', 'E', '+', '-'].includes(e.key)) e.preventDefault();
                  }}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '' || /^\d*\.?\d*$/.test(val)) setProjectForm({ ...projectForm, budget: val });
                  }}
                  placeholder="e.g. 75000"
                  className="w-full pl-9 pr-3 py-2 text-xs border border-emerald-300 bg-emerald-50/30 rounded-lg outline-none focus:border-emerald-500 font-bold text-gray-900"
                />
              </div>
              <p className="text-[10px] text-gray-400 mt-1">This is the amount charged to the client for the full photoshoot project.</p>

              {/* ─── 18% GST Toggle (without Set Contract button) ─── */}
              <div className="mt-2">
                <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={(projectForm as any).applyGst || false}
                    onChange={(e) => setProjectForm({ ...projectForm, applyGst: e.target.checked } as any)}
                    className="w-4 h-4 rounded border-gray-300 text-[#C59B27] focus:ring-[#C59B27] accent-[#C59B27]"
                  />
                  <span className="text-xs font-semibold text-gray-700">Apply 18% GST</span>
                </label>
                {(projectForm as any).applyGst && budgetBaseForGst > 0 && (
                  <div className="mt-2 bg-blue-50/60 border border-blue-200/50 rounded-lg p-2.5 space-y-1">
                    <div className="flex justify-between text-xs text-gray-600">
                      <span>Base Amount:</span>
                      <strong>{formatCurrency(budgetBaseForGst)}</strong>
                    </div>
                    <div className="flex justify-between text-xs text-blue-700">
                      <span>GST (18%):</span>
                      <strong>{formatCurrency(gstAmount)}</strong>
                    </div>
                    <div className="flex justify-between text-xs font-bold text-gray-900 pt-1 border-t border-blue-200/40">
                      <span>Total with GST:</span>
                      <span>{formatCurrency(budgetWithGst)}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Studio Amount (internal production cost) */}
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-gray-700 mb-1">
                Studio Amount (₹) <span className="text-gray-400 font-normal">— bay / production cost (internal)</span>
              </label>
              <div className="relative">
                <IndianRupee className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={projectForm.studioAmount}
                  onKeyDown={(e) => {
                    if (['e', 'E', '+', '-'].includes(e.key)) e.preventDefault();
                  }}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '' || /^\d*\.?\d*$/.test(val)) {
                      setProjectForm({
                        ...projectForm,
                        studioAmount: val,
                        baseBudget: val,
                      });
                    }
                  }}
                  placeholder="e.g. 30000"
                  className="w-full pl-9 pr-3 py-2 text-xs border border-gray-200 rounded-lg outline-none focus:border-[#C59B27] font-semibold"
                />
              </div>
            </div>

            {/* Advance Received */}
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-gray-700 mb-1">
                {editingProject ? 'Already received (edit in Payments)' : 'Advance received (₹)'}
              </label>
              <div className="relative">
                <IndianRupee className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  readOnly={!!editingProject}
                  value={editingProject ? editingProject.totalPaid : projectForm.advanceAmount || ''}
                  onKeyDown={(e) => {
                    if (['e', 'E', '+', '-'].includes(e.key)) e.preventDefault();
                  }}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '' || /^\d*\.?\d*$/.test(val)) {
                      setProjectForm({ ...projectForm, advanceAmount: val } as any);
                    }
                  }}
                  placeholder="e.g. 25000"
                  className="w-full pl-9 pr-3 py-2 text-xs border border-gray-200 rounded-lg outline-none focus:border-[#C59B27]"
                />
              </div>
              {(() => {
                const effectiveTarget = projectForm.applyGst ? budgetWithGst : budgetBaseForGst;
                if (effectiveTarget <= 0) return null;
                const paid = editingProject ? editingProject.totalPaid : projectForm.advanceAmount;
                const modalPending = projectForm.status === 'CANCELLED' ? 0 : Math.max(0, inPaise(effectiveTarget) - inPaise(paid)) / 100;
                return (
                  <p className="text-[10px] text-gray-500 mt-1 flex justify-between">
                    <span>Pending Balance (Left Money):</span>
                    <strong className="text-amber-700 font-bold">
                      {formatCurrency(modalPending)}
                    </strong>
                  </p>
                );
              })()}
            </div>

            {/* ─── Internal Cost Info (Model Fees — NOT added to client bill) ─── */}
            {modalTotalModelCost > 0 && (
              <div className="md:col-span-2 bg-purple-50/50 border border-purple-200/50 rounded-xl p-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-purple-600">Model Fees (Internal — tracked in model accounts)</p>
                <p className="text-xs text-gray-700 mt-0.5">
                  Total model fees: <strong className="text-purple-700">{formatCurrency(modalTotalModelCost)}</strong>
                  <span className="text-gray-400 ml-2">— paid to models separately, not added to client bill</span>
                </p>
              </div>
            )}

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-gray-700 mb-1 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-blue-600" /> Google Drive Delivery Link
              </label>
              <input
                type="url"
                value={projectForm.driveLink}
                onChange={(e) => setProjectForm({ ...projectForm, driveLink: e.target.value })}
                placeholder="https://drive.google.com/drive/folders/..."
                className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg outline-none focus:border-[#C59B27]"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-gray-700 mb-1">Notes</label>
              <textarea
                rows={2}
                value={projectForm.notes}
                onChange={(e) => setProjectForm({ ...projectForm, notes: e.target.value })}
                placeholder="Creative brief, styling notes, references..."
                className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg outline-none focus:border-[#C59B27]"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t">
            <button type="button" onClick={() => setIsProjectModalOpen(false)} className="px-4 py-2 text-xs font-medium text-gray-600 hover:bg-gray-100 rounded-xl">
              Cancel
            </button>
            <button type="submit" disabled={formSaving} className="px-5 py-2 text-xs font-semibold bg-[#C59B27] hover:bg-[#b58c1e] text-white rounded-xl shadow-sm transition-all disabled:opacity-60 flex items-center gap-1.5">
              {formSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {editingProject ? 'Save Changes' : 'Create Project'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Quick Payment Modal */}
      <Modal isOpen={isPayModalOpen} onClose={() => setIsPayModalOpen(false)} title="Record Payment">
        <form onSubmit={handlePaySubmit} className="space-y-4">
          <div className="bg-purple-50 rounded-xl p-3 text-xs text-purple-800 font-medium">
            Recording payment for: <strong>{selectedProject?.name}</strong>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className="block text-xs font-medium text-gray-700 mb-1">Amount (₹) *</label>
              <input
                type="number" required min="0.01" step="0.01" value={payForm.amount}
                onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
                placeholder="e.g. 25000"
                className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg outline-none focus:border-[#C59B27]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Payment Method</label>
              <select value={payForm.paymentMethod} onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg outline-none bg-white focus:border-[#C59B27]">
                <option value="UPI">UPI / GPay</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="CASH">Cash</option>
                <option value="CARD">Card</option>
                <option value="CHEQUE">Cheque</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Payment Status *</label>
              <select value={payForm.paymentStatus} onChange={(e) => setPayForm({ ...payForm, paymentStatus: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg outline-none bg-white focus:border-[#C59B27]">
                <option value="ADVANCE">Advance / Received</option>
                <option value="PENDING">Pending (not received)</option>
                <option value="DONE">Done — Fully Cleared</option>
              </select>
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-medium text-gray-700 mb-1">Notes</label>
              <input type="text" value={payForm.notes} onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })}
                placeholder="e.g. Advance via GPay"
                className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg outline-none focus:border-[#C59B27]" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t">
            <button type="button" onClick={() => setIsPayModalOpen(false)} className="px-4 py-2 text-xs font-medium text-gray-600 hover:bg-gray-100 rounded-xl">Cancel</button>
            <button type="submit" disabled={paySaving} className="px-5 py-2 text-xs font-semibold bg-[#C59B27] hover:bg-[#b58c1e] text-white rounded-xl flex items-center gap-1.5 disabled:opacity-60">
              {paySaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Record Payment
            </button>
          </div>
        </form>
      </Modal>

      {/* Add Deliverable Modal */}
      <Modal
        isOpen={isDeliverableModalOpen}
        onClose={() => setIsDeliverableModalOpen(false)}
        title={`Add Deliverable — ${selectedProject?.name || 'Project'}`}
      >
        <form onSubmit={handleCreateDeliverable} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Deliverable Type *</label>
              <select
                value={deliverableForm.type}
                onChange={(e) => setDeliverableForm({ ...deliverableForm, type: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg outline-none bg-white focus:border-[#C59B27]"
              >
                <option value="LOOKBOOK">Lookbook High-Res</option>
                <option value="ECOM_CATALOG">E-commerce Web Catalog</option>
                <option value="CAMPAIGN_EDIT">Commercial Campaign Edit</option>
                <option value="EDITED_PHOTOS">Retouched Master Stills</option>
                <option value="REEL">Social Media Reels / Teaser</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">Quantity</label>
              <input
                type="number"
                min={1}
                value={deliverableForm.quantity}
                onChange={(e) => setDeliverableForm({ ...deliverableForm, quantity: +e.target.value })}
                className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg outline-none focus:border-[#C59B27]"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-gray-700 mb-1">Target Due Date *</label>
              <input
                type="date"
                required
                value={deliverableForm.dueDate}
                onChange={(e) => setDeliverableForm({ ...deliverableForm, dueDate: e.target.value })}
                className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg outline-none focus:border-[#C59B27]"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-gray-700 mb-1 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-blue-600" /> Google Drive / Assets Link
              </label>
              <input
                type="url"
                value={deliverableForm.deliveryLink}
                onChange={(e) => setDeliverableForm({ ...deliverableForm, deliveryLink: e.target.value })}
                placeholder="https://drive.google.com/drive/folders/..."
                className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg outline-none focus:border-[#C59B27]"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-gray-700 mb-1">Specifications / Notes</label>
              <input
                type="text"
                value={deliverableForm.notes}
                onChange={(e) => setDeliverableForm({ ...deliverableForm, notes: e.target.value })}
                placeholder="e.g. 4K ProRes, 300 DPI, white background catalog"
                className="w-full px-3 py-2 text-xs border border-gray-200 rounded-lg outline-none focus:border-[#C59B27]"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t">
            <button
              type="button"
              onClick={() => setIsDeliverableModalOpen(false)}
              className="px-4 py-2 text-xs font-medium text-gray-600 hover:bg-gray-100 rounded-xl"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={delivSaving}
              className="px-5 py-2 text-xs font-semibold bg-[#C59B27] hover:bg-[#b58c1e] text-white rounded-xl shadow-sm transition-all flex items-center gap-1.5 disabled:opacity-60"
            >
              {delivSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save Deliverable
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

