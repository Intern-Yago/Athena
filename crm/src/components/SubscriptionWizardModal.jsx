import React, { useState, useEffect } from 'react';
import { X, Search, CheckCircle2, ChevronRight, ChevronLeft, Plus, Trash2, AlertTriangle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { autoSyncEventToGoogle } from '../utils/googleCalendarSync';
import EquipmentTypeSelect from './EquipmentTypeSelect';

const STEPS = [
  '1. Cliente',
  '2. Plano',
  '3. Equipamentos',
  '4. Contrato',
  '5. Agenda',
  '6. Revisão',
];

export default function SubscriptionWizardModal({ plans = [], onClose, onCreated }) {
  const { API_BASE_URL, getAuthHeaders, user, hasPermission } = useAuth();
  const { isDark } = useTheme();

  const [step, setStep] = useState(0);
  const [customers, setCustomers] = useState([]);
  const [custSearch, setCustSearch] = useState('');
  const [catalogEquipments, setCatalogEquipments] = useState([]);
  const [equipmentTypes, setEquipmentTypes] = useState(['Elevador automotivo', 'Rampa', 'Balanceador']);
  const [eqSearch, setEqSearch] = useState('');
  const [teamMembers, setTeamMembers] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [conflictWarning, setConflictWarning] = useState(null);

  const [form, setForm] = useState({
    customer: null,
    plan_id: plans[0]?.id || '',
    monthly_value: plans[0]?.suggested_price || 950,
    billing_cycle: plans[0]?.billing_cycle || 'mensal',
    visit_frequency_days: plans[0]?.visit_frequency_days || 30,
    special_conditions: plans[0]?.special_conditions || '',
    equipments: [],
    start_date: new Date().toISOString().slice(0, 10),
    end_date: '',
    due_day: 5,
    payment_method: 'boleto',
    auto_renew: true,
    notes: '',
    schedule_first_visit: false,
    visit_date: '',
    visit_start_time: '09:00',
    visit_end_time: '10:30',
    technician_id: '',
    technician_name: '',
    maintenance_type: 'preventiva',
    visit_notes: '',
  });

  const [customEq, setCustomEq] = useState({
    equipment_type: 'Elevador automotivo',
    model: '',
    serial_number: '',
    installation_date: '',
    operational_status: 'Operacional',
    notes: '',
  });
  const [showNewCustomerForm, setShowNewCustomerForm] = useState(false);
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [newCustomer, setNewCustomer] = useState({
    name: '',
    doc: '',
    phone: '',
    city: 'Brasília',
    state: 'DF',
  });

  useEffect(() => {
    Promise.all([
      fetch(`${API_BASE_URL}/crm/customers?limit=100`, { headers: getAuthHeaders() }).then((r) => r.json()).catch(() => ({})),
      fetch(`${API_BASE_URL}/crm/equipments?limit=100`, { headers: getAuthHeaders() }).then((r) => r.json()).catch(() => ({})),
      fetch(`${API_BASE_URL}/crm/team`, { headers: getAuthHeaders() }).then((r) => r.json()).catch(() => ({})),
      fetch(`${API_BASE_URL}/crm/subscriptions/equipment-types`, { headers: getAuthHeaders() }).then((r) => r.json()).catch(() => ({})),
    ]).then(([cData, eData, tData, etData]) => {
      if (cData?.success) setCustomers(cData.customers || cData.data || []);
      if (eData?.success) setCatalogEquipments(eData.equipments || eData.data || []);
      if (tData?.success) setTeamMembers(tData.data || []);
      if (etData?.success && Array.isArray(etData.data)) setEquipmentTypes(etData.data);
    });
  }, [API_BASE_URL, getAuthHeaders]);

  useEffect(() => {
    const t = setTimeout(() => {
      fetch(`${API_BASE_URL}/crm/customers?search=${encodeURIComponent(custSearch.trim())}&limit=40`, { headers: getAuthHeaders() })
        .then((r) => r.json())
        .then((d) => {
          if (d?.success) setCustomers(d.customers || d.data || []);
        })
        .catch(() => {});
    }, 220);
    return () => clearTimeout(t);
  }, [custSearch, API_BASE_URL, getAuthHeaders]);

  useEffect(() => {
    const t = setTimeout(() => {
      fetch(`${API_BASE_URL}/crm/equipments?search=${encodeURIComponent(eqSearch.trim())}&limit=40`, { headers: getAuthHeaders() })
        .then((r) => r.json())
        .then((d) => {
          if (d?.success) setCatalogEquipments(d.equipments || d.data || []);
        })
        .catch(() => {});
    }, 220);
    return () => clearTimeout(t);
  }, [eqSearch, API_BASE_URL, getAuthHeaders]);

  const selectedPlan = plans.find((p) => p.id === form.plan_id) || null;

  const handleSelectPlan = (plan) => {
    setForm((prev) => ({
      ...prev,
      plan_id: plan.id,
      monthly_value: Number(plan.suggested_price) || prev.monthly_value,
      billing_cycle: plan.billing_cycle || 'mensal',
      visit_frequency_days: plan.visit_frequency_days || 30,
      special_conditions: plan.special_conditions || '',
    }));
  };

  const addCatalogEquipment = (eq) => {
    setForm((prev) => ({
      ...prev,
      equipments: [
        ...prev.equipments,
        {
          equipment_id: eq.id,
          equipment_type: 'Elevador automotivo',
          model: eq.name,
          serial_number: eq.sku || '',
          operational_status: 'Operacional',
          notes: '',
        },
      ],
    }));
  };

  const addCustomEquipment = () => {
    if (!customEq.model.trim()) return;
    setForm((prev) => ({
      ...prev,
      equipments: [...prev.equipments, { ...customEq, model: customEq.model.trim(), notes: customEq.notes.trim() }],
    }));
    setCustomEq({ equipment_type: 'Elevador automotivo', model: '', serial_number: '', installation_date: '', operational_status: 'Operacional', notes: '' });
  };

  const updateLinkedEquipment = (idx, field, value) => {
    setForm((prev) => ({
      ...prev,
      equipments: prev.equipments.map((item, i) => (i === idx ? { ...item, [field]: value } : item)),
    }));
  };

  const handleQuickCreateCustomer = async (e) => {
    e.preventDefault();
    if (!newCustomer.name.trim()) {
      setError('Informe o nome do cliente para cadastrar.');
      return;
    }
    const cleanDoc = newCustomer.doc.replace(/\D/g, '');
    setCreatingCustomer(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/crm/customers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          name: newCustomer.name.trim(),
          cpf: cleanDoc.length === 11 ? cleanDoc : '',
          cnpj: cleanDoc.length === 14 ? cleanDoc : '',
          phone: newCustomer.phone.trim(),
          city: newCustomer.city.trim() || 'Brasília',
          state: newCustomer.state.trim().slice(0, 2).toUpperCase() || 'DF',
          pipeline_stage: 'cliente_ativo',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.data) {
        throw new Error(data.error || 'Erro ao cadastrar cliente');
      }
      const created = data.data;
      setCustomers((prev) => [created, ...prev]);
      setForm((prev) => ({ ...prev, customer: created }));
      setShowNewCustomerForm(false);
      setNewCustomer({ name: '', doc: '', phone: '', city: 'Brasília', state: 'DF' });
    } catch (err) {
      setError(err.message);
    } finally {
      setCreatingCustomer(false);
    }
  };

  const submitSubscription = async (statusMode = 'active', forceConflict = false) => {
    if (!form.customer?.id) {
      setError('Selecione um cliente na Etapa 1.');
      setStep(0);
      return;
    }
    setSubmitting(true);
    setError('');
    setConflictWarning(null);
    try {
      const payload = {
        customer_id: form.customer.id,
        plan_id: form.plan_id || null,
        status: statusMode,
        monthly_value: Number(form.monthly_value) || 0,
        billing_cycle: form.billing_cycle,
        visit_frequency_days: Number(form.visit_frequency_days) || 30,
        due_day: Number(form.due_day) || 5,
        payment_method: form.payment_method,
        auto_renew: form.auto_renew,
        start_date: form.start_date,
        end_date: form.end_date || null,
        special_conditions: form.special_conditions,
        notes: form.notes,
        equipments: form.equipments,
      };

      if (form.schedule_first_visit && form.visit_date) {
        payload.initial_visit = {
          scheduled_start: `${form.visit_date}T${form.visit_start_time}:00-03:00`,
          scheduled_end: `${form.visit_date}T${form.visit_end_time}:00-03:00`,
          technician_id: form.technician_id || null,
          technician_name: form.technician_name || null,
          maintenance_type: form.maintenance_type,
          notes: form.visit_notes,
          force_conflict: forceConflict,
        };
      }

      const res = await fetch(`${API_BASE_URL}/crm/subscriptions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.conflictDetected) {
        setConflictWarning(data.conflicts || []);
        setStep(4);
        return;
      }
      if (!res.ok || !data.success) throw new Error(data.error || 'Erro ao criar assinatura');

      if (data.data?.initial_visit_created?.appointment) {
        autoSyncEventToGoogle(data.data.initial_visit_created.appointment, {
          user,
          hasAssinaturasPerm: hasPermission('assinaturas'),
        }).catch(() => {});
      }
      if (onCreated) onCreated(data.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const filteredCustomers = customers.filter((c) => {
    if (!custSearch.trim()) return true;
    const q = custSearch.toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    const textMatch = `${c.name || ''} ${c.fantasy_name || ''} ${c.cnpj || ''} ${c.cpf || ''} ${c.phone || ''}`.toLowerCase().includes(q);
    if (textMatch) return true;
    if (qDigits) {
      const docDigits = `${c.cnpj || ''} ${c.cpf || ''} ${c.phone || ''}`.replace(/\D/g, '');
      return docDigits.includes(qDigits);
    }
    return false;
  }).slice(0, 20);

  const filteredCatalog = catalogEquipments.filter((e) => {
    if (!eqSearch.trim()) return true;
    const q = eqSearch.toLowerCase();
    const qClean = q.replace(/[^a-z0-9]/g, '');
    const text = `${e.name || ''} ${e.sku || ''} ${e.omie_code || ''}`.toLowerCase();
    return text.includes(q) || (qClean && text.replace(/[^a-z0-9]/g, '').includes(qClean));
  }).slice(0, 25);

  const cardBg = isDark ? 'bg-[#15182F] border-[#292D49] text-[#F4F5FC]' : 'bg-white border-slate-200 text-slate-900';
  const inputBg = isDark ? 'bg-[#080914] border-[#292D49] text-white' : 'bg-slate-50 border-slate-200 text-slate-900';

  return (
    <div className="fixed inset-0 z-50 h-screen w-screen bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className={`w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl border overflow-hidden ${cardBg}`}>
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#292D49]/60 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-base font-black">Nova Assinatura de Manutenção</h2>
            <div className="flex flex-wrap gap-1.5 mt-2">
              {STEPS.map((label, idx) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => setStep(idx)}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-bold cursor-pointer transition ${
                    step === idx
                      ? 'bg-[#FFB900] text-[#080914]'
                      : idx < step
                        ? 'bg-[#00D69A]/15 text-[#00D69A]'
                        : 'bg-[#1B1F39] text-[#A0A7C0]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-xl hover:bg-slate-800 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
          {error && (
            <div className="p-3 rounded-xl bg-[#F04455]/15 border border-[#F04455]/30 text-[#F04455] font-bold">
              {error}
            </div>
          )}

          {step === 0 && (
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[#A0A7C0] absolute left-3 top-2.5" />
                  <input
                    value={custSearch}
                    onChange={(e) => setCustSearch(e.target.value)}
                    placeholder="Buscar cliente por nome, fantasia, CNPJ, CPF ou telefone..."
                    className={`w-full pl-9 pr-3 py-2 rounded-xl border ${inputBg}`}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const digits = custSearch.replace(/\D/g, '');
                    setNewCustomer((prev) => ({
                      ...prev,
                      name: !digits && custSearch.trim() ? custSearch.trim() : prev.name,
                      doc: digits ? digits : prev.doc,
                    }));
                    setShowNewCustomerForm((v) => !v);
                  }}
                  className="px-3 py-2 rounded-xl bg-[#00D69A]/15 text-[#00D69A] font-bold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer hover:bg-[#00D69A]/25"
                >
                  <Plus className="w-3.5 h-3.5" /> Novo Cliente
                </button>
              </div>

              {showNewCustomerForm && (
                <form onSubmit={handleQuickCreateCustomer} className="p-3.5 rounded-xl border border-[#00D69A]/40 bg-[#00D69A]/5 space-y-2.5">
                  <div className="font-bold text-[#00D69A]">Cadastro Rápido de Cliente no CRM</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      value={newCustomer.name}
                      onChange={(e) => setNewCustomer({ ...newCustomer, name: e.target.value })}
                      placeholder="Nome / Razão Social *"
                      className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                    />
                    <input
                      value={newCustomer.doc}
                      onChange={(e) => setNewCustomer({ ...newCustomer, doc: e.target.value })}
                      placeholder="CPF ou CNPJ (só números)"
                      className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                    />
                    <input
                      value={newCustomer.phone}
                      onChange={(e) => setNewCustomer({ ...newCustomer, phone: e.target.value })}
                      placeholder="WhatsApp / Telefone"
                      className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        value={newCustomer.city}
                        onChange={(e) => setNewCustomer({ ...newCustomer, city: e.target.value })}
                        placeholder="Cidade"
                        className={`col-span-2 px-3 py-2 rounded-xl border ${inputBg}`}
                      />
                      <input
                        value={newCustomer.state}
                        onChange={(e) => setNewCustomer({ ...newCustomer, state: e.target.value })}
                        placeholder="UF"
                        maxLength={2}
                        className={`px-3 py-2 rounded-xl border ${inputBg}`}
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowNewCustomerForm(false)}
                      className="px-3 py-1.5 rounded-lg bg-[#1B1F39] text-[#A0A7C0] font-bold cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={creatingCustomer}
                      className="px-3.5 py-1.5 rounded-lg bg-[#00D69A] text-[#080914] font-black cursor-pointer disabled:opacity-50"
                    >
                      {creatingCustomer ? 'Salvando...' : 'Salvar e Selecionar'}
                    </button>
                  </div>
                </form>
              )}

              {filteredCustomers.length === 0 ? (
                <div className="p-4 rounded-xl border border-dashed border-[#292D49] text-center text-[#A0A7C0] space-y-2">
                  <div>Nenhum cliente encontrado no CRM para "{custSearch}".</div>
                  {!showNewCustomerForm && (
                    <button
                      type="button"
                      onClick={() => {
                        const digits = custSearch.replace(/\D/g, '');
                        setNewCustomer((prev) => ({
                          ...prev,
                          name: !digits && custSearch.trim() ? custSearch.trim() : prev.name,
                          doc: digits ? digits : prev.doc,
                        }));
                        setShowNewCustomerForm(true);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#00D69A]/15 text-[#00D69A] font-bold cursor-pointer"
                    >
                      + Cadastrar "{custSearch.trim() || 'Novo Cliente'}" agora
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-72 overflow-y-auto">
                  {filteredCustomers.map((c) => {
                    const selected = form.customer?.id === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setForm({ ...form, customer: c });
                          setError('');
                        }}
                        className={`p-3 rounded-xl border text-left cursor-pointer transition ${
                          selected ? 'border-[#FFB900] bg-[#FFB900]/10' : 'border-[#292D49]/60 bg-[#1B1F39]/60 hover:border-[#168BFF]'
                        }`}
                      >
                        <div className="font-bold flex items-center justify-between">
                          <span>{c.fantasy_name || c.name}</span>
                          {selected && <CheckCircle2 className="w-4 h-4 text-[#FFB900]" />}
                        </div>
                        <div className="text-[11px] text-[#A0A7C0] mt-0.5">
                          {c.cnpj || c.cpf || 'Sem documento'} · {c.city || 'Brasília'}/{c.state || 'DF'}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {plans.map((p) => {
                  const selected = form.plan_id === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectPlan(p)}
                      className={`p-4 rounded-xl border text-left cursor-pointer transition ${
                        selected ? 'border-[#FFB900] bg-[#FFB900]/10' : 'border-[#292D49] bg-[#1B1F39]/60'
                      }`}
                    >
                      <div className="font-black text-sm">{p.name}</div>
                      <div className="text-[#FFB900] font-black mt-0.5">
                        Sugerido: R$ {Number(p.suggested_price).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} / {p.billing_cycle}
                      </div>
                      <div className="text-[11px] text-[#A0A7C0] mt-1">{p.description}</div>
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-bold block mb-1">Valor Contratado (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={form.monthly_value}
                    onChange={(e) => setForm({ ...form, monthly_value: e.target.value })}
                    className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1">Periodicidade Cobrança</label>
                  <select
                    value={form.billing_cycle}
                    onChange={(e) => setForm({ ...form, billing_cycle: e.target.value })}
                    className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                  >
                    <option value="mensal">Mensal</option>
                    <option value="bimestral">Bimestral</option>
                    <option value="trimestral">Trimestral</option>
                    <option value="anual">Anual</option>
                  </select>
                </div>
                <div>
                  <label className="font-bold block mb-1">Visitas a cada (dias)</label>
                  <input
                    type="number"
                    min="1"
                    value={form.visit_frequency_days}
                    onChange={(e) => setForm({ ...form, visit_frequency_days: e.target.value })}
                    className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                  />
                </div>
              </div>
              <div>
                <label className="font-bold block mb-1">Condições Especiais do Contrato</label>
                <input
                  value={form.special_conditions}
                  onChange={(e) => setForm({ ...form, special_conditions: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="font-bold text-[#FFB900]">1. Selecionar do Catálogo Athena</div>
                  <input
                    value={eqSearch}
                    onChange={(e) => setEqSearch(e.target.value)}
                    placeholder="Buscar por modelo ou SKU (ex: MAH-1006)..."
                    className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                  />
                  <div className="max-h-48 overflow-y-auto space-y-1.5">
                    {filteredCatalog.map((eq) => (
                      <div key={eq.id} className="p-2 rounded-xl border border-[#292D49] flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold truncate">{eq.name}</div>
                          <div className="text-[10px] text-[#A0A7C0]">SKU: {eq.sku || '-'}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => addCatalogEquipment(eq)}
                          className="px-2.5 py-1 rounded-lg bg-[#168BFF]/20 text-[#168BFF] font-bold shrink-0 cursor-pointer"
                        >
                          + Vincular
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="font-bold text-[#00D69A]">2. Ou Informar Equipamento / Série</div>
                  <input
                    value={customEq.model}
                    onChange={(e) => setCustomEq({ ...customEq, model: e.target.value })}
                    placeholder="Modelo (ex: MAH 1006)"
                    className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <EquipmentTypeSelect
                      value={customEq.equipment_type}
                      onChange={(val) => setCustomEq({ ...customEq, equipment_type: val })}
                      options={equipmentTypes}
                      onNewTypeSaved={setEquipmentTypes}
                      API_BASE_URL={API_BASE_URL}
                      getAuthHeaders={getAuthHeaders}
                      className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                    />
                    <input
                      value={customEq.serial_number}
                      onChange={(e) => setCustomEq({ ...customEq, serial_number: e.target.value })}
                      placeholder="Nº de Série"
                      className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                    />
                  </div>
                  <input
                    value={customEq.notes}
                    onChange={(e) => setCustomEq({ ...customEq, notes: e.target.value })}
                    placeholder="Observação deste equipamento (ex: Box 2, cabo gasto...)"
                    className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                  />
                  <button
                    type="button"
                    onClick={addCustomEquipment}
                    className="w-full py-2 rounded-xl bg-[#00D69A]/15 text-[#00D69A] font-bold flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Adicionar Equipamento
                  </button>
                </div>
              </div>

              <div>
                <div className="font-bold mb-1.5">Equipamentos Vinculados ({form.equipments.length})</div>
                {form.equipments.length === 0 ? (
                  <div className="text-[#A0A7C0] text-[11px]">Nenhum equipamento vinculado ainda.</div>
                ) : (
                  <div className="space-y-2">
                    {form.equipments.map((eq, idx) => (
                      <div key={idx} className="p-2.5 rounded-xl border border-[#292D49] space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="font-bold">{eq.model}</span>
                            <span className="text-[#A0A7C0] ml-2">({eq.equipment_type || 'Equipamento'})</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setForm((p) => ({ ...p, equipments: p.equipments.filter((_, i) => i !== idx) }))}
                            className="p-1 text-[#F04455] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                          <EquipmentTypeSelect
                            value={eq.equipment_type || 'Elevador automotivo'}
                            onChange={(val) => updateLinkedEquipment(idx, 'equipment_type', val)}
                            options={equipmentTypes}
                            onNewTypeSaved={setEquipmentTypes}
                            API_BASE_URL={API_BASE_URL}
                            getAuthHeaders={getAuthHeaders}
                            className={`w-full px-2.5 py-1.5 rounded-lg border text-[11px] ${inputBg}`}
                          />
                          <input
                            value={eq.serial_number || ''}
                            onChange={(e) => updateLinkedEquipment(idx, 'serial_number', e.target.value)}
                            placeholder="Nº de Série"
                            className={`w-full px-2.5 py-1.5 rounded-lg border text-[11px] ${inputBg}`}
                          />
                          <input
                            value={eq.notes || ''}
                            onChange={(e) => updateLinkedEquipment(idx, 'notes', e.target.value)}
                            placeholder="Observação específica deste equipamento..."
                            className={`sm:col-span-2 w-full px-2.5 py-1.5 rounded-lg border text-[11px] ${inputBg}`}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold block mb-1">Data de Início</label>
                <input
                  type="date"
                  value={form.start_date}
                  onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                />
              </div>
              <div>
                <label className="font-bold block mb-1">Fim da Vigência (opcional)</label>
                <input
                  type="date"
                  value={form.end_date}
                  onChange={(e) => setForm({ ...form, end_date: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                />
              </div>
              <div>
                <label className="font-bold block mb-1">Dia de Vencimento</label>
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={form.due_day}
                  onChange={(e) => setForm({ ...form, due_day: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                />
              </div>
              <div>
                <label className="font-bold block mb-1">Forma de Pagamento</label>
                <select
                  value={form.payment_method}
                  onChange={(e) => setForm({ ...form, payment_method: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                >
                  <option value="boleto">Boleto Bancário</option>
                  <option value="pix">PIX</option>
                  <option value="cartao">Cartão Recorrente</option>
                  <option value="transferencia">Transferência</option>
                </select>
              </div>
              <label className="flex items-center gap-2 sm:col-span-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.auto_renew}
                  onChange={(e) => setForm({ ...form, auto_renew: e.target.checked })}
                />
                <span className="font-bold">Renovação automática ativada</span>
              </label>
              <div className="sm:col-span-2">
                <label className="font-bold block mb-1">Observações Contratuais</label>
                <textarea
                  rows={3}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                />
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="space-y-3">
              <label className="flex items-center gap-2 cursor-pointer font-bold">
                <input
                  type="checkbox"
                  checked={form.schedule_first_visit}
                  onChange={(e) => setForm({ ...form, schedule_first_visit: e.target.checked })}
                />
                <span>Agendar primeira visita técnica agora (sincroniza com a Agenda Comercial)</span>
              </label>

              {conflictWarning && (
                <div className="p-3 rounded-xl bg-[#FF8A00]/15 border border-[#FF8A00]/40 text-[#FF8A00] space-y-2">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" />
                    Conflito de horário detectado na Agenda Comercial!
                  </div>
                  <button
                    type="button"
                    onClick={() => submitSubscription('active', true)}
                    className="px-3 py-1 rounded-lg bg-[#FF8A00] text-[#080914] font-black cursor-pointer"
                  >
                    Confirmar mesmo com sobreposição
                  </button>
                </div>
              )}

              {form.schedule_first_visit && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  <div>
                    <label className="font-bold block mb-1">Data da Visita</label>
                    <input
                      type="date"
                      value={form.visit_date}
                      onChange={(e) => setForm({ ...form, visit_date: e.target.value })}
                      className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="font-bold block mb-1">Início</label>
                      <input
                        type="time"
                        value={form.visit_start_time}
                        onChange={(e) => setForm({ ...form, visit_start_time: e.target.value })}
                        className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                      />
                    </div>
                    <div>
                      <label className="font-bold block mb-1">Término</label>
                      <input
                        type="time"
                        value={form.visit_end_time}
                        onChange={(e) => setForm({ ...form, visit_end_time: e.target.value })}
                        className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="font-bold block mb-1">Técnico Responsável</label>
                    <select
                      value={form.technician_id}
                      onChange={(e) => {
                        const m = teamMembers.find((u) => u.id === e.target.value);
                        setForm({ ...form, technician_id: e.target.value, technician_name: m?.name || '' });
                      }}
                      className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                    >
                      <option value="">Selecionar técnico...</option>
                      {teamMembers
                        .filter((m) => ['tecnico', 'admin', 'operacoes'].includes(String(m.role || '').toLowerCase()) || m.permissions?.tecnico || m.permissions?.canAccessTechnical)
                        .map((m) => (
                          <option key={m.id} value={m.id}>{m.name} ({m.role})</option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <label className="font-bold block mb-1">Tipo de Manutenção</label>
                    <select
                      value={form.maintenance_type}
                      onChange={(e) => setForm({ ...form, maintenance_type: e.target.value })}
                      className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                    >
                      <option value="preventiva">Manutenção Preventiva</option>
                      <option value="corretiva">Manutenção Corretiva</option>
                      <option value="instalacao">Instalação</option>
                      <option value="vistoria">Vistoria Técnica</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="font-bold block mb-1">Observações da Visita</label>
                    <input
                      value={form.visit_notes}
                      onChange={(e) => setForm({ ...form, visit_notes: e.target.value })}
                      className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 5 && (
            <div className="rounded-xl border border-[#292D49] p-4 space-y-2 bg-[#1B1F39]/50">
              <div className="font-black text-sm text-[#FFB900]">Resumo do Contrato</div>
              <div><strong>Cliente:</strong> {form.customer ? (form.customer.fantasy_name || form.customer.name) : 'Não selecionado'}</div>
              <div><strong>Plano:</strong> {selectedPlan?.name || 'Personalizado'}</div>
              <div><strong>Valor:</strong> R$ {Number(form.monthly_value || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} ({form.billing_cycle})</div>
              <div><strong>Vencimento:</strong> dia {form.due_day} · {form.payment_method} · Renovação automática: {form.auto_renew ? 'Sim' : 'Não'}</div>
              <div><strong>Equipamentos ({form.equipments.length}):</strong> {form.equipments.map((e) => e.model).join(', ') || 'Nenhum'}</div>
              <div><strong>1ª Visita:</strong> {form.schedule_first_visit && form.visit_date ? `${form.visit_date} ${form.visit_start_time} (${form.technician_name || 'A definir'})` : 'Não agendada'}</div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#292D49]/60 flex items-center justify-between gap-2 shrink-0 text-xs">
          <button
            type="button"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className="px-4 py-2 rounded-xl border border-[#292D49] flex items-center gap-1 cursor-pointer disabled:opacity-40"
          >
            <ChevronLeft className="w-3.5 h-3.5" /> Voltar
          </button>

          <div className="flex items-center gap-2">
            {step < STEPS.length - 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
                className="px-5 py-2 rounded-xl font-black bg-[#FFB900] text-[#080914] flex items-center gap-1 cursor-pointer"
              >
                Avançar <ChevronRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => submitSubscription('draft')}
                  className="px-4 py-2 rounded-xl border border-[#292D49] font-bold cursor-pointer disabled:opacity-50"
                >
                  Salvar como Rascunho
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => submitSubscription('active')}
                  className="px-5 py-2 rounded-xl font-black bg-[#FFB900] text-[#080914] cursor-pointer disabled:opacity-50"
                >
                  {submitting ? 'Criando...' : 'Criar Assinatura'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
