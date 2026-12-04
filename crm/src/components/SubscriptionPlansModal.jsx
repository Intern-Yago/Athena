import React, { useState } from 'react';
import { X, Plus, Edit2, CheckCircle2, Archive, Crown } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

export default function SubscriptionPlansModal({ plans = [], onClose, onSaved }) {
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  const { isDark } = useTheme();
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const startNew = () => {
    setError('');
    setEditing({
      name: '',
      description: '',
      suggested_price: 950,
      billing_cycle: 'mensal',
      visit_frequency_days: 30,
      max_equipments: 3,
      includedText: 'Manutenção preventiva periódica\nRelatório técnico digital',
      excludedText: 'Peças de reposição fora de garantia',
      special_conditions: '',
      is_active: true,
    });
  };

  const startEdit = (p) => {
    setError('');
    setEditing({
      ...p,
      includedText: Array.isArray(p.included_services) ? p.included_services.join('\n') : '',
      excludedText: Array.isArray(p.excluded_services) ? p.excluded_services.join('\n') : '',
    });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!editing?.name?.trim()) return;
    setSaving(true);
    setError('');
    try {
      const payload = {
        name: editing.name.trim(),
        description: editing.description || '',
        suggested_price: Number(editing.suggested_price) || 0,
        billing_cycle: editing.billing_cycle || 'mensal',
        visit_frequency_days: Math.max(1, Number(editing.visit_frequency_days) || 30),
        max_equipments: editing.max_equipments ? Number(editing.max_equipments) : null,
        included_services: (editing.includedText || '').split('\n').map((s) => s.trim()).filter(Boolean),
        excluded_services: (editing.excludedText || '').split('\n').map((s) => s.trim()).filter(Boolean),
        special_conditions: editing.special_conditions || '',
        is_active: editing.is_active !== false,
      };
      const url = editing.id
        ? `${API_BASE_URL}/crm/subscriptions/plans/${editing.id}`
        : `${API_BASE_URL}/crm/subscriptions/plans`;
      const res = await fetch(url, {
        method: editing.id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error || 'Erro ao salvar plano');
      setEditing(null);
      if (onSaved) onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleArchive = async (plan) => {
    try {
      await fetch(`${API_BASE_URL}/crm/subscriptions/plans/${plan.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ is_active: !plan.is_active }),
      });
      if (onSaved) onSaved();
    } catch (_) {}
  };

  const cardBg = isDark ? 'bg-[#15182F] border-[#292D49]' : 'bg-white border-slate-200';
  const inputBg = isDark ? 'bg-[#080914] border-[#292D49] text-white' : 'bg-slate-50 border-slate-200 text-slate-900';

  return (
    <div className="fixed inset-0 z-50 h-screen w-screen bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className={`w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border p-6 space-y-5 ${cardBg}`}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#FFB900]/15 border border-[#FFB900]/30 flex items-center justify-center">
              <Crown className="w-4 h-4 text-[#FFB900]" />
            </div>
            <div>
              <h2 className="text-base font-black">Planos de Manutenção</h2>
              <p className="text-xs text-[#A0A7C0]">Configure planos comerciais e periodicidades padrão</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {!editing && (
              <button
                type="button"
                onClick={startNew}
                className="px-3 py-1.5 rounded-xl text-xs font-black bg-[#FFB900] text-[#080914] hover:brightness-110 flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Novo Plano
              </button>
            )}
            <button type="button" onClick={onClose} className="p-1.5 rounded-xl hover:bg-slate-800 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-[#F04455]/15 border border-[#F04455]/30 text-[#F04455] text-xs font-bold">
            {error}
          </div>
        )}

        {editing ? (
          <form onSubmit={handleSave} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold block mb-1">Nome do Plano *</label>
                <input
                  required
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                  placeholder="Ex.: Premium"
                />
              </div>
              <div>
                <label className="font-bold block mb-1">Preço Sugerido (R$)</label>
                <input
                  type="number"
                  step="0.01"
                  value={editing.suggested_price}
                  onChange={(e) => setEditing({ ...editing, suggested_price: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                />
              </div>
              <div>
                <label className="font-bold block mb-1">Ciclo de Cobrança</label>
                <select
                  value={editing.billing_cycle}
                  onChange={(e) => setEditing({ ...editing, billing_cycle: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                >
                  <option value="mensal">Mensal</option>
                  <option value="bimestral">Bimestral</option>
                  <option value="trimestral">Trimestral</option>
                  <option value="anual">Anual</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-bold block mb-1">Visitas (dias)</label>
                  <input
                    type="number"
                    min="1"
                    value={editing.visit_frequency_days}
                    onChange={(e) => setEditing({ ...editing, visit_frequency_days: e.target.value })}
                    className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1">Máx. Equip.</label>
                  <input
                    type="number"
                    min="1"
                    value={editing.max_equipments || ''}
                    onChange={(e) => setEditing({ ...editing, max_equipments: e.target.value })}
                    placeholder="Ilimitado"
                    className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="font-bold block mb-1">Descrição</label>
              <input
                value={editing.description}
                onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="font-bold block mb-1">Serviços Incluídos (1 por linha)</label>
                <textarea
                  rows={4}
                  value={editing.includedText}
                  onChange={(e) => setEditing({ ...editing, includedText: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                />
              </div>
              <div>
                <label className="font-bold block mb-1">Serviços Não Incluídos (1 por linha)</label>
                <textarea
                  rows={4}
                  value={editing.excludedText}
                  onChange={(e) => setEditing({ ...editing, excludedText: e.target.value })}
                  className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
                />
              </div>
            </div>

            <div>
              <label className="font-bold block mb-1">Condições Especiais</label>
              <input
                value={editing.special_conditions || ''}
                onChange={(e) => setEditing({ ...editing, special_conditions: e.target.value })}
                className={`w-full px-3 py-2 rounded-xl border ${inputBg}`}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 rounded-xl border border-[#292D49] cursor-pointer">
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-xl font-black bg-[#FFB900] text-[#080914] cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Salvando...' : 'Salvar Plano'}
              </button>
            </div>
          </form>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {plans.map((p) => (
              <div key={p.id} className={`rounded-2xl border p-4 space-y-2 ${isDark ? 'bg-[#1B1F39] border-[#292D49]' : 'bg-slate-50 border-slate-200'}`}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-black text-sm">{p.name}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${p.is_active ? 'bg-[#00D69A]/15 text-[#00D69A]' : 'bg-slate-500/20 text-slate-400'}`}>
                        {p.is_active ? 'Ativo' : 'Arquivado'}
                      </span>
                    </div>
                    <div className="text-xs text-[#FFB900] font-black mt-0.5">
                      R$ {Number(p.suggested_price || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} / {p.billing_cycle}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => startEdit(p)} className="p-1.5 rounded-lg hover:bg-slate-800 cursor-pointer" title="Editar plano">
                      <Edit2 className="w-3.5 h-3.5 text-[#168BFF]" />
                    </button>
                    <button type="button" onClick={() => toggleArchive(p)} className="p-1.5 rounded-lg hover:bg-slate-800 cursor-pointer" title={p.is_active ? 'Arquivar' : 'Reativar'}>
                      <Archive className="w-3.5 h-3.5 text-[#A0A7C0]" />
                    </button>
                  </div>
                </div>
                {p.description && <p className="text-[11px] text-[#A0A7C0]">{p.description}</p>}
                <div className="text-[11px] text-[#A0A7C0]">
                  Visitas a cada <strong>{p.visit_frequency_days} dias</strong> · Limite: <strong>{p.max_equipments || 'Ilimitado'}</strong> equip.
                </div>
                {Array.isArray(p.included_services) && p.included_services.length > 0 && (
                  <ul className="space-y-0.5 text-[11px] pt-1">
                    {p.included_services.slice(0, 3).map((s, idx) => (
                      <li key={idx} className="flex items-center gap-1.5 text-[#00D69A]">
                        <CheckCircle2 className="w-3 h-3 shrink-0" />
                        <span className={isDark ? 'text-slate-200' : 'text-slate-700'}>{s}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
