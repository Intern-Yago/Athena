import React, { useState, useEffect, useCallback } from 'react';
import {
  CheckCircle2, Clock, AlertTriangle, Sparkles, MessageSquare,
  Copy, ArrowRightLeft, RefreshCw, BookOpen, Send, Calendar
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

export default function TasksCenterView() {
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  const { isDark } = useTheme();

  const [activeTab, setActiveTab] = useState('tasks'); // 'tasks' | 'scripts' | 'handoffs'
  const [summary, setSummary] = useState({ pendentes: 0, atrasadas: 0, p0Abertas: 0, concluidasHoje: 0 });
  const [tasks, setTasks] = useState([]);
  const [scripts, setScripts] = useState([]);
  const [handoffs, setHandoffs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [runningJob, setRunningJob] = useState(null);
  const [banner, setBanner] = useState(null);

  const [statusFilter, setStatusFilter] = useState('pendente');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');

  const [handoffTask, setHandoffTask] = useState(null);
  const [handoffFunnel, setHandoffFunnel] = useState('comercial_dist');
  const [handoffProduct, setHandoffProduct] = useState('');
  const [handoffNotes, setHandoffNotes] = useState('');

  const showBanner = (msg, type = 'success') => {
    setBanner({ msg, type });
    setTimeout(() => setBanner(null), 5000);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.append('status', statusFilter);
      if (priorityFilter !== 'all') params.append('priority', priorityFilter);
      if (categoryFilter !== 'all') params.append('category', categoryFilter);

      const [sumRes, tskRes, scrRes, hndRes] = await Promise.all([
        fetch(`${API_BASE_URL}/crm/tasks/summary`, { headers: getAuthHeaders() }),
        fetch(`${API_BASE_URL}/crm/tasks?${params.toString()}`, { headers: getAuthHeaders() }),
        fetch(`${API_BASE_URL}/crm/scripts`, { headers: getAuthHeaders() }),
        fetch(`${API_BASE_URL}/crm/handoffs`, { headers: getAuthHeaders() }),
      ]);
      const [sumJ, tskJ, scrJ, hndJ] = await Promise.all([sumRes.json(), tskRes.json(), scrRes.json(), hndRes.json()]);
      if (sumJ.success) setSummary(sumJ.data);
      if (tskJ.success) setTasks(tskJ.data || []);
      if (scrJ.success) setScripts(scrJ.data || []);
      if (hndJ.success) setHandoffs(hndJ.data || []);
    } catch (err) {
      showBanner('Erro ao carregar Central de Tarefas: ' + err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [API_BASE_URL, getAuthHeaders, statusFilter, priorityFilter, categoryFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleGenerate = async (endpoint, label) => {
    setRunningJob(endpoint);
    try {
      const res = await fetch(`${API_BASE_URL}/crm/tasks/${endpoint}`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'Falha ao gerar fila');
      showBanner(`${label}: ${json.data?.created || 0} nova(s) tarefa(s) gerada(s).`);
      await loadAll();
    } catch (err) {
      showBanner(err.message, 'error');
    } finally {
      setRunningJob(null);
    }
  };

  const handleCompleteTask = async (task) => {
    try {
      const res = await fetch(`${API_BASE_URL}/crm/tasks/${task.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ status: 'concluida', outcome: 'Contato realizado via Central de Tarefas' }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error);
      showBanner('Tarefa concluída!');
      await loadAll();
    } catch (err) {
      showBanner(err.message, 'error');
    }
  };

  const handlePostponeTask = async (task, days = 3) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    const due_date = d.toISOString().slice(0, 10);
    try {
      const res = await fetch(`${API_BASE_URL}/crm/tasks/${task.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ due_date, outcome: `Adiada +${days} dias` }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error);
      showBanner(`Tarefa adiada para ${due_date}.`);
      await loadAll();
    } catch (err) {
      showBanner(err.message, 'error');
    }
  };

  const handleSubmitHandoff = async (e) => {
    e.preventDefault();
    if (!handoffTask || !handoffProduct.trim()) return;
    try {
      const res = await fetch(`${API_BASE_URL}/crm/handoffs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({
          customer_id: handoffTask.customer_id,
          task_id: handoffTask.id,
          funnel_slug: handoffFunnel,
          desired_product: handoffProduct.trim(),
          priority: handoffTask.priority || 'P1',
          next_action: handoffNotes.trim(),
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.error);
      showBanner('Handoff enviado para o funil de destino!');
      setHandoffTask(null);
      setHandoffProduct('');
      setHandoffNotes('');
      await loadAll();
    } catch (err) {
      showBanner(err.message, 'error');
    }
  };

  const openWhatsApp = (phone, text) => {
    const digits = String(phone || '').replace(/\D/g, '');
    const full = digits.startsWith('55') ? digits : `55${digits}`;
    window.open(`https://wa.me/${full}?text=${encodeURIComponent(text || '')}`, '_blank', 'noopener,noreferrer');
  };

  const cardBg = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight flex items-center gap-2">
            <CheckCircle2 className="w-6 h-6 text-amber-500" />
            Central de Tarefas &amp; Pós-Venda
          </h1>
          <p className={`text-xs ${muted}`}>
            Régua 24h–365d · Operação Reconecta (P0–P2) · 19 Roteiros Prontos · Handoff 3 Funis
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={Boolean(runningJob)}
            onClick={() => handleGenerate('generate-regua', 'Régua 24h–365d')}
            className="px-3 py-2 rounded-xl text-xs font-bold bg-sky-500/15 text-sky-400 border border-sky-500/30 hover:bg-sky-500/25 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Calendar className="w-3.5 h-3.5" />
            {runningJob === 'generate-regua' ? 'Gerando...' : 'Gerar Régua 24h–365d'}
          </button>
          <button
            type="button"
            disabled={Boolean(runningJob)}
            onClick={() => handleGenerate('generate-reconecta', 'Operação Reconecta')}
            className="px-3 py-2 rounded-xl text-xs font-bold bg-amber-500 text-slate-950 hover:bg-amber-400 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {runningJob === 'generate-reconecta' ? 'Gerando...' : 'Gerar Fila Reconecta'}
          </button>
          <button
            type="button"
            onClick={loadAll}
            className={`p-2 rounded-xl border ${cardBg} hover:border-amber-500/40 cursor-pointer`}
            title="Atualizar"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {banner && (
        <div className={`px-4 py-2.5 rounded-xl text-xs font-bold border ${
          banner.type === 'error'
            ? 'bg-rose-500/10 border-rose-500/30 text-rose-400'
            : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
        }`}>
          {banner.msg}
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className={`p-4 rounded-2xl border ${cardBg}`}>
          <p className={`text-[11px] font-bold uppercase ${muted}`}>Pendentes</p>
          <p className="text-2xl font-black mt-1">{summary.pendentes}</p>
        </div>
        <div className={`p-4 rounded-2xl border ${cardBg}`}>
          <p className="text-[11px] font-bold uppercase text-rose-400 flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5" /> P0 Críticas
          </p>
          <p className="text-2xl font-black text-rose-400 mt-1">{summary.p0Abertas}</p>
        </div>
        <div className={`p-4 rounded-2xl border ${cardBg}`}>
          <p className="text-[11px] font-bold uppercase text-amber-400 flex items-center gap-1">
            <Clock className="w-3.5 h-3.5" /> Atrasadas
          </p>
          <p className="text-2xl font-black text-amber-400 mt-1">{summary.atrasadas}</p>
        </div>
        <div className={`p-4 rounded-2xl border ${cardBg}`}>
          <p className="text-[11px] font-bold uppercase text-emerald-400">Concluídas Hoje</p>
          <p className="text-2xl font-black text-emerald-400 mt-1">{summary.concluidasHoje}</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-800/60 pb-2">
        {[
          { id: 'tasks', label: `Fila de Tarefas (${tasks.length})` },
          { id: 'scripts', label: `19 Roteiros Prontos (${scripts.length})` },
          { id: 'handoffs', label: `Handoffs / 3 Funis (${handoffs.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition ${
              activeTab === tab.id
                ? 'bg-amber-500 text-slate-950'
                : isDark ? 'text-slate-400 hover:bg-slate-800' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB: TASKS */}
      {activeTab === 'tasks' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${cardBg}`}
            >
              <option value="pendente">Pendentes</option>
              <option value="concluida">Concluídas</option>
              <option value="all">Todos os status</option>
            </select>
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${cardBg}`}
            >
              <option value="all">Todas prioridades</option>
              <option value="P0">P0 (Crítico)</option>
              <option value="P1">P1 (Alto)</option>
              <option value="P2">P2 (Médio)</option>
              <option value="P3">P3</option>
            </select>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${cardBg}`}
            >
              <option value="all">Todas origens de tarefa</option>
              <option value="reconecta">Operação Reconecta</option>
              <option value="regua">Régua 24h–365d</option>
            </select>
          </div>

          {tasks.length === 0 ? (
            <div className={`p-8 rounded-2xl border text-center ${cardBg}`}>
              <p className={`text-sm font-bold ${muted}`}>
                Nenhuma tarefa neste filtro. Clique em <strong>Gerar Fila Reconecta</strong> ou <strong>Gerar Régua 24h–365d</strong> acima.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {tasks.map((t) => (
                <div key={t.id} className={`p-4 rounded-2xl border space-y-3 ${cardBg}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-black ${
                          t.priority === 'P0' ? 'bg-rose-500/20 text-rose-400'
                            : t.priority === 'P1' ? 'bg-amber-500/20 text-amber-400'
                            : 'bg-sky-500/20 text-sky-400'
                        }`}>
                          {t.priority}
                        </span>
                        {t.abc_class && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-indigo-500/15 text-indigo-400">
                            Curva {t.abc_class}
                          </span>
                        )}
                        <span className={`text-[10px] font-bold ${muted}`}>
                          Venc.: {String(t.due_date || '').slice(0, 10)}
                        </span>
                      </div>
                      <h3 className="font-bold text-sm mt-1 truncate">{t.title}</h3>
                      <p className={`text-xs ${muted}`}>
                        {t.customer_phone || 'Sem telefone'} {t.customer_city ? `· ${t.customer_city}/${t.customer_state || ''}` : ''}
                      </p>
                    </div>
                  </div>

                  {t.rendered_script && (
                    <div className={`p-3 rounded-xl text-xs leading-relaxed border ${
                      isDark ? 'bg-slate-950 border-slate-800 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'
                    }`}>
                      {t.rendered_script}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {t.rendered_script && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(t.rendered_script);
                          showBanner('Roteiro copiado!');
                        }}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-slate-800 text-slate-200 hover:bg-slate-700 flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" /> Copiar
                      </button>
                    )}
                    {t.customer_phone && (
                      <button
                        type="button"
                        onClick={() => openWhatsApp(t.customer_phone, t.rendered_script)}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 flex items-center gap-1 cursor-pointer"
                      >
                        <MessageSquare className="w-3 h-3" /> WhatsApp
                      </button>
                    )}
                    {t.status !== 'concluida' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleCompleteTask(t)}
                          className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-amber-500 text-slate-950 hover:bg-amber-400 flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3 h-3" /> Concluir
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePostponeTask(t, 3)}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border ${cardBg} hover:border-amber-500/40 cursor-pointer`}
                        >
                          +3d
                        </button>
                        <button
                          type="button"
                          onClick={() => setHandoffTask(t)}
                          className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-violet-500/20 text-violet-400 hover:bg-violet-500/30 flex items-center gap-1 cursor-pointer"
                        >
                          <ArrowRightLeft className="w-3 h-3" /> Handoff
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: 19 SCRIPTS */}
      {activeTab === 'scripts' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {scripts.map((s) => (
            <div key={s.id} className={`p-4 rounded-2xl border space-y-2 ${cardBg}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-amber-500/15 text-amber-400">
                  {s.category}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(s.body);
                    showBanner(`Roteiro "${s.title}" copiado!`);
                  }}
                  className="text-[11px] font-bold text-sky-400 hover:underline flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3 h-3" /> Copiar
                </button>
              </div>
              <h3 className="font-bold text-sm flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                {s.title}
              </h3>
              <p className={`text-xs leading-relaxed ${muted}`}>{s.body}</p>
            </div>
          ))}
        </div>
      )}

      {/* TAB: HANDOFFS */}
      {activeTab === 'handoffs' && (
        <div className="space-y-2">
          {handoffs.length === 0 ? (
            <div className={`p-8 rounded-2xl border text-center ${cardBg}`}>
              <p className={`text-sm ${muted}`}>Nenhum handoff aberto ainda.</p>
            </div>
          ) : (
            handoffs.map((h) => (
              <div key={h.id} className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${cardBg}`}>
                <div>
                  <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase bg-violet-500/20 text-violet-400">
                    {h.funnel_slug}
                  </span>
                  <h3 className="font-bold text-sm mt-1">{h.customer_name} — {h.desired_product}</h3>
                  {h.next_action && <p className={`text-xs ${muted}`}>{h.next_action}</p>}
                </div>
                <span className="text-xs font-bold text-emerald-400 uppercase">{h.status}</span>
              </div>
            ))
          )}
        </div>
      )}

      {/* Modal Handoff */}
      {handoffTask && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form onSubmit={handleSubmitHandoff} className={`w-full max-w-md p-5 rounded-2xl border space-y-4 ${cardBg}`}>
            <h2 className="text-base font-black flex items-center gap-2">
              <ArrowRightLeft className="w-5 h-5 text-violet-400" />
              Handoff — {handoffTask.customer_name}
            </h2>
            <div className="space-y-1">
              <label className="text-xs font-bold block">Funil de Destino</label>
              <select
                value={handoffFunnel}
                onChange={(e) => setHandoffFunnel(e.target.value)}
                className={`w-full px-3 py-2 rounded-xl text-xs border ${cardBg}`}
              >
                <option value="comercial_dist">Comercial Distribuidora (Sigma / Químicos)</option>
                <option value="comercial_rep">Comercial Representação (Equipamentos)</option>
                <option value="assistencia">Assistência Técnica / Manutenção</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-bold block">Produto / Demanda Identificada *</label>
              <input
                required
                value={handoffProduct}
                onChange={(e) => setHandoffProduct(e.target.value)}
                placeholder="Ex.: Scanner EAATA 90 / Reposição Químicos Sigma"
                className={`w-full px-3 py-2 rounded-xl text-xs border ${cardBg}`}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-bold block">Observação para o Consultor / Técnico</label>
              <textarea
                rows={3}
                value={handoffNotes}
                onChange={(e) => setHandoffNotes(e.target.value)}
                placeholder="Contexto do contato, urgência, melhor horário..."
                className={`w-full px-3 py-2 rounded-xl text-xs border ${cardBg}`}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setHandoffTask(null)}
                className={`px-3 py-2 rounded-xl text-xs font-bold border ${cardBg} cursor-pointer`}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl text-xs font-black bg-violet-500 text-white hover:bg-violet-400 flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" /> Enviar Handoff
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
