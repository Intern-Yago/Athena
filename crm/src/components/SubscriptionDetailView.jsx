import React, { useState, useEffect, useCallback } from 'react';
import {
  ArrowLeft, Calendar, Wrench, DollarSign, FileText, StickyNote, Cpu,
  Plus, CheckCircle2, AlertTriangle, Edit2, RefreshCw, PauseCircle, XCircle,
  ExternalLink, Trash2, Upload, X
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { autoSyncEventToGoogle } from '../utils/googleCalendarSync';
import EquipmentTypeSelect from './EquipmentTypeSelect';

const STATUS_MAP = {
  active: { label: 'Ativa', cls: 'bg-[#00D69A]/15 text-[#00D69A] border-[#00D69A]/30' },
  in_renewal: { label: 'Em Renovação', cls: 'bg-[#FFB900]/15 text-[#FFB900] border-[#FFB900]/30' },
  suspended: { label: 'Suspensa', cls: 'bg-slate-500/20 text-slate-300 border-slate-500/30' },
  overdue: { label: 'Inadimplente', cls: 'bg-[#F04455]/15 text-[#F04455] border-[#F04455]/30' },
  cancelled: { label: 'Cancelada', cls: 'bg-[#F04455]/15 text-[#F04455] border-[#F04455]/30' },
  draft: { label: 'Rascunho', cls: 'bg-slate-500/20 text-slate-400 border-slate-500/30' },
};

export default function SubscriptionDetailView({ subscriptionId, initialEditMode = false, plans = [], onBack, onChanged }) {
  const { API_BASE_URL, getAuthHeaders, user, hasPermission } = useAuth();
  const { isDark } = useTheme();
  const userRole = String(user?.role || '').toLowerCase();
  const isTechOnly = userRole === 'tecnico';

  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('assinatura'); // 'assinatura' | 'equipamentos' | 'historico' | 'anotacoes' | 'documentos'
  const [teamMembers, setTeamMembers] = useState([]);
  const [banner, setBanner] = useState(null);

  // Modals
  const [isEditingContract, setIsEditingContract] = useState(initialEditMode);
  const [contractForm, setContractForm] = useState({});
  const [visitModal, setVisitModal] = useState(null); // null | { mode: 'create'|'edit', visitId?, ... }
  const [visitConflict, setVisitConflict] = useState(null);
  const [maintModal, setMaintModal] = useState(null);
  const [eqModal, setEqModal] = useState(false);
  const [editingEqId, setEditingEqId] = useState(null);
  const [equipmentTypes, setEquipmentTypes] = useState(['Elevador automotivo', 'Rampa', 'Balanceador']);
  const [eqSuggestions, setEqSuggestions] = useState([]);
  const [showEqSuggestions, setShowEqSuggestions] = useState(false);
  const [eqForm, setEqForm] = useState({ equipment_type: 'Elevador automotivo', model: '', serial_number: '', operational_status: 'Operacional', notes: '' });
  const [billingModal, setBillingModal] = useState(false);
  const [newBill, setNewBill] = useState({ amount: '', due_date: new Date().toISOString().slice(0, 10), payment_method: 'boleto', notes: '' });
  const [noteForm, setNoteForm] = useState({ title: '', content: '' });
  const [eqNoteDrafts, setEqNoteDrafts] = useState({});
  const [docForm, setDocForm] = useState({ doc_type: 'contrato', title: '', file_url: '' });
  const [uploadingDoc, setUploadingDoc] = useState(false);

  const showMsg = (msg, type = 'success') => {
    setBanner({ msg, type });
    setTimeout(() => setBanner(null), 4000);
  };

  const loadDetail = useCallback(async () => {
    setLoading(true);
    try {
      const [dRes, tRes, etRes] = await Promise.all([
        fetch(`${API_BASE_URL}/crm/subscriptions/${subscriptionId}?_t=${Date.now()}`, { headers: getAuthHeaders() }),
        fetch(`${API_BASE_URL}/crm/team`, { headers: getAuthHeaders() }),
        fetch(`${API_BASE_URL}/crm/subscriptions/equipment-types`, { headers: getAuthHeaders() }),
      ]);
      const dData = await dRes.json();
      const tData = await tRes.json();
      const etData = await etRes.json().catch(() => ({}));
      if (etData?.success && Array.isArray(etData.data)) setEquipmentTypes(etData.data);
      if (dData.success) {
        setDetail(dData.data);
        setContractForm({
          plan_id: dData.data.plan_id || '',
          monthly_value: dData.data.monthly_value || 0,
          billing_cycle: dData.data.billing_cycle || 'mensal',
          visit_frequency_days: dData.data.visit_frequency_days || 30,
          due_day: dData.data.due_day || 5,
          payment_method: dData.data.payment_method || 'boleto',
          auto_renew: Boolean(dData.data.auto_renew),
          start_date: String(dData.data.start_date || '').slice(0, 10),
          end_date: dData.data.end_date ? String(dData.data.end_date).slice(0, 10) : '',
          special_conditions: dData.data.special_conditions || '',
          notes: dData.data.notes || '',
        });
      }
      if (tData.success) setTeamMembers(tData.data || []);
    } catch (err) {
      showMsg(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [subscriptionId, API_BASE_URL, getAuthHeaders]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const handleSaveContract = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch(`${API_BASE_URL}/crm/subscriptions/${subscriptionId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ ...contractForm, end_date: contractForm.end_date || null }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Falha ao atualizar assinatura');
      setDetail(data.data);
      setIsEditingContract(false);
      showMsg('Contrato atualizado!');
      if (onChanged) onChanged();
    } catch (err) {
      showMsg(err.message, 'error');
    }
  };

  const handleLifecycle = async (action, confirmText) => {
    if (confirmText && !window.confirm(confirmText)) return;
    try {
      const res = await fetch(`${API_BASE_URL}/crm/subscriptions/${subscriptionId}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Erro ao alterar status');
      setDetail(data.data);
      showMsg('Status do contrato atualizado!');
      if (onChanged) onChanged();
    } catch (err) {
      showMsg(err.message, 'error');
    }
  };

  const openScheduleModal = (existingVisit = null) => {
    setVisitConflict(null);
    if (existingVisit) {
      const dt = new Date(existingVisit.scheduled_start);
      const endDt = new Date(existingVisit.scheduled_end);
      const toDate = (d) => d.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
      const toTime = (d) => d.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
      setVisitModal({
        mode: 'edit',
        visitId: existingVisit.id,
        date: toDate(dt),
        startTime: toTime(dt),
        endTime: toTime(endDt),
        technician_id: existingVisit.technician_id || '',
        technician_name: existingVisit.technician_name || '',
        maintenance_type: existingVisit.maintenance_type || 'preventiva',
        notes: existingVisit.notes || '',
      });
    } else {
      setVisitModal({
        mode: 'create',
        date: new Date().toISOString().slice(0, 10),
        startTime: '09:00',
        endTime: '10:30',
        technician_id: '',
        technician_name: '',
        maintenance_type: 'preventiva',
        equipment_ids: (detail?.equipments || []).map((e) => e.id),
        notes: '',
      });
    }
  };

  const submitVisit = async (forceConflict = false) => {
    if (!visitModal) return;
    setVisitConflict(null);
    try {
      const payload = {
        scheduled_start: `${visitModal.date}T${visitModal.startTime}:00-03:00`,
        scheduled_end: `${visitModal.date}T${visitModal.endTime}:00-03:00`,
        technician_id: visitModal.technician_id || null,
        technician_name: visitModal.technician_name || null,
        maintenance_type: visitModal.maintenance_type,
        equipment_ids: visitModal.equipment_ids || [],
        notes: visitModal.notes,
        force_conflict: forceConflict,
      };
      const url = visitModal.mode === 'edit'
        ? `${API_BASE_URL}/crm/subscriptions/visits/${visitModal.visitId}`
        : `${API_BASE_URL}/crm/subscriptions/${subscriptionId}/visits`;
      const res = await fetch(url, {
        method: visitModal.mode === 'edit' ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.conflictDetected) {
        setVisitConflict(data.conflicts || []);
        return;
      }
      if (!data.success) throw new Error(data.error || 'Erro ao salvar visita');
      if (data.data?.appointment) {
        autoSyncEventToGoogle(data.data.appointment, {
          user,
          hasAssinaturasPerm: hasPermission('assinaturas'),
        }).catch(() => {});
      }
      setVisitModal(null);
      showMsg(visitModal.mode === 'edit' ? 'Visita atualizada e sincronizada na Agenda!' : 'Visita agendada na Agenda Comercial!');
      await loadDetail();
      if (onChanged) onChanged();
    } catch (err) {
      showMsg(err.message, 'error');
    }
  };

  const handleCancelVisit = async (visitId) => {
    if (!window.confirm('Cancelar esta visita técnica (atualiza também a Agenda Comercial)?')) return;
    try {
      await fetch(`${API_BASE_URL}/crm/subscriptions/visits/${visitId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ status: 'cancelada' }),
      });
      showMsg('Visita cancelada.');
      await loadDetail();
      if (onChanged) onChanged();
    } catch (err) {
      showMsg(err.message, 'error');
    }
  };

  const handleRecordMaintenance = async (e) => {
    e.preventDefault();
    if (!maintModal) return;
    try {
      const res = await fetch(`${API_BASE_URL}/crm/subscriptions/${subscriptionId}/maintenance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify(maintModal),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Erro ao registrar manutenção');
      setMaintModal(null);
      showMsg(
        data.data?.parts_quote_triggered
          ? 'Manutenção registrada + Tarefa P1 e card de orçamento de peça criados!'
          : 'Manutenção registrada e histórico atualizado!'
      );
      await loadDetail();
      if (onChanged) onChanged();
    } catch (err) {
      showMsg(err.message, 'error');
    }
  };

  useEffect(() => {
    if (!eqModal || !showEqSuggestions) return;
    const q = String(eqForm.model || '').trim();
    if (q.length < 2) {
      setEqSuggestions([]);
      return;
    }
    const t = setTimeout(() => {
      fetch(`${API_BASE_URL}/crm/equipments?search=${encodeURIComponent(q)}&limit=8`, { headers: getAuthHeaders() })
        .then((r) => r.json())
        .then((d) => {
          if (d?.success) setEqSuggestions(d.equipments || d.data || []);
        })
        .catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [eqForm.model, eqModal, showEqSuggestions, API_BASE_URL, getAuthHeaders]);

  const openEditEquipmentModal = (eq) => {
    setEditingEqId(eq.id);
    setEqForm({
      equipment_type: eq.equipment_type || 'Elevador automotivo',
      model: eq.model || '',
      serial_number: eq.serial_number || '',
      operational_status: eq.operational_status || 'Operacional',
      notes: eq.notes || '',
    });
    setEqModal(true);
  };

  const handleSaveEquipment = async (e) => {
    e.preventDefault();
    try {
      const url = editingEqId
        ? `${API_BASE_URL}/crm/subscriptions/equipments/${editingEqId}`
        : `${API_BASE_URL}/crm/subscriptions/${subscriptionId}/equipments`;
      const method = editingEqId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify(eqForm),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Erro ao salvar equipamento');
      setEqModal(false);
      setEditingEqId(null);
      setEqForm({ equipment_type: 'Elevador automotivo', model: '', serial_number: '', operational_status: 'Operacional', notes: '' });
      showMsg(editingEqId ? 'Equipamento atualizado!' : 'Equipamento vinculado!');
      await loadDetail();
    } catch (err) {
      showMsg(err.message, 'error');
    }
  };

  const handleUnlinkEquipment = async (eqId) => {
    if (!window.confirm('Desvincular este equipamento da assinatura? (O cadastro central permanece intacto.)')) return;
    await fetch(`${API_BASE_URL}/crm/subscriptions/equipments/${eqId}`, { method: 'DELETE', headers: getAuthHeaders() });
    await loadDetail();
  };

  const handleCreateBilling = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch(`${API_BASE_URL}/crm/subscriptions/${subscriptionId}/billing`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ ...newBill, amount: Number(newBill.amount || detail?.monthly_value || 0) }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Erro ao gerar cobrança');
      setNewBill({ amount: '', due_date: new Date().toISOString().slice(0, 10), payment_method: 'boleto', notes: '' });
      showMsg('Cobrança registrada!');
      await loadDetail();
    } catch (err) {
      showMsg(err.message, 'error');
    }
  };

  const handleUpdateBillingStatus = async (billingId, status) => {
    const paid_at = status === 'pago' ? new Date().toISOString().slice(0, 10) : null;
    await fetch(`${API_BASE_URL}/crm/subscriptions/billing/${billingId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify({ status, paid_at }),
    });
    await loadDetail();
    if (onChanged) onChanged();
  };

  const handleAddNote = async (e) => {
    e.preventDefault();
    if (!noteForm.title.trim() || !noteForm.content.trim()) return;
    await fetch(`${API_BASE_URL}/crm/subscriptions/${subscriptionId}/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify(noteForm),
    });
    setNoteForm({ title: '', content: '' });
    await loadDetail();
  };

  const handleAddEquipmentNote = async (eqId) => {
    const content = String(eqNoteDrafts[eqId] || '').trim();
    if (!content) return;
    try {
      const res = await fetch(`${API_BASE_URL}/crm/subscriptions/${subscriptionId}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          subscription_equipment_id: eqId,
          title: 'Observação do Equipamento',
          content,
        }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Erro ao adicionar observação');
      setEqNoteDrafts((prev) => ({ ...prev, [eqId]: '' }));
      showMsg('Observação adicionada ao histórico do equipamento!');
      await loadDetail();
    } catch (err) {
      showMsg(err.message, 'error');
    }
  };

  const handleDeleteEquipmentNote = async (noteId) => {
    await fetch(`${API_BASE_URL}/crm/subscriptions/notes/${noteId}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    await loadDetail();
  };

  const handleUploadDocFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingDoc(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch(`${API_BASE_URL}/upload`, { method: 'POST', headers: getAuthHeaders(), body: fd });
      const data = await res.json();
      if (data.url) {
        setDocForm((prev) => ({ ...prev, file_url: data.url, title: prev.title || file.name }));
      }
    } catch (_) {} finally {
      setUploadingDoc(false);
    }
  };

  const handleAddDoc = async (e) => {
    e.preventDefault();
    if (!docForm.title.trim() || !docForm.file_url.trim()) return;
    await fetch(`${API_BASE_URL}/crm/subscriptions/${subscriptionId}/documents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
      body: JSON.stringify(docForm),
    });
    setDocForm({ doc_type: 'contrato', title: '', file_url: '' });
    await loadDetail();
  };

  const cardBg = isDark ? 'bg-[#15182F] border-[#292D49]' : 'bg-white border-slate-200';
  const subCardBg = isDark ? 'bg-[#1B1F39] border-[#292D49]' : 'bg-slate-50 border-slate-200';
  const inputBg = isDark ? 'bg-[#080914] border-[#292D49] text-white' : 'bg-slate-50 border-slate-200 text-slate-900';

  if (loading) return <div className="p-8 text-center text-xs text-[#A0A7C0]">Carregando ficha da assinatura...</div>;
  if (!detail) return <div className="p-8 text-center text-xs text-[#F04455]">Assinatura não encontrada.</div>;

  const st = STATUS_MAP[detail.status] || STATUS_MAP.active;
  const perms = detail.permissions || {
    canManageContracts: !isTechOnly,
    canAccessFinancial: !isTechOnly,
    canManageFinancial: userRole === 'admin' || userRole === 'administrativo' || userRole === 'financeiro' || userRole === 'staff',
    canAccessTechnical: userRole !== 'administrativo' && userRole !== 'financeiro',
    canScheduleVisits: userRole !== 'administrativo' && userRole !== 'financeiro',
  };
  const upcomingVisits = (detail.visits || []).filter((v) => v.status !== 'concluida' && v.status !== 'cancelada');

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-7xl mx-auto p-4 sm:p-6 pb-16 space-y-5">
        {banner && (
          <div className={`p-3 rounded-xl border text-xs font-bold ${banner.type === 'error' ? 'bg-[#F04455]/15 border-[#F04455]/40 text-[#F04455]' : 'bg-[#00D69A]/15 border-[#00D69A]/40 text-[#00D69A]'}`}>
            {banner.msg}
          </div>
        )}

        {/* Header */}
        <div className={`rounded-2xl border p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 ${cardBg}`}>
          <div className="space-y-1">
            <button type="button" onClick={onBack} className="text-xs font-bold text-[#A0A7C0] hover:text-[#FFB900] flex items-center gap-1 cursor-pointer mb-1">
              <ArrowLeft className="w-3.5 h-3.5" /> Voltar para Assinaturas
            </button>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-black">{detail.customer_fantasy || detail.customer_name}</h1>
              <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase border ${st.cls}`}>{st.label}</span>
              <span className="text-[11px] font-mono text-[#A0A7C0]">{detail.contract_code}</span>
            </div>
            <div className="text-xs text-[#A0A7C0]">
              {detail.customer_cnpj || detail.customer_cpf || 'Sem CNPJ/CPF'} · {detail.customer_city || 'Brasília'} - {detail.customer_state || 'DF'}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {perms.canScheduleVisits && (
              <button type="button" onClick={() => openScheduleModal(null)} className="px-3.5 py-2 rounded-xl font-black bg-[#FFB900] text-[#080914] flex items-center gap-1.5 cursor-pointer">
                <Calendar className="w-3.5 h-3.5" /> Agendar Visita
              </button>
            )}
            {perms.canAccessTechnical && (
              <button
                type="button"
                onClick={() => setMaintModal({ maintenance_type: 'preventiva', description: '', diagnosis: '', parts_used: '', services_performed: '', subscription_equipment_id: detail.equipments?.[0]?.id || '' })}
                className="px-3.5 py-2 rounded-xl font-bold bg-[#168BFF]/20 text-[#168BFF] border border-[#168BFF]/30 flex items-center gap-1.5 cursor-pointer"
              >
                <Wrench className="w-3.5 h-3.5" /> Registrar Manutenção
              </button>
            )}
          </div>
        </div>

        {/* Layout 2 colunas */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Coluna Principal (5 Abas) */}
          <div className="lg:col-span-2 space-y-4">
            <div className="flex flex-wrap gap-1.5 border-b border-[#292D49]/60 pb-2">
              {[
                { id: 'assinatura', label: 'Assinatura' },
                { id: 'equipamentos', label: `Equipamentos (${detail.equipments?.length || 0})` },
                ...(perms.canAccessTechnical ? [{ id: 'historico', label: `Histórico Técnico (${detail.maintenance_records?.length || 0})` }] : []),
                { id: 'anotacoes', label: `Anotações (${(detail.notes || []).filter((n) => !n.subscription_equipment_id).length})` },
                { id: 'documentos', label: `Documentos (${detail.documents?.length || 0})` },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition ${
                    activeTab === t.id ? 'bg-[#FFB900] text-[#080914]' : 'text-[#A0A7C0] hover:bg-[#1B1F39]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {activeTab === 'assinatura' && (
              <div className={`rounded-2xl border p-5 space-y-4 text-xs ${cardBg}`}>
                {isEditingContract && !isTechOnly ? (
                  <form onSubmit={handleSaveContract} className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="font-bold block mb-1">Plano</label>
                        <select value={contractForm.plan_id} onChange={(e) => setContractForm({ ...contractForm, plan_id: e.target.value })} className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}>
                          <option value="">Personalizado</option>
                          {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="font-bold block mb-1">Valor Mensal (R$)</label>
                        <input type="number" step="0.01" value={contractForm.monthly_value} onChange={(e) => setContractForm({ ...contractForm, monthly_value: e.target.value })} className={`w-full px-3 py-2 rounded-xl border ${inputBg}`} />
                      </div>
                      <div>
                        <label className="font-bold block mb-1">Dia Vencimento</label>
                        <input type="number" min="1" max="31" value={contractForm.due_day} onChange={(e) => setContractForm({ ...contractForm, due_day: e.target.value })} className={`w-full px-3 py-2 rounded-xl border ${inputBg}`} />
                      </div>
                      <div>
                        <label className="font-bold block mb-1">Frequência Visitas (dias)</label>
                        <input type="number" min="1" value={contractForm.visit_frequency_days} onChange={(e) => setContractForm({ ...contractForm, visit_frequency_days: e.target.value })} className={`w-full px-3 py-2 rounded-xl border ${inputBg}`} />
                      </div>
                      <div>
                        <label className="font-bold block mb-1">Início Vigência</label>
                        <input type="date" value={contractForm.start_date} onChange={(e) => setContractForm({ ...contractForm, start_date: e.target.value })} className={`w-full px-3 py-2 rounded-xl border ${inputBg}`} />
                      </div>
                      <div>
                        <label className="font-bold block mb-1">Fim Vigência</label>
                        <input type="date" value={contractForm.end_date} onChange={(e) => setContractForm({ ...contractForm, end_date: e.target.value })} className={`w-full px-3 py-2 rounded-xl border ${inputBg}`} />
                      </div>
                    </div>
                    <label className="flex items-center gap-2 cursor-pointer font-bold">
                      <input type="checkbox" checked={contractForm.auto_renew} onChange={(e) => setContractForm({ ...contractForm, auto_renew: e.target.checked })} />
                      <span>Renovação automática ativada</span>
                    </label>
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setIsEditingContract(false)} className="px-4 py-2 rounded-xl border border-[#292D49] cursor-pointer">Cancelar</button>
                      <button type="submit" className="px-5 py-2 rounded-xl font-black bg-[#FFB900] text-[#080914] cursor-pointer">Salvar Alterações</button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      <div className={`p-3 rounded-xl border ${subCardBg}`}>
                        <div className="text-[10px] text-[#A0A7C0] uppercase">Plano</div>
                        <div className="font-black text-sm mt-0.5">{detail.plan_name || 'Personalizado'}</div>
                      </div>
                      <div className={`p-3 rounded-xl border ${subCardBg}`}>
                        <div className="text-[10px] text-[#A0A7C0] uppercase">Mensalidade</div>
                        <div className="font-black text-sm text-[#FFB900] mt-0.5">
                          {isTechOnly ? 'Restrito' : `R$ ${Number(detail.monthly_value || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`}
                        </div>
                      </div>
                      <div className={`p-3 rounded-xl border ${subCardBg}`}>
                        <div className="text-[10px] text-[#A0A7C0] uppercase">Vencimento / Pagamento</div>
                        <div className="font-bold mt-0.5">Dia {detail.due_day} · {detail.payment_method}</div>
                      </div>
                      <div className={`p-3 rounded-xl border ${subCardBg}`}>
                        <div className="text-[10px] text-[#A0A7C0] uppercase">Vigência</div>
                        <div className="font-bold mt-0.5">{String(detail.start_date || '').slice(0, 10)} → {detail.end_date ? String(detail.end_date).slice(0, 10) : 'Indeterminada'}</div>
                      </div>
                      <div className={`p-3 rounded-xl border ${subCardBg}`}>
                        <div className="text-[10px] text-[#A0A7C0] uppercase">Renovação Automática</div>
                        <div className="font-bold mt-0.5">{detail.auto_renew ? 'Ativada' : 'Desativada'}</div>
                      </div>
                      <div className={`p-3 rounded-xl border ${subCardBg}`}>
                        <div className="text-[10px] text-[#A0A7C0] uppercase">Visitas Preventivas</div>
                        <div className="font-bold mt-0.5">A cada {detail.visit_frequency_days} dias</div>
                      </div>
                    </div>

                    {!isTechOnly && (
                      <div className="flex flex-wrap gap-2 pt-2 border-t border-[#292D49]/50">
                        <button type="button" onClick={() => setIsEditingContract(true)} className="px-3.5 py-2 rounded-xl font-bold bg-[#168BFF]/15 text-[#168BFF] flex items-center gap-1.5 cursor-pointer">
                          <Edit2 className="w-3.5 h-3.5" /> Editar Assinatura
                        </button>
                        <button type="button" onClick={() => handleLifecycle('renew', 'Renovar vigência deste contrato por +12 meses?')} className="px-3.5 py-2 rounded-xl font-bold bg-[#00D69A]/15 text-[#00D69A] flex items-center gap-1.5 cursor-pointer">
                          <RefreshCw className="w-3.5 h-3.5" /> Renovar
                        </button>
                        <button type="button" onClick={() => handleLifecycle('suspended', 'Suspender temporariamente esta assinatura?')} className="px-3.5 py-2 rounded-xl font-bold bg-[#FF8A00]/15 text-[#FF8A00] flex items-center gap-1.5 cursor-pointer">
                          <PauseCircle className="w-3.5 h-3.5" /> Suspender
                        </button>
                        <button type="button" onClick={() => handleLifecycle('cancelled', 'ATENÇÃO: Confirma o cancelamento definitivo deste contrato?')} className="px-3.5 py-2 rounded-xl font-bold bg-[#F04455]/15 text-[#F04455] flex items-center gap-1.5 cursor-pointer">
                          <XCircle className="w-3.5 h-3.5" /> Cancelar Contrato
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {activeTab === 'equipamentos' && (
              <div className={`rounded-2xl border p-5 space-y-3 text-xs ${cardBg}`}>
                <div className="flex items-center justify-between">
                  <div className="font-black text-sm">Equipamentos Cobertos</div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingEqId(null);
                      setEqForm({ equipment_type: 'Elevador automotivo', model: '', serial_number: '', operational_status: 'Operacional', notes: '' });
                      setEqModal(true);
                    }}
                    className="px-3 py-1.5 rounded-xl font-black bg-[#FFB900] text-[#080914] flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Vincular Equipamento
                  </button>
                </div>
                {(detail.equipments || []).length === 0 ? (
                  <div className="text-[#A0A7C0] py-6 text-center">Nenhum equipamento vinculado.</div>
                ) : (
                  <div className="space-y-3">
                    {detail.equipments.map((eq) => {
                      const eqNotes = (detail.notes || []).filter((n) => n.subscription_equipment_id === eq.id);
                      const eqMaints = (detail.maintenance_records || []).filter((r) => r.subscription_equipment_id === eq.id);
                      const timeline = [
                        ...eqNotes.map((n) => ({
                          kind: 'note',
                          id: n.id,
                          date: n.created_at,
                          author: n.author_name || 'Equipe Athena',
                          content: n.content,
                        })),
                        ...eqMaints.map((r) => ({
                          kind: 'maint',
                          id: r.id,
                          date: r.performed_at,
                          author: r.technician_name || 'Técnico',
                          maintType: r.maintenance_type,
                          content: r.description,
                          parts: r.parts_used,
                        })),
                      ].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

                      return (
                        <div key={eq.id} className={`p-3.5 rounded-xl border space-y-2.5 ${subCardBg}`}>
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div>
                              <div className="font-black text-sm flex items-center gap-2">
                                <Cpu className="w-3.5 h-3.5 text-[#FFB900]" />
                                <span>{eq.model}</span>
                                <span className="px-2 py-0.5 rounded-full text-[10px] bg-[#00D69A]/15 text-[#00D69A]">{eq.operational_status}</span>
                              </div>
                              <div className="text-[11px] text-[#A0A7C0] mt-1">
                                Tipo: {eq.equipment_type} · Série: {eq.serial_number || 'N/I'} · Próx. revisão: {eq.next_maintenance_date ? String(eq.next_maintenance_date).slice(0, 10) : '-'}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {perms.canAccessTechnical && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => setMaintModal({ maintenance_type: 'preventiva', description: '', diagnosis: '', parts_used: '', services_performed: '', subscription_equipment_id: eq.id })}
                                    className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[#00D69A]/15 text-[#00D69A] hover:bg-[#00D69A]/25 flex items-center gap-1 cursor-pointer"
                                    title="Registrar manutenção neste equipamento"
                                  >
                                    <Wrench className="w-3 h-3" /> + Manutenção
                                  </button>
                                  <button type="button" onClick={() => openEditEquipmentModal(eq)} className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-[#168BFF]/15 text-[#168BFF] hover:bg-[#168BFF]/25 flex items-center gap-1 cursor-pointer" title="Editar dados do equipamento">
                                    <Edit2 className="w-3 h-3" /> Editar
                                  </button>
                                </>
                              )}
                              {!isTechOnly && (
                                <button type="button" onClick={() => handleUnlinkEquipment(eq.id)} className="p-1.5 rounded-lg text-[#F04455] hover:bg-[#F04455]/10 cursor-pointer" title="Remover vínculo">
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Histórico Unificado do Equipamento (Observações + Manutenções) */}
                          <div className="pt-2 border-t border-[#292D49]/50 space-y-1.5">
                            <div className="text-[10px] font-bold uppercase tracking-wide text-[#A0A7C0]">
                              Histórico do Equipamento ({timeline.length + (eq.notes && !eqNotes.some((n) => n.content === eq.notes) ? 1 : 0)})
                            </div>
                            {eq.notes && !eqNotes.some((n) => n.content === eq.notes) && (
                              <div className="p-2 rounded-lg bg-[#080914]/50 border border-[#292D49]/50 text-[11px]">
                                <span className="text-[#FFB900] font-bold">Obs. inicial: </span>
                                <span>{eq.notes}</span>
                              </div>
                            )}
                            {timeline.map((item) => (
                              <div key={`${item.kind}-${item.id}`} className="p-2 rounded-lg bg-[#080914]/50 border border-[#292D49]/50 flex items-start justify-between gap-2 text-[11px]">
                                <div>
                                  <div className="text-[10px] text-[#A0A7C0] flex items-center gap-1.5 flex-wrap">
                                    <span className={`px-1.5 py-0.5 rounded font-bold uppercase text-[9px] ${item.kind === 'maint' ? 'bg-[#00D69A]/15 text-[#00D69A]' : 'bg-[#FFB900]/15 text-[#FFB900]'}`}>
                                      {item.kind === 'maint' ? `Manutenção · ${item.maintType || ''}` : 'Observação'}
                                    </span>
                                    <span>{item.date ? new Date(item.date).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : ''}</span>
                                    <span>· <strong className="text-white">{item.author}</strong></span>
                                  </div>
                                  <div className="mt-0.5">{item.content}</div>
                                  {item.parts && <div className="text-[10px] text-[#A0A7C0] mt-0.5">Peças: {item.parts}</div>}
                                </div>
                                {item.kind === 'note' && !isTechOnly && (
                                  <button type="button" onClick={() => handleDeleteEquipmentNote(item.id)} className="p-1 text-[#F04455]/80 hover:text-[#F04455] cursor-pointer" title="Excluir observação">
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            ))}
                            {perms.canAccessTechnical && (
                              <div className="flex gap-1.5 pt-1">
                                <input
                                  value={eqNoteDrafts[eq.id] || ''}
                                  onChange={(e) => setEqNoteDrafts((prev) => ({ ...prev, [eq.id]: e.target.value }))}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      handleAddEquipmentNote(eq.id);
                                    }
                                  }}
                                  placeholder="Adicionar nova observação ao histórico deste equipamento..."
                                  className={`flex-1 px-2.5 py-1.5 rounded-lg border text-[11px] ${inputBg}`}
                                />
                                <button
                                  type="button"
                                  onClick={() => handleAddEquipmentNote(eq.id)}
                                  className="px-3 py-1.5 rounded-lg bg-[#FFB900] text-[#080914] font-black text-[11px] shrink-0 cursor-pointer"
                                >
                                  + Obs.
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'historico' && (
              <div className={`rounded-2xl border p-5 space-y-3 text-xs ${cardBg}`}>
                <div className="flex items-center justify-between">
                  <div className="font-black text-sm">Histórico de Manutenções</div>
                  <button
                    type="button"
                    onClick={() => setMaintModal({ maintenance_type: 'preventiva', description: '', diagnosis: '', parts_used: '', services_performed: '', subscription_equipment_id: detail.equipments?.[0]?.id || '' })}
                    className="px-3 py-1.5 rounded-xl font-black bg-[#FFB900] text-[#080914] flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Registrar Manutenção
                  </button>
                </div>
                {(detail.maintenance_records || []).length === 0 ? (
                  <div className="text-[#A0A7C0] py-6 text-center">Nenhuma manutenção registrada ainda.</div>
                ) : (
                  <div className="space-y-2.5">
                    {detail.maintenance_records.map((rec) => (
                      <div key={rec.id} className={`p-3.5 rounded-xl border space-y-1 ${subCardBg}`}>
                        <div className="flex items-center justify-between">
                          <span className="font-black text-[#00D69A]">
                            {new Date(rec.performed_at).toLocaleDateString('pt-BR')} — {rec.maintenance_type.toUpperCase()}
                          </span>
                          <span className="text-[11px] text-[#A0A7C0]">Técnico: {rec.technician_name || '-'}</span>
                        </div>
                        {rec.equipment_model && <div className="text-[11px] text-[#FFB900] font-bold">Equipamento: {rec.equipment_model} {rec.equipment_serial ? `(${rec.equipment_serial})` : ''}</div>}
                        <p className="text-xs">{rec.description}</p>
                        {rec.parts_used && <div className="text-[11px] text-[#A0A7C0]">Peças: {rec.parts_used}</div>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'anotacoes' && (
              <div className={`rounded-2xl border p-5 space-y-4 text-xs ${cardBg}`}>
                <form onSubmit={handleAddNote} className="space-y-2">
                  <input value={noteForm.title} onChange={(e) => setNoteForm({ ...noteForm, title: e.target.value })} placeholder="Título da anotação..." className={`w-full px-3 py-2 rounded-xl border ${inputBg}`} />
                  <textarea rows={2} value={noteForm.content} onChange={(e) => setNoteForm({ ...noteForm, content: e.target.value })} placeholder="Ex.: Cliente prefere visitas pela manhã..." className={`w-full px-3 py-2 rounded-xl border ${inputBg}`} />
                  <button type="submit" className="px-4 py-2 rounded-xl font-black bg-[#FFB900] text-[#080914] cursor-pointer">Adicionar Anotação</button>
                </form>
                <div className="space-y-2">
                  {(detail.notes || []).filter((n) => !n.subscription_equipment_id).map((n) => (
                    <div key={n.id} className={`p-3 rounded-xl border ${subCardBg}`}>
                      <div className="flex items-center justify-between font-bold">
                        <span className="flex items-center gap-1.5"><StickyNote className="w-3.5 h-3.5 text-[#FFB900]" /> {n.title}</span>
                        <span className="text-[10px] text-[#A0A7C0]">{n.author_name} · {new Date(n.created_at).toLocaleString('pt-BR')}</span>
                      </div>
                      <p className="mt-1 text-[#A0A7C0]">{n.content}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'documentos' && (
              <div className={`rounded-2xl border p-5 space-y-4 text-xs ${cardBg}`}>
                <form onSubmit={handleAddDoc} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select value={docForm.doc_type} onChange={(e) => setDocForm({ ...docForm, doc_type: e.target.value })} className={`px-3 py-2 rounded-xl border ${inputBg}`}>
                    <option value="contrato">Contrato</option>
                    <option value="proposta">Proposta Comercial</option>
                    <option value="nf">Nota Fiscal</option>
                    <option value="relatorio">Relatório / Laudo Técnico</option>
                    <option value="comprovante">Comprovante Pagamento</option>
                  </select>
                  <input value={docForm.title} onChange={(e) => setDocForm({ ...docForm, title: e.target.value })} placeholder="Título do documento..." className={`px-3 py-2 rounded-xl border ${inputBg}`} />
                  <label className="px-3 py-2 rounded-xl border border-[#292D49] flex items-center justify-center gap-1.5 cursor-pointer bg-[#1B1F39]">
                    <Upload className="w-3.5 h-3.5 text-[#168BFF]" />
                    <span>{uploadingDoc ? 'Enviando...' : 'Upload R2'}</span>
                    <input type="file" className="hidden" onChange={handleUploadDocFile} />
                  </label>
                  <input value={docForm.file_url} onChange={(e) => setDocForm({ ...docForm, file_url: e.target.value })} placeholder="URL do documento (ou faça upload ao lado)" className={`sm:col-span-2 px-3 py-2 rounded-xl border ${inputBg}`} />
                  <button type="submit" className="px-4 py-2 rounded-xl font-black bg-[#FFB900] text-[#080914] cursor-pointer">Anexar Documento</button>
                </form>

                <div className="space-y-2">
                  {(detail.documents || []).map((d) => (
                    <div key={d.id} className={`p-3 rounded-xl border flex items-center justify-between ${subCardBg}`}>
                      <div className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-[#168BFF]" />
                        <div>
                          <div className="font-bold">{d.title}</div>
                          <div className="text-[10px] text-[#A0A7C0] uppercase">{d.doc_type} · {d.uploaded_by}</div>
                        </div>
                      </div>
                      <a href={d.file_url} target="_blank" rel="noopener noreferrer" className="px-2.5 py-1 rounded-lg bg-[#168BFF]/15 text-[#168BFF] font-bold flex items-center gap-1">
                        Abrir <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Coluna Lateral (Próximas Atividades + Resumo Financeiro) */}
          <div className="space-y-4 text-xs">
            {/* Próximas Atividades (visível apenas para perfis com acesso técnico/agenda) */}
            {perms.canAccessTechnical && (
            <div className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
              <div className="flex items-center justify-between">
                <h3 className="font-black text-sm flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-[#FFB900]" /> Próximas Atividades
                </h3>
                <button type="button" onClick={() => openScheduleModal(null)} className="text-[11px] font-bold text-[#FFB900] hover:underline cursor-pointer">
                  + Agendar
                </button>
              </div>
              {upcomingVisits.length === 0 ? (
                <div className="text-[#A0A7C0] py-3 text-center space-y-2">
                  <div>Nenhuma visita técnica agendada.</div>
                  <button type="button" onClick={() => openScheduleModal(null)} className="px-3 py-1.5 rounded-xl font-bold bg-[#FFB900] text-[#080914] cursor-pointer">
                    Agendar Visita
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  {upcomingVisits.map((v) => (
                    <div key={v.id} className={`p-3 rounded-xl border space-y-1.5 ${subCardBg}`}>
                      <div className="flex items-center justify-between">
                        <span className="font-black text-[#FFB900]">
                          {new Date(v.scheduled_start).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase ${v.status === 'atrasada' ? 'bg-[#F04455]/20 text-[#F04455]' : 'bg-[#168BFF]/20 text-[#168BFF]'}`}>
                          {v.status}
                        </span>
                      </div>
                      <div className="font-bold">{v.maintenance_type === 'corretiva' ? 'Manutenção Corretiva' : 'Manutenção Preventiva'}</div>
                      <div className="text-[11px] text-[#A0A7C0]">Técnico: {v.technician_name || 'A definir'}</div>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => setMaintModal({ visit_id: v.id, maintenance_type: v.maintenance_type, technician_id: v.technician_id, technician_name: v.technician_name, description: '', diagnosis: '', parts_used: '', services_performed: '', subscription_equipment_id: v.equipment_ids?.[0] || detail.equipments?.[0]?.id || '' })}
                          className="px-2 py-1 rounded-lg bg-[#00D69A]/15 text-[#00D69A] font-bold cursor-pointer"
                        >
                          Concluir
                        </button>
                        <button type="button" onClick={() => openScheduleModal(v)} className="px-2 py-1 rounded-lg bg-[#168BFF]/15 text-[#168BFF] font-bold cursor-pointer">
                          Reagendar
                        </button>
                        <button type="button" onClick={() => handleCancelVisit(v.id)} className="px-2 py-1 rounded-lg bg-[#F04455]/15 text-[#F04455] font-bold cursor-pointer">
                          Cancelar
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            )}

            {/* Resumo Financeiro (oculto para perfil técnico) */}
            {perms.canAccessFinancial && (
              <div className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
                <h3 className="font-black text-sm flex items-center gap-1.5">
                  <DollarSign className="w-4 h-4 text-[#00D69A]" /> Resumo Financeiro
                </h3>
                <div className="space-y-1.5">
                  <div className="flex justify-between"><span className="text-[#A0A7C0]">Total pago:</span> <strong className="text-[#00D69A]">R$ {(detail.financial_summary?.total_paid || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong></div>
                  <div className="flex justify-between"><span className="text-[#A0A7C0]">Média mensal:</span> <strong>R$ {(detail.financial_summary?.monthly_average || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong></div>
                  <div className="flex justify-between"><span className="text-[#A0A7C0]">Mensalidade:</span> <strong>R$ {Number(detail.monthly_value || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong></div>
                  <div className="flex justify-between"><span className="text-[#A0A7C0]">Próx. vencimento:</span> <strong>{detail.next_billing_date ? String(detail.next_billing_date).slice(0, 10) : '-'}</strong></div>
                  <div className="flex justify-between"><span className="text-[#A0A7C0]">Em aberto:</span> <strong className="text-[#FFB900]">R$ {(detail.financial_summary?.total_open || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong></div>
                </div>
                <button type="button" onClick={() => setBillingModal(true)} className="w-full py-2 rounded-xl font-black bg-[#1B1F39] border border-[#292D49] hover:border-[#FFB900] cursor-pointer">
                  Ver Histórico Financeiro
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modal Agendar / Reagendar Visita */}
      {visitModal && (
        <div className="fixed inset-0 z-50 h-screen w-screen bg-black/75 flex items-center justify-center p-4">
          <div className={`w-full max-w-lg rounded-2xl border p-6 space-y-4 text-xs ${cardBg}`}>
            <div className="flex items-center justify-between">
              <h3 className="font-black text-base">{visitModal.mode === 'edit' ? 'Reagendar Visita Técnica' : 'Agendar Visita Técnica'}</h3>
              <button type="button" onClick={() => setVisitModal(null)} className="cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {visitConflict && (
              <div className="p-3 rounded-xl bg-[#FF8A00]/15 border border-[#FF8A00]/40 text-[#FF8A00] space-y-2">
                <div className="font-bold flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" /> Sobreposição de horário detectada na Agenda!</div>
                <button type="button" onClick={() => submitVisit(true)} className="px-3 py-1 rounded-lg bg-[#FF8A00] text-[#080914] font-black cursor-pointer">
                  Salvar mesmo com conflito
                </button>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold block mb-1">Data</label>
                <input type="date" value={visitModal.date} onChange={(e) => setVisitModal({ ...visitModal, date: e.target.value })} className={`w-full px-3 py-2 rounded-xl border ${inputBg}`} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-bold block mb-1">Início</label>
                  <input type="time" value={visitModal.startTime} onChange={(e) => setVisitModal({ ...visitModal, startTime: e.target.value })} className={`w-full px-3 py-2 rounded-xl border ${inputBg}`} />
                </div>
                <div>
                  <label className="font-bold block mb-1">Término</label>
                  <input type="time" value={visitModal.endTime} onChange={(e) => setVisitModal({ ...visitModal, endTime: e.target.value })} className={`w-full px-3 py-2 rounded-xl border ${inputBg}`} />
                </div>
              </div>
              <div>
                <label className="font-bold block mb-1">Técnico</label>
                <select
                  value={visitModal.technician_id}
                  onChange={(e) => {
                    const m = teamMembers.find((u) => u.id === e.target.value);
                    setVisitModal({ ...visitModal, technician_id: e.target.value, technician_name: m?.name || '' });
                  }}
                  className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                >
                  <option value="">Selecionar...</option>
                  {teamMembers
                    .filter((m) => ['tecnico', 'admin', 'operacoes'].includes(String(m.role || '').toLowerCase()) || m.permissions?.tecnico || m.permissions?.canAccessTechnical)
                    .map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </div>
              <div>
                <label className="font-bold block mb-1">Tipo</label>
                <select value={visitModal.maintenance_type} onChange={(e) => setVisitModal({ ...visitModal, maintenance_type: e.target.value })} className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}>
                  <option value="preventiva">Preventiva</option>
                  <option value="corretiva">Corretiva</option>
                  <option value="instalacao">Instalação</option>
                  <option value="vistoria">Vistoria</option>
                </select>
              </div>
            </div>
            <input value={visitModal.notes} onChange={(e) => setVisitModal({ ...visitModal, notes: e.target.value })} placeholder="Observações da visita..." className={`w-full px-3 py-2 rounded-xl border ${inputBg}`} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setVisitModal(null)} className="px-4 py-2 rounded-xl border border-[#292D49] cursor-pointer">Cancelar</button>
              <button type="button" onClick={() => submitVisit(false)} className="px-5 py-2 rounded-xl font-black bg-[#FFB900] text-[#080914] cursor-pointer">Salvar na Agenda</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Registrar Manutenção */}
      {maintModal && (
        <div className="fixed inset-0 z-50 h-screen w-screen bg-black/75 flex items-center justify-center p-4">
          <form onSubmit={handleRecordMaintenance} className={`w-full max-w-lg rounded-2xl border p-6 space-y-3 text-xs ${cardBg}`}>
            <div className="flex items-center justify-between">
              <h3 className="font-black text-base">Registrar Manutenção Executada</h3>
              <button type="button" onClick={() => setMaintModal(null)} className="cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <label htmlFor="maint-equipment-select" className="sr-only">Equipamento atendido</label>
            <select id="maint-equipment-select" value={maintModal.subscription_equipment_id || ''} onChange={(e) => setMaintModal({ ...maintModal, subscription_equipment_id: e.target.value })} className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}>
              <option value="">Equipamento geral da assinatura</option>
              {(detail.equipments || []).map((eq) => <option key={eq.id} value={eq.id}>{eq.model} ({eq.serial_number || 'S/N'})</option>)}
            </select>
            <label htmlFor="maint-description-input" className="sr-only">Descrição do serviço executado</label>
            <textarea id="maint-description-input" required rows={3} value={maintModal.description} onChange={(e) => setMaintModal({ ...maintModal, description: e.target.value })} placeholder="Descrição do serviço executado *" className={`w-full px-3 py-2 rounded-xl border ${inputBg}`} />
            <label htmlFor="maint-diagnosis-input" className="sr-only">Diagnóstico técnico</label>
            <input id="maint-diagnosis-input" value={maintModal.diagnosis} onChange={(e) => setMaintModal({ ...maintModal, diagnosis: e.target.value })} placeholder="Diagnóstico técnico" className={`w-full px-3 py-2 rounded-xl border ${inputBg}`} />
            <label htmlFor="maint-parts-used-input" className="sr-only">Peças utilizadas na visita</label>
            <input id="maint-parts-used-input" value={maintModal.parts_used} onChange={(e) => setMaintModal({ ...maintModal, parts_used: e.target.value })} placeholder="Peças utilizadas" className={`w-full px-3 py-2 rounded-xl border ${inputBg}`} />

            <div className="rounded-xl border border-[#FFB900]/35 bg-[#FFB900]/10 p-3 space-y-2.5">
              <div className="flex items-start gap-2.5">
                <input
                  id="maint-needs-parts-quote"
                  type="checkbox"
                  checked={Boolean(maintModal.needs_parts_quote)}
                  onChange={(e) => setMaintModal({
                    ...maintModal,
                    needs_parts_quote: e.target.checked,
                    parts_quote_funnel: maintModal.parts_quote_funnel || 'comercial_dist',
                  })}
                  aria-describedby="maint-needs-parts-quote-hint"
                  className="mt-0.5 h-4 w-4 accent-[#FFB900] cursor-pointer"
                />
                <div>
                  <label htmlFor="maint-needs-parts-quote" className="font-bold text-xs cursor-pointer block">
                    Equipamento precisa de peça / reparo extra (gerar orçamento)
                  </label>
                  <p id="maint-needs-parts-quote-hint" className="text-[11px] text-[#A0A7C0] mt-0.5">
                    Abre automaticamente uma tarefa P1 e um card no funil para orçar a peça ou serviço extra ao cliente.
                  </p>
                </div>
              </div>

              {maintModal.needs_parts_quote && (
                <div className="space-y-2 pt-1">
                  <div>
                    <label htmlFor="maint-parts-quote-funnel" className="block text-[11px] font-bold mb-1">
                      Direcionar oportunidade para:
                    </label>
                    <select
                      id="maint-parts-quote-funnel"
                      value={maintModal.parts_quote_funnel || 'comercial_dist'}
                      onChange={(e) => setMaintModal({ ...maintModal, parts_quote_funnel: e.target.value })}
                      className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                    >
                      <option value="comercial_dist">Comercial Distribuidora (Peças / Consumíveis / Acessórios)</option>
                      <option value="assistencia">Assistência Técnica (Orçamento de Reparo / Mão de Obra Extra)</option>
                      <option value="comercial_rep">Comercial Representação (Upgrade / Novo Equipamento)</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="maint-parts-quote-notes" className="block text-[11px] font-bold mb-1">
                      Peça ou reparo que precisa ser orçado *
                    </label>
                    <input
                      id="maint-parts-quote-notes"
                      required
                      value={maintModal.parts_quote_notes || ''}
                      onChange={(e) => setMaintModal({ ...maintModal, parts_quote_notes: e.target.value })}
                      placeholder="Ex.: Cabo de aço + roldana do elevador 4T desgastados, cliente pediu cotação"
                      className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                    />
                  </div>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setMaintModal(null)} className="px-4 py-2 rounded-xl border border-[#292D49] cursor-pointer">Cancelar</button>
              <button type="submit" className="px-5 py-2 rounded-xl font-black bg-[#00D69A] text-[#080914] cursor-pointer">Concluir & Salvar</button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Vincular Equipamento */}
      {eqModal && (
        <div className="fixed inset-0 z-50 h-screen w-screen bg-black/75 flex items-center justify-center p-4">
          <form onSubmit={handleSaveEquipment} className={`w-full max-w-md rounded-2xl border p-6 space-y-3 text-xs ${cardBg}`}>
            <div className="flex items-center justify-between">
              <h3 className="font-black text-base">{editingEqId ? 'Editar Equipamento & Observação' : 'Vincular Equipamento'}</h3>
              <button type="button" onClick={() => { setEqModal(false); setEditingEqId(null); }} className="cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="relative">
              <input
                required
                value={eqForm.model}
                onChange={(e) => {
                  setEqForm({ ...eqForm, model: e.target.value, equipment_id: undefined });
                  setShowEqSuggestions(true);
                }}
                onFocus={() => setShowEqSuggestions(true)}
                placeholder="Modelo (digite para buscar no Catálogo Athena, ex: MAH 1006) *"
                className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
              />
              {showEqSuggestions && eqSuggestions.length > 0 && (
                <div className={`absolute left-0 right-0 top-full mt-1 z-20 max-h-48 overflow-y-auto rounded-xl border shadow-xl ${cardBg}`}>
                  {eqSuggestions.map((sug) => (
                    <button
                      key={sug.id}
                      type="button"
                      onClick={() => {
                        setEqForm((prev) => ({
                          ...prev,
                          equipment_id: sug.id,
                          model: sug.name,
                          serial_number: prev.serial_number || sug.sku || '',
                        }));
                        setShowEqSuggestions(false);
                        setEqSuggestions([]);
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-[#168BFF]/15 border-b border-[#292D49]/40 last:border-b-0 cursor-pointer"
                    >
                      <div className="font-bold text-[11px] truncate">{sug.name}</div>
                      <div className="text-[10px] text-[#A0A7C0]">SKU: {sug.sku || '-'}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <EquipmentTypeSelect
              value={eqForm.equipment_type}
              onChange={(val) => setEqForm({ ...eqForm, equipment_type: val })}
              options={equipmentTypes}
              onNewTypeSaved={setEquipmentTypes}
              API_BASE_URL={API_BASE_URL}
              getAuthHeaders={getAuthHeaders}
              className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
            />
            <div className="grid grid-cols-2 gap-2">
              <input value={eqForm.serial_number} onChange={(e) => setEqForm({ ...eqForm, serial_number: e.target.value })} placeholder="Número de Série" className={`w-full px-3 py-2 rounded-xl border ${inputBg}`} />
              <select value={eqForm.operational_status || 'Operacional'} onChange={(e) => setEqForm({ ...eqForm, operational_status: e.target.value })} className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}>
                <option value="Operacional">Operacional</option>
                <option value="Atenção">Atenção</option>
                <option value="Em manutenção">Em manutenção</option>
                <option value="Parado">Parado</option>
              </select>
            </div>
            <textarea rows={3} value={eqForm.notes || ''} onChange={(e) => setEqForm({ ...eqForm, notes: e.target.value })} placeholder="Observação deste equipamento (ex: Box 2, cabo gasto...)" className={`w-full px-3 py-2 rounded-xl border ${inputBg}`} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => { setEqModal(false); setEditingEqId(null); }} className="px-4 py-2 rounded-xl border border-[#292D49] cursor-pointer">Cancelar</button>
              <button type="submit" className="px-5 py-2 rounded-xl font-black bg-[#FFB900] text-[#080914] cursor-pointer">{editingEqId ? 'Salvar Alterações' : 'Vincular'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Histórico Financeiro */}
      {billingModal && (
        <div className="fixed inset-0 z-50 h-screen w-screen bg-black/75 flex items-center justify-center p-4">
          <div className={`w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-2xl border p-6 space-y-4 text-xs ${cardBg}`}>
            <div className="flex items-center justify-between">
              <h3 className="font-black text-base">Histórico Financeiro & Cobranças</h3>
              <button type="button" onClick={() => setBillingModal(false)} className="cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleCreateBilling} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input type="number" step="0.01" placeholder={`Valor (${detail.monthly_value})`} value={newBill.amount} onChange={(e) => setNewBill({ ...newBill, amount: e.target.value })} className={`px-3 py-2 rounded-xl border ${inputBg}`} />
              <input type="date" value={newBill.due_date} onChange={(e) => setNewBill({ ...newBill, due_date: e.target.value })} className={`px-3 py-2 rounded-xl border ${inputBg}`} />
              <select value={newBill.payment_method} onChange={(e) => setNewBill({ ...newBill, payment_method: e.target.value })} className={`px-3 py-2 rounded-xl border ${inputBg}`}>
                <option value="boleto">Boleto</option>
                <option value="pix">PIX</option>
                <option value="cartao">Cartão</option>
              </select>
              <button type="submit" className="px-3 py-2 rounded-xl font-black bg-[#FFB900] text-[#080914] cursor-pointer">+ Nova Cobrança</button>
            </form>
            <div className="space-y-2">
              {(detail.billing || []).map((b) => (
                <div key={b.id} className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${subCardBg}`}>
                  <div>
                    <div className="font-black">R$ {Number(b.amount || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} · Venc: {String(b.due_date).slice(0, 10)}</div>
                    <div className="text-[10px] text-[#A0A7C0] uppercase">{b.payment_method} · Status: <strong>{b.status}</strong></div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {b.status !== 'pago' && (
                      <button type="button" onClick={() => handleUpdateBillingStatus(b.id, 'pago')} className="px-2.5 py-1 rounded-lg bg-[#00D69A]/15 text-[#00D69A] font-bold cursor-pointer">
                        Marcar Pago
                      </button>
                    )}
                    {b.status === 'pendente' && (
                      <button type="button" onClick={() => handleUpdateBillingStatus(b.id, 'atrasado')} className="px-2.5 py-1 rounded-lg bg-[#F04455]/15 text-[#F04455] font-bold cursor-pointer">
                        Atrasado
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
