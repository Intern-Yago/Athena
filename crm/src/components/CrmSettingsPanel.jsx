import React, { useEffect, useState } from 'react';
import { Plus, Trash2, RotateCcw, Save } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const offersToText = (ofertas = []) => ofertas.map((o) => `${o.nome}: ${(o.palavras || []).join(', ')}`).join('\n');
const textToOffers = (txt) => String(txt || '').split('\n').map((line) => {
  const [nome, words = ''] = line.split(':');
  const n = String(nome || '').trim();
  if (!n) return null;
  const palavras = words.split(',').map((w) => w.trim()).filter(Boolean);
  return { nome: n, palavras: palavras.length ? palavras : [n.toLowerCase()] };
}).filter(Boolean);

/**
 * Configurações do CRM (admin/gestor): limites da Reconecta, quem assume os estratégicos,
 * avisos e regras de venda cruzada. Tudo pelo painel, sem variável de ambiente.
 */
export default function CrmSettingsPanel({ isDark, cardBg, muted, onSaved }) {
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  const [form, setForm] = useState(null);
  const [rules, setRules] = useState([]);
  const [team, setTeam] = useState([]);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState(null);

  const applySettings = (s) => {
    setForm({
      reconecta_cap_nathalia: s.reconecta_cap_nathalia,
      reconecta_cap_gestora: s.reconecta_cap_gestora,
      reconecta_gestora_email: s.reconecta_gestora_email || '',
      notify_due_today: s.notify_due_today,
      notify_overdue: s.notify_overdue,
      notify_transfer: s.notify_transfer,
    });
    setRules((s.cross_sell_rules || []).map((r) => ({ base: r.base, palavras: (r.palavras || []).join(', '), ofertas: offersToText(r.ofertas) })));
  };

  useEffect(() => {
    Promise.all([
      fetch(`${API_BASE_URL}/crm/settings`, { headers: getAuthHeaders() }).then((r) => r.json()),
      fetch(`${API_BASE_URL}/crm/team`, { headers: getAuthHeaders() }).then((r) => r.json()).catch(() => ({})),
    ]).then(([s, t]) => {
      if (s.success) applySettings(s.data);
      if (t?.success && Array.isArray(t.data)) setTeam(t.data.filter((u) => u.email));
    }).catch(() => setMsg({ type: 'error', text: 'Não foi possível carregar as configurações.' }));
  }, [API_BASE_URL, getAuthHeaders]);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    const gestora = team.find((u) => u.email.toLowerCase() === form.reconecta_gestora_email.toLowerCase());
    const body = {
      ...form,
      reconecta_gestora_name: gestora?.name || '',
      cross_sell_rules: rules.map((r) => ({
        base: r.base,
        palavras: r.palavras.split(',').map((w) => w.trim()).filter(Boolean),
        ofertas: textToOffers(r.ofertas),
      })),
    };
    try {
      const res = await fetch(`${API_BASE_URL}/crm/settings`, { method: 'PUT', headers: getAuthHeaders(), body: JSON.stringify(body) });
      const j = await res.json();
      if (!j.success) throw new Error(j.error);
      applySettings(j.data);
      setMsg({ type: 'ok', text: 'Configurações salvas. Valem a partir da próxima geração da fila.' });
      onSaved?.();
    } catch (err) {
      setMsg({ type: 'error', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const resetRules = async () => {
    const res = await fetch(`${API_BASE_URL}/crm/settings/cross_sell_rules`, { method: 'DELETE', headers: getAuthHeaders() });
    const j = await res.json().catch(() => ({}));
    if (j.success) { applySettings(j.data); setMsg({ type: 'ok', text: 'Regras de venda cruzada voltaram ao padrão do Plano Diretor.' }); }
  };

  if (!form) return <p className={`text-sm ${muted}`}>Carregando configurações…</p>;

  const input = `w-full px-3 py-2 rounded-xl text-xs border ${cardBg}`;
  const setF = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const setRule = (i, k, v) => setRules((rs) => rs.map((r, idx) => (idx === i ? { ...r, [k]: v } : r)));

  return (
    <form onSubmit={save} className="space-y-5 max-w-3xl">
      <section className={`p-5 rounded-2xl border space-y-4 ${cardBg}`}>
        <div>
          <h2 className="text-sm font-black">Operação Reconecta</h2>
          <p className={`text-xs mt-1 ${muted}`}>Abordagens novas por dia útil. Clientes Curva A (estratégicos) vão para quem você escolher abaixo; os demais, para a Nathalia.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="space-y-1 block">
            <span className="text-xs font-bold block">Nathalia, por dia</span>
            <input type="number" min="0" max="50" required value={form.reconecta_cap_nathalia}
              onChange={(e) => setF('reconecta_cap_nathalia', e.target.value)} className={input} />
          </label>
          <label className="space-y-1 block">
            <span className="text-xs font-bold block">Estratégicos, por dia</span>
            <input type="number" min="0" max="50" required value={form.reconecta_cap_gestora}
              onChange={(e) => setF('reconecta_cap_gestora', e.target.value)} className={input} />
          </label>
          <label className="space-y-1 block">
            <span className="text-xs font-bold block">Quem assume os estratégicos</span>
            <select value={form.reconecta_gestora_email} onChange={(e) => setF('reconecta_gestora_email', e.target.value)} className={input}>
              <option value="">Gestora comercial (automático)</option>
              {team.map((u) => <option key={u.email} value={u.email.toLowerCase()}>{u.name || u.email}</option>)}
            </select>
          </label>
        </div>
        <p className={`text-xs ${muted}`}>Use 0 para pausar uma das filas. Qualquer tarefa pode ser reatribuída depois na própria Central.</p>
      </section>

      <section className={`p-5 rounded-2xl border space-y-3 ${cardBg}`}>
        <h2 className="text-sm font-black">Avisos no sino</h2>
        {[
          ['notify_due_today', 'Tarefas que vencem hoje (um resumo por dia)'],
          ['notify_overdue', 'Tarefas atrasadas (um resumo por dia)'],
          ['notify_transfer', 'Tarefa ou oportunidade passada para a pessoa'],
        ].map(([k, label]) => (
          <label key={k} className="flex items-center gap-2 text-xs cursor-pointer">
            <input type="checkbox" checked={Boolean(form[k])} onChange={(e) => setF(k, e.target.checked)} className="accent-amber-500" />
            {label}
          </label>
        ))}
      </section>

      <section className={`p-5 rounded-2xl border space-y-4 ${cardBg}`}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-black">Venda cruzada pelo parque</h2>
            <p className={`text-xs mt-1 ${muted}`}>
              Quem comprou (ou tem cadastrado) o equipamento recebe a sugestão dos complementos que ainda não comprou.
              Palavras: como o item aparece no nome do produto, separadas por vírgula.
            </p>
          </div>
          <button type="button" onClick={resetRules} className={`shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold border ${cardBg} flex items-center gap-1.5 cursor-pointer`}>
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> Padrão
          </button>
        </div>
        {rules.map((r, i) => (
          <div key={i} className={`p-3 rounded-xl border space-y-2 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="space-y-1 block">
                <span className="text-xs font-bold block">Equipamento que o cliente tem</span>
                <input value={r.base} onChange={(e) => setRule(i, 'base', e.target.value)} className={input} />
              </label>
              <label className="space-y-1 block">
                <span className="text-xs font-bold block">Palavras para reconhecer</span>
                <input value={r.palavras} onChange={(e) => setRule(i, 'palavras', e.target.value)} className={input} />
              </label>
            </div>
            <label className="space-y-1 block">
              <span className="text-xs font-bold block">Sugerir (um por linha, no formato Nome: palavras)</span>
              <textarea rows={Math.max(2, r.ofertas.split('\n').length)} value={r.ofertas}
                onChange={(e) => setRule(i, 'ofertas', e.target.value)} className={`${input} font-mono`} />
            </label>
            <button type="button" onClick={() => setRules((rs) => rs.filter((_, idx) => idx !== i))}
              className="text-xs font-bold text-rose-400 hover:text-rose-300 flex items-center gap-1 cursor-pointer">
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /> Remover regra
            </button>
          </div>
        ))}
        <button type="button" onClick={() => setRules((rs) => [...rs, { base: '', palavras: '', ofertas: '' }])}
          className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${cardBg} flex items-center gap-1.5 cursor-pointer`}>
          <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Nova regra
        </button>
      </section>

      <div className="flex items-center gap-3">
        <button type="submit" disabled={saving}
          className="px-4 py-2 rounded-xl text-xs font-black bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-60 flex items-center gap-1.5 cursor-pointer">
          <Save className="w-3.5 h-3.5" aria-hidden="true" /> {saving ? 'Salvando…' : 'Salvar configurações'}
        </button>
        {msg && <span role="status" className={`text-xs ${msg.type === 'error' ? 'text-rose-400' : 'text-emerald-400'}`}>{msg.text}</span>}
      </div>
    </form>
  );
}
