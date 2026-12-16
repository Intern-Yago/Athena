import React, { useState, useEffect } from 'react';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import CommercialPanel from './CommercialPanel';
import {
  Layers, MapPin, Users, CheckCircle2,
  Calendar, Crown, Bot
} from 'lucide-react';
import { screenAccess } from '../utils/screenAccess';

const BRL = (v) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

const ORIGIN_LABELS = {
  google_ads: 'Google Ads',
  site_organico: 'Site / Google Orgânico',
  meta_ads: 'Meta Ads',
  instagram_organico: 'Instagram Orgânico',
  whatsapp_status: 'Status do WhatsApp',
  indicacao: 'Indicação',
  equipe_externa: 'Equipe Externa',
  base_historica: 'Base Histórica',
  em_analise: 'Em análise',
};

export default function HomeDashboard({
  funnels = [],
  leads = [],
  onNavigate,
  crmPermissions = {},
  userRole = '',
}) {
  const { isDark } = useTheme();
  const { API_BASE_URL, getAuthHeaders, user } = useAuth();
  const [overview, setOverview] = useState(null);
  const [pendingTasksPreview, setPendingTasksPreview] = useState([]);
  const [crossSell, setCrossSell] = useState(null);
  const [period, setPeriod] = useState('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [modality, setModality] = useState('');
  const [supplier, setSupplier] = useState('');
  const [owner, setOwner] = useState('');
  const [team, setTeam] = useState([]);

  const r = String(userRole || user?.role || crmPermissions?.role || '').toLowerCase();
  const isAdmin = r === 'admin' || r === 'gestor';
  const isTech = r === 'tecnico';
  const isAdminFin = r === 'administrativo' || r === 'financeiro';

  const canSeeAssinaturas = Boolean(
    (crmPermissions?.canAccessFinancial ?? !isTech) ||
    (crmPermissions?.canAccessTechnical ?? !isAdminFin) ||
    (crmPermissions?.canManageContracts ?? !isTech)
  );
  const canSeeAgenda = typeof crmPermissions?.canScheduleVisits === 'boolean'
    ? crmPermissions.canScheduleVisits
    : (!isAdminFin || isAdmin);
  const canSeeAI = typeof crmPermissions?.canAccessAI === 'boolean' ? crmPermissions.canAccessAI : isAdmin;

  // Período dos indicadores (Plano Diretor, seção 10)
  const range = (() => {
    const iso = (d) => d.toISOString().slice(0, 10);
    const now = new Date();
    if (period === 'month') return { from: iso(new Date(now.getFullYear(), now.getMonth(), 1)), to: iso(now) };
    if (period === '30' || period === '90') return { from: iso(new Date(Date.now() - Number(period) * 86400000)), to: iso(now) };
    if (period === 'year') return { from: `${now.getFullYear()}-01-01`, to: iso(now) };
    if (period === 'custom') return { from: customFrom, to: customTo };
    return { from: '', to: '' };
  })();

  useEffect(() => {
    const q = new URLSearchParams();
    if (range.from) q.set('from', range.from);
    if (range.to) q.set('to', range.to);
    if (modality) q.set('modality', modality);
    if (supplier) q.set('supplier', supplier);
    if (owner) q.set('owner', owner);
    fetch(`${API_BASE_URL}/crm/dashboard/overview?${q.toString()}`, { headers: getAuthHeaders() })
      .then((res) => res.json())
      .then((j) => {
        if (j.success && j.data) setOverview(j.data);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [API_BASE_URL, getAuthHeaders, range.from, range.to, modality, supplier, owner]);

  useEffect(() => {
    if (!isAdmin) return;
    fetch(`${API_BASE_URL}/crm/cross-sell?limit=6`, { headers: getAuthHeaders() })
      .then((res) => res.json())
      .then((j) => { if (j.success) setCrossSell(j.data); })
      .catch(() => {});
    fetch(`${API_BASE_URL}/crm/team`, { headers: getAuthHeaders() })
      .then((res) => res.json())
      .then((j) => { if (j.success && Array.isArray(j.data)) setTeam(j.data.filter((u) => u.email)); })
      .catch(() => {});
  }, [API_BASE_URL, getAuthHeaders, isAdmin]);

  useEffect(() => {
    fetch(`${API_BASE_URL}/crm/tasks?status=fila_ativa&limit=6`, { headers: getAuthHeaders() })
      .then((res) => res.json())
      .then((j) => {
        if (j.success && Array.isArray(j.data)) setPendingTasksPreview([...j.data].sort((a, b) => String(a.due_date || '9999').localeCompare(String(b.due_date || '9999'))));
      })
      .catch(() => {});
  }, [API_BASE_URL, getAuthHeaders]);

  const ts = overview?.taskSummary || { pendentes: 0, atrasadas: 0, p0Abertas: 0, concluidasHoje: 0, concluidasTotal: 0 };
  const totalTasksForBar = Math.max(1, ts.pendentes + ts.concluidasTotal);
  const completionPct = Math.round((ts.concluidasTotal / totalTasksForBar) * 100);

  const abcList = overview?.abcBreakdown || [];
  const maxAbcRev = Math.max(1, ...abcList.map((a) => a.revenue || 0));

  const originList = overview?.originBreakdown || [];
  const maxOrigin = Math.max(1, ...originList.map((o) => o.count || 0));

  const teamList = overview?.teamTasks || [];

  const surface = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const divider = isDark ? 'divide-slate-800' : 'divide-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  const openCustomersWithFilter = (preset = {}) => {
    try {
      sessionStorage.setItem('athena_crm_customers_preset', JSON.stringify(preset));
    } catch (_) {}
    onNavigate('/clientes');
  };

  const openTasksWithFilter = (preset = {}) => {
    try {
      sessionStorage.setItem('athena_crm_tasks_preset', JSON.stringify(preset));
    } catch (_) {}
    onNavigate('/tarefas');
  };

  const quickModules = [
    { id: 'tarefas', route: '/tarefas', title: 'Central de tarefas', desc: `${ts.pendentes} pendentes`, icon: CheckCircle2, show: true },
    { id: 'clientes', route: '/clientes', title: 'Clientes e oficinas', desc: 'Carteira, curva ABC e compras', icon: Users, show: true },
    { id: 'funil', route: '/funis', title: 'Funis de vendas', desc: `${funnels.length} funis, ${leads.length} negócios`, icon: Layers, show: screenAccess({ role: r }, crmPermissions).funnels },
    { id: 'assinaturas', route: '/assinaturas', title: 'Assinaturas', desc: 'Contratos e visitas preventivas', icon: Crown, show: canSeeAssinaturas },
    { id: 'agenda', route: '/agenda', title: 'Agenda', desc: 'Visitas técnicas e demonstrações', icon: Calendar, show: screenAccess({ role: r }, crmPermissions).agenda },
    { id: 'radar', route: '/radar', title: 'Radar DF', desc: 'Prospecção de oficinas no DF', icon: MapPin, show: screenAccess({ role: r }, crmPermissions).radar },
    { id: 'agentes', route: '/agentes', title: 'Agentes IA', desc: 'Análise de atendimento Kommo', icon: Bot, show: canSeeAI },
  ].filter((m) => m.show);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="px-6 py-6 max-w-[1440px] mx-auto space-y-8 pb-14">
        {/* Cabeçalho limpo sem decoração */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b pb-5 border-[#222732]/60">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              {isAdmin ? 'Visão geral' : `Olá, ${user?.name || 'equipe'}`}
            </h1>
            <p className={`text-sm mt-1 ${muted}`}>
              {isAdmin
                ? 'Faturamento consolidado, risco de carteira, atendimento e operação da equipe.'
                : 'Acompanhamento das suas tarefas e acessos operacionais.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/tarefas')}
            className="px-4 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-slate-950 hover:bg-amber-400 transition cursor-pointer self-start sm:self-auto"
          >
            Abrir central de tarefas
          </button>
        </div>

        {/* Filtros dos indicadores (Admin) */}
        {isAdmin && (
          <section className="space-y-2" aria-label="Filtros dos indicadores">
            <div className="flex flex-wrap items-center gap-2">
              {[
                ['all', 'Todo o histórico'], ['month', 'Este mês'], ['30', '30 dias'], ['90', '90 dias'], ['year', 'Este ano'], ['custom', 'Personalizado'],
              ].map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setPeriod(k)}
                  aria-pressed={period === k}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                    period === k ? 'bg-amber-500 border-amber-500 text-slate-950' : `${surface} ${muted} hover:text-amber-400`
                  }`}
                >
                  {label}
                </button>
              ))}
              {period === 'custom' && (
                <>
                  <input type="date" aria-label="De" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className={`px-2 py-1.5 rounded-lg text-xs border ${surface}`} />
                  <input type="date" aria-label="Até" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className={`px-2 py-1.5 rounded-lg text-xs border ${surface}`} />
                </>
              )}
              <select aria-label="Modalidade" value={modality} onChange={(e) => setModality(e.target.value)} className={`px-2 py-1.5 rounded-lg text-xs border ${surface}`}>
                <option value="">Distribuição + representação</option>
                <option value="distribuicao">Só distribuição</option>
                <option value="representacao">Só representação</option>
              </select>
              <select aria-label="Fornecedor" value={supplier} onChange={(e) => setSupplier(e.target.value)} className={`px-2 py-1.5 rounded-lg text-xs border ${surface}`}>
                <option value="">Todos os fornecedores</option>
                {(overview?.filterOptions?.suppliers || []).map((sp) => <option key={sp} value={sp}>{sp}</option>)}
              </select>
              <select aria-label="Responsável" value={owner} onChange={(e) => setOwner(e.target.value)} className={`px-2 py-1.5 rounded-lg text-xs border ${surface}`}>
                <option value="">Todos os responsáveis</option>
                <option value="admathenas2026@gmail.com">Nathália (Pós-Venda)</option>
                {team.filter((u) => u.email.toLowerCase() !== 'admathenas2026@gmail.com').map((u) => (
                  <option key={u.email} value={u.email.toLowerCase()}>{u.name || u.email}</option>
                ))}
              </select>
            </div>
            <p className={`text-xs ${muted}`}>
              Período, modalidade e fornecedor valem para vendas, conversão e reativação; o responsável, para conversão, demanda e execução. Recência, curva ABC e carteira em risco mostram a situação atual.
              {overview?.updatedAt && ` Atualizado às ${new Date(overview.updatedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.`}
            </p>
          </section>
        )}

        {/* Painel comercial: inteligência, alertas, minha rotina e funil do mês */}
        <CommercialPanel
          owner={owner}
          periodFrom={range.from}
          periodTo={range.to}
          isAdmin={isAdmin}
          showCommercial={!isTech}
          team={team}
          onOpenTasks={openTasksWithFilter}
          onOpenCustomers={openCustomersWithFilter}
          onNavigate={onNavigate}
        />

        {/* Faixa Financeira Contínua (Admin) */}
        {isAdmin && overview?.financials && (
          <section className={`rounded-xl border overflow-hidden ${surface}`}>
            <div className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x ${divider}`}>
              <div className="p-5">
                <p className={`text-xs font-medium ${muted}`}>Volume comercial</p>
                <p className="text-2xl font-semibold tabular-nums mt-1.5">{BRL(overview.financials.totalVolume)}</p>
                <p className={`text-xs mt-1 tabular-nums ${muted}`}>
                  {overview.financials.totalOrders} pedidos, ticket médio {BRL(overview.financials.avgTicket)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => openCustomersWithFilter({ originFilter: 'distribuicao', sortBy: 'rfv_v_desc' })}
                className={`p-5 text-left transition cursor-pointer ${isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50'}`}
              >
                <p className={`text-xs font-medium ${muted}`}>Distribuição própria</p>
                <p className="text-2xl font-semibold tabular-nums mt-1.5">{BRL(overview.financials.distRevenue)}</p>
                <p className={`text-xs mt-1 tabular-nums ${muted}`}>
                  Recompra em {overview.financials.recurrentPct}% dos compradores
                </p>
              </button>
              <button
                type="button"
                onClick={() => openCustomersWithFilter({ originFilter: 'representacao', sortBy: 'rfv_v_desc' })}
                className={`p-5 text-left transition cursor-pointer ${isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50'}`}
              >
                <p className={`text-xs font-medium ${muted}`}>Representação (EAATA e Mahovi)</p>
                <p className="text-2xl font-semibold tabular-nums mt-1.5">{BRL(overview.financials.repVolume)}</p>
                <p className={`text-xs mt-1 tabular-nums ${muted}`}>
                  Comissão registrada {BRL(overview.financials.repCommission)}
                </p>
              </button>
              <button
                type="button"
                onClick={() => openCustomersWithFilter({ recencyFilter: '90+', sortBy: 'rfv_v_desc' })}
                className={`p-5 text-left transition cursor-pointer ${isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50'}`}
              >
                <p className="text-xs font-medium text-rose-400">Carteira em risco (Curva A e B &gt; 90 dias)</p>
                <p className="text-2xl font-semibold tabular-nums text-rose-400 mt-1.5">{BRL(overview.atRisk?.revenueAtRisk)}</p>
                <p className={`text-xs mt-1 tabular-nums ${muted}`}>
                  {overview.atRisk?.customersCount || 0} clientes sem compra recente
                </p>
              </button>
            </div>
          </section>
        )}

        {/* Operação: Tarefas + SLA + Assinaturas */}
        <section className={`rounded-xl border overflow-hidden ${surface}`}>
          <div className={`grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x ${divider}`}>
            <button type="button" onClick={() => openTasksWithFilter({ statusFilter: 'pendente' })} className={`p-5 text-left transition cursor-pointer ${isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50'}`}>
              <p className={`text-xs font-medium ${muted}`}>{isAdmin ? 'Tarefas pendentes' : 'Minhas pendentes'}</p>
              <p className="text-2xl font-semibold tabular-nums mt-1">{ts.pendentes}</p>
              {ts.aguardandoResposta > 0 && (
                <p className={`text-[11px] mt-0.5 ${muted}`}>+ {ts.aguardandoResposta} aguardando cliente</p>
              )}
            </button>
            <button type="button" onClick={() => openTasksWithFilter({ statusFilter: 'pendente', priorityFilter: 'P0' })} className={`p-5 text-left transition cursor-pointer ${isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50'}`}>
              <p className={`text-xs font-medium ${ts.p0Abertas > 0 ? 'text-rose-400' : muted}`}>Prioridade P0</p>
              <p className={`text-2xl font-semibold tabular-nums mt-1 ${ts.p0Abertas > 0 ? 'text-rose-400' : ''}`}>{ts.p0Abertas}</p>
            </button>
            <button type="button" onClick={() => openTasksWithFilter({ statusFilter: 'fila_ativa', dueFilter: 'atrasadas' })} className={`p-5 text-left transition cursor-pointer ${isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50'}`}>
              <p className={`text-xs font-medium ${ts.atrasadas > 0 ? 'text-amber-400' : muted}`}>Atrasadas</p>
              <p className={`text-2xl font-semibold tabular-nums mt-1 ${ts.atrasadas > 0 ? 'text-amber-400' : ''}`}>{ts.atrasadas}</p>
            </button>
            <button type="button" onClick={() => openTasksWithFilter({ statusFilter: 'concluida' })} className={`p-5 text-left transition cursor-pointer ${isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50'}`}>
              <p className={`text-xs font-medium ${muted}`}>Concluídas (hoje / total)</p>
              <p className="text-2xl font-semibold tabular-nums mt-1">
                {ts.concluidasHoje} <span className={`text-sm font-normal ${muted}`}>/ {ts.concluidasTotal}</span>
              </p>
            </button>
          </div>

          {isAdmin && (
            <div className={`grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x border-t ${isDark ? 'border-[#222732]' : 'border-slate-200'} ${divider}`}>
              <div className="p-5 flex items-center justify-between gap-4">
                <div>
                  <p className={`text-xs font-medium ${muted}`}>Atendimento Kommo (meta até 15 min)</p>
                  <p className="text-base font-semibold tabular-nums mt-1">
                    {overview?.kommoSla?.avgFirstRespMin != null ? `${overview.kommoSla.avgFirstRespMin} min de 1ª resposta` : 'Sem dados ainda'}
                    <span className={`text-xs font-normal ml-2 ${muted}`}>
                      ({overview?.kommoSla?.conversionRate || 0}% conversão em {overview?.kommoSla?.analyzedCount || 0} conversas)
                    </span>
                  </p>
                </div>
                <button type="button" onClick={() => onNavigate('/agentes')} className={`text-xs font-medium hover:text-amber-400 cursor-pointer shrink-0 ${muted}`}>
                  Ver relatório
                </button>
              </div>
              <div className="p-5 flex items-center justify-between gap-4">
                <div>
                  <p className={`text-xs font-medium ${muted}`}>Assinaturas de manutenção</p>
                  <p className="text-base font-semibold tabular-nums mt-1">
                    {BRL(overview?.subscriptions?.mrr)}/mês
                    <span className={`text-xs font-normal ml-2 ${muted}`}>
                      ({overview?.subscriptions?.activeCount || 0} contratos, {overview?.subscriptions?.overdueVisits || 0} visitas atrasadas)
                    </span>
                  </p>
                </div>
                <button type="button" onClick={() => onNavigate('/assinaturas')} className={`text-xs font-medium hover:text-amber-400 cursor-pointer shrink-0 ${muted}`}>
                  Gerenciar
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Lista real de tarefas pendentes (para todos os perfis, destaque principal para subordinados) */}
        <section className={`p-5 rounded-xl border space-y-3 ${surface}`}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">
              {isAdmin ? 'Próximas tarefas pendentes da equipe' : 'Suas tarefas pendentes'}
            </h2>
            <button
              type="button"
              onClick={() => openTasksWithFilter({ statusFilter: 'pendente' })}
              className="text-xs font-medium text-amber-400 hover:underline cursor-pointer"
            >
              Ver todas ({ts.filaAtiva ?? ts.pendentes})
            </button>
          </div>
          {pendingTasksPreview.length === 0 ? (
            <p className={`text-xs ${muted}`}>Nenhuma tarefa pendente no momento.</p>
          ) : (
            <div className={`divide-y ${divider}`}>
              {pendingTasksPreview.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => openTasksWithFilter({ statusFilter: 'pendente' })}
                  className="w-full py-2.5 flex items-center justify-between gap-3 text-xs text-left hover:text-amber-400 transition cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0 ${
                      t.priority === 'P0' ? 'bg-rose-500/20 text-rose-400'
                        : t.priority === 'P1' ? 'bg-amber-500/20 text-amber-400'
                        : 'bg-sky-500/20 text-sky-400'
                    }`}>
                      {t.priority}
                    </span>
                    <span className="font-medium truncate">{t.title}</span>
                    {isAdmin && t.assigned_name && (
                      <span className={`text-[11px] shrink-0 ${muted}`}>({t.assigned_name})</span>
                    )}
                  </div>
                  {(() => {
                    const iso = String(t.due_date || '').slice(0, 10);
                    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
                    const late = iso && iso < today;
                    return (
                      <span className={`text-[11px] tabular-nums shrink-0 ${late ? 'text-rose-400 font-semibold' : muted}`}>
                        {iso ? iso.split('-').reverse().join('/') : '—'}{late ? ' · atrasada' : ''}
                      </span>
                    );
                  })()}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Distribuição ABC, Origem e Equipe */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {isAdmin ? (
            <>
              <section className={`p-5 rounded-xl border space-y-4 ${surface}`}>
                <h2 className="text-sm font-semibold">Carteira por curva ABC</h2>
                <div className="space-y-3.5">
                  {abcList.map((item) => {
                    const pct = Math.max(3, Math.round((item.revenue / maxAbcRev) * 100));
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => openCustomersWithFilter({ abcFilter: item.label, sortBy: 'rfv_v_desc' })}
                        className="w-full text-left space-y-1.5 cursor-pointer hover:opacity-85 transition"
                      >
                        <div className="flex items-baseline justify-between text-xs">
                          <span className="font-medium">Curva {item.label} <span className={muted}>({item.count} clientes)</span></span>
                          <span className="font-semibold tabular-nums">{BRL(item.revenue)}</span>
                        </div>
                        <div className={`h-1.5 rounded-full overflow-hidden ${isDark ? 'bg-[#1D212B]' : 'bg-slate-100'}`}>
                          <div className={`h-full rounded-full ${item.label === 'A' ? 'bg-amber-500' : 'bg-slate-500'}`} style={{ width: `${pct}%` }} />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className={`p-5 rounded-xl border space-y-4 ${surface}`}>
                <h2 className="text-sm font-semibold">Origem de aquisição</h2>
                <div className="space-y-3">
                  {originList.map((o) => {
                    const pct = Math.max(3, Math.round((o.count / maxOrigin) * 100));
                    return (
                      <button
                        key={o.origin}
                        type="button"
                        onClick={() => openCustomersWithFilter({ acquisitionOriginFilter: o.origin, sortBy: 'rfv_v_desc' })}
                        className="w-full text-left space-y-1 cursor-pointer hover:opacity-85 transition"
                      >
                        <div className="flex items-baseline justify-between text-xs">
                          <span className="font-medium">{ORIGIN_LABELS[o.origin] || o.origin}</span>
                          <span className="font-semibold tabular-nums">
                            {o.count} {o.revenue > 0 ? <span className={`font-normal ml-1 ${muted}`}>({BRL(o.revenue)})</span> : ''}
                          </span>
                        </div>
                        <div className={`h-1.5 rounded-full overflow-hidden ${isDark ? 'bg-[#1D212B]' : 'bg-slate-100'}`}>
                          <div className={`h-full rounded-full ${o.origin === 'em_analise' ? 'bg-amber-500/70' : 'bg-slate-400'}`} style={{ width: `${pct}%` }} />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {teamList.length > 0 && (
                <section className={`p-5 rounded-xl border space-y-3 lg:col-span-2 ${surface}`}>
                  <h2 className="text-sm font-semibold">Tarefas por responsável</h2>
                  <div className={`divide-y ${divider}`}>
                    {teamList.map((tm) => (
                      <div key={tm.owner} className="py-2.5 flex items-center justify-between text-xs">
                        <span className="font-medium">{tm.owner}</span>
                        <div className="flex items-center gap-4 tabular-nums">
                          <span className={muted}>{tm.pendentes} pendentes</span>
                          <span className="font-semibold">{tm.concluidas} concluídas</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          ) : (
            <section className={`p-5 rounded-xl border space-y-3 lg:col-span-2 ${surface}`}>
              <div className="flex items-baseline justify-between">
                <h2 className="text-sm font-semibold">Progresso da sua fila</h2>
                <span className="text-sm font-semibold tabular-nums">{completionPct}% concluído</span>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${isDark ? 'bg-[#1D212B]' : 'bg-slate-100'}`}>
                <div className="h-full rounded-full bg-amber-500" style={{ width: `${completionPct}%` }} />
              </div>
              <p className={`text-xs ${muted}`}>
                {ts.pendentes} pendentes ({ts.p0Abertas} prioridade P0) e {ts.concluidasTotal} concluídas no total.
              </p>
            </section>
          )}
        </div>

        {/* Indicadores do Plano Diretor (seção 10) e alertas gerenciais (Admin) */}
        {isAdmin && overview?.planoDiretor && !overview.planoDiretor.error && (() => {
          const pd = overview.planoDiretor;
          const activeAlerts = (pd.alerts || []).filter((a) => a.count > 0);
          const fmtDate = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : 'sem data');
          return (
            <div className="space-y-6">
              <section className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 rounded-xl border divide-y sm:divide-y-0 lg:divide-x ${surface} ${divider}`}>
                <div className="p-5">
                  <p className={`text-xs ${muted}`}>Conversão comercial</p>
                  <p className="text-2xl font-semibold tabular-nums mt-1.5">{pd.conversion.pct != null ? `${pd.conversion.pct}%` : '—'}</p>
                  <p className={`text-xs mt-1 ${muted}`}>{pd.conversion.won} ganhas de {pd.conversion.closed} encerradas</p>
                </div>
                <div className="p-5">
                  <p className={`text-xs ${muted}`}>Clientes reativados</p>
                  <p className="text-2xl font-semibold tabular-nums mt-1.5">{pd.reactivated.customers}</p>
                  <p className={`text-xs mt-1 ${muted}`}>{BRL(pd.reactivated.volume)} após a Reconecta, de {pd.reactivated.approached} abordados</p>
                </div>
                <div className="p-5">
                  <p className={`text-xs ${muted}`}>Vendas originadas no pós-vendas</p>
                  <p className="text-2xl font-semibold tabular-nums mt-1.5">{BRL(pd.postSaleOrigin.volume)}</p>
                  <p className={`text-xs mt-1 ${muted}`}>{pd.postSaleOrigin.orders} pedidos de oportunidades do pós-venda ou Reconecta</p>
                </div>
                <div className="p-5">
                  <p className={`text-xs ${muted}`}>Necessidades mapeadas {pd.needsMappedLabel || 'no mês'}</p>
                  <p className="text-2xl font-semibold tabular-nums mt-1.5">{pd.needsMappedThisMonth}</p>
                  <p className={`text-xs mt-1 ${muted}`}>{pd.demand.open} oportunidades em aberto</p>
                </div>
              </section>

              {pd.execution && (
                <section className={`p-5 rounded-xl border space-y-3 ${surface}`} aria-label="Execução operacional">
                  <h2 className="text-sm font-semibold">Execução operacional <span className={`font-normal ${muted}`}>({pd.execution.label})</span></h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-xs">
                    {[
                      ['Tarefas previstas', pd.execution.planned],
                      ['Concluídas', pd.execution.completed],
                      ['Atrasadas agora', pd.execution.overdue, pd.execution.overdue > 0],
                      ['Respostas', `${pd.execution.responses} de ${pd.execution.contacts}`],
                      ['Taxa de resposta', pd.execution.responseRate != null ? `${pd.execution.responseRate}%` : '—'],
                      ['Pendências abertas', pd.execution.openIssues, pd.execution.openIssues > 0],
                    ].map(([label, value, warn]) => (
                      <div key={label}>
                        <p className={muted}>{label}</p>
                        <p className={`text-lg font-semibold tabular-nums mt-0.5 ${warn ? 'text-rose-400' : ''}`}>{value}</p>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <section className={`p-5 rounded-xl border space-y-3 ${surface}`}>
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="text-sm font-semibold">Demanda futura</h2>
                    <span className={`text-xs tabular-nums ${muted}`}>
                      {pd.demand.quantity} un. · {BRL(pd.demand.value)}{pd.demand.withoutValue > 0 ? ` · ${pd.demand.withoutValue} sem valor` : ''}
                    </span>
                  </div>
                  {pd.demand.items.length === 0 ? (
                    <p className={`text-xs ${muted}`}>Nenhuma necessidade em aberto. Elas entram pelo botão Handoff da Central de Tarefas.</p>
                  ) : (
                    <ul className={`divide-y ${divider}`}>
                      {pd.demand.items.map((it) => (
                        <li key={it.id} className="py-2 flex items-start justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <p className="font-semibold truncate">{it.desired_product} <span className={muted}>× {it.quantity}</span></p>
                            <p className={`truncate ${muted}`}>{it.customer_name} · {it.assigned_name || 'sem responsável'}</p>
                          </div>
                          <div className="text-right shrink-0 tabular-nums">
                            <p>{it.estimated_value != null ? BRL(it.estimated_value) : '—'}</p>
                            <p className={muted}>{fmtDate(it.expected_date)}</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  {pd.demand.byOwner.length > 1 && (
                    <p className={`text-xs ${muted}`}>
                      Por responsável: {pd.demand.byOwner.map((o) => `${o.owner} ${o.open}`).join(' · ')}
                    </p>
                  )}
                </section>

                <section className={`p-5 rounded-xl border space-y-3 ${surface}`}>
                  <h2 className="text-sm font-semibold">Alertas gerenciais</h2>
                  {activeAlerts.length === 0 ? (
                    <p className={`text-xs ${muted}`}>Nenhum alerta agora.</p>
                  ) : (
                    <ul className={`divide-y ${divider}`}>
                      {activeAlerts.map((a) => (
                        <li key={a.key}>
                          <button
                            type="button"
                            disabled={!a.route}
                            onClick={() => {
                              if (!a.route) return;
                              if (a.route === '/tarefas' && a.preset) openTasksWithFilter(a.preset);
                              else if (a.route === '/clientes' && a.preset) openCustomersWithFilter(a.preset);
                              else onNavigate(a.route);
                            }}
                            className={`w-full py-2 flex items-center justify-between gap-3 text-left text-xs ${a.route ? 'cursor-pointer hover:text-amber-400' : 'cursor-default'}`}
                          >
                            <span className="min-w-0 truncate">{a.label}</span>
                            <span className="font-semibold tabular-nums text-rose-400 shrink-0">{a.count}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

              {crossSell && crossSell.customers > 0 && (
                <section className={`p-5 rounded-xl border space-y-3 ${surface}`}>
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="text-sm font-semibold">Venda cruzada pelo parque</h2>
                    <span className={`text-xs tabular-nums ${muted}`}>{crossSell.customers} clientes com complemento a oferecer</span>
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <ul className={`divide-y ${divider}`}>
                      {crossSell.byOffer.slice(0, 6).map((o) => (
                        <li key={o.label} className="py-2 flex justify-between gap-3 text-xs">
                          <span className="truncate">{o.label}</span>
                          <span className="font-semibold tabular-nums shrink-0">{o.count}</span>
                        </li>
                      ))}
                    </ul>
                    <ul className={`divide-y ${divider}`}>
                      {crossSell.items.map((c) => (
                        <li key={c.customer_id} className="py-2 text-xs">
                          <p className="font-semibold truncate">{c.name} <span className={muted}>· Curva {c.abc_class || '—'}</span></p>
                          <p className={`truncate ${muted}`}>{c.suggestions.map((sg) => `${sg.base}: ${sg.ofertas.join(', ')}`).join(' · ')}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <p className={`text-xs ${muted}`}>Sugestão a partir do que o cliente comprou ou tem cadastrado. Confirmar a necessidade antes de ofertar. As regras ficam em Central de Tarefas → Configurações.</p>
                </section>
              )}
            </div>
          );
        })()}

        {/* Evolução Mensal, Saúde de Recência, Fornecedores e Top 5 Clientes (Admin) */}
        {isAdmin && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Evolução Mensal (últimos 6 meses) */}
            {overview?.monthlyRevenue?.length > 0 && (
              <section className={`p-5 rounded-xl border space-y-4 ${surface}`}>
                <h2 className="text-sm font-semibold">Faturamento mensal (últimos 6 meses)</h2>
                <div className="grid grid-cols-6 gap-2 items-end h-36 pt-2">
                  {(() => {
                    const maxM = Math.max(1, ...overview.monthlyRevenue.map((m) => m.revenue));
                    return overview.monthlyRevenue.map((m) => {
                      const hPct = Math.max(8, Math.round((m.revenue / maxM) * 100));
                      return (
                        <div key={m.ym} className="flex flex-col items-center gap-1 h-full justify-end">
                          <span className="text-[10px] font-semibold tabular-nums text-emerald-400">
                            {Math.round(m.revenue / 1000)}k
                          </span>
                          <div className="w-full bg-amber-500/80 rounded-t-md transition-all" style={{ height: `${hPct}%` }} title={`${m.ym}: ${BRL(m.revenue)} (${m.orders} pedidos)`} />
                          <span className={`text-[10px] tabular-nums ${muted}`}>{m.ym.slice(5)}/{m.ym.slice(2, 4)}</span>
                        </div>
                      );
                    });
                  })()}
                </div>
              </section>
            )}

            {/* Saúde de Recência (5 faixas clicáveis) */}
            {overview?.recencyBands?.length > 0 && (
              <section className={`p-5 rounded-xl border space-y-3 ${surface}`}>
                <h2 className="text-sm font-semibold">Saúde da base por recência</h2>
                <div className="space-y-2.5">
                  {(() => {
                    const maxR = Math.max(1, ...overview.recencyBands.map((r) => r.count));
                    return overview.recencyBands.map((rb) => (
                      <button
                        key={rb.key}
                        type="button"
                        onClick={() => openCustomersWithFilter({ recencyFilter: rb.key, sortBy: 'rfv_v_desc' })}
                        className="w-full text-left space-y-1 cursor-pointer hover:opacity-85 transition"
                      >
                        <div className="flex items-baseline justify-between text-xs">
                          <span className="font-medium">{rb.label}</span>
                          <span className="font-semibold tabular-nums">{rb.count} clientes</span>
                        </div>
                        <div className={`h-1.5 rounded-full overflow-hidden ${isDark ? 'bg-slate-800' : 'bg-slate-100'}`}>
                          <div className={`h-full rounded-full ${rb.key === '0-30' ? 'bg-emerald-500' : rb.key === '31-90' ? 'bg-sky-500' : rb.key === '91-180' ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${Math.max(4, Math.round((rb.count / maxR) * 100))}%` }} />
                        </div>
                      </button>
                    ));
                  })()}
                </div>
              </section>
            )}

            {/* Top 5 Clientes */}
            {overview?.topCustomers?.length > 0 && (
              <section className={`p-5 rounded-xl border space-y-3 ${surface}`}>
                <h2 className="text-sm font-semibold">Top 5 clientes (maior volume)</h2>
                <div className={`divide-y ${divider}`}>
                  {overview.topCustomers.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => openCustomersWithFilter({ sortBy: 'rfv_v_desc' })}
                      className="w-full py-2 flex items-center justify-between gap-2 text-xs text-left hover:text-amber-400 cursor-pointer"
                    >
                      <span className="font-medium truncate">{c.name}</span>
                      <span className="font-semibold tabular-nums text-emerald-400 shrink-0">
                        {BRL(c.total)} <span className={`font-normal ${muted}`}>({c.orders}x)</span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Volume por Fornecedor */}
            {overview?.supplierBreakdown?.length > 0 && (
              <section className={`p-5 rounded-xl border space-y-3 ${surface}`}>
                <h2 className="text-sm font-semibold">Volume por fornecedor</h2>
                <div className={`divide-y ${divider}`}>
                  {overview.supplierBreakdown.map((s) => {
                    const isDist = String(s.supplier || '').toLowerCase() === 'athena';
                    return (
                      <button
                        key={s.supplier}
                        type="button"
                        onClick={() => openCustomersWithFilter({ originFilter: isDist ? 'distribuicao' : 'representacao', sortBy: 'rfv_v_desc' })}
                        className="w-full py-2 flex items-center justify-between text-xs text-left hover:text-amber-400 transition cursor-pointer"
                      >
                        <span className="font-medium">{s.supplier} <span className={muted}>({s.orders} pedidos)</span></span>
                        <span className="font-semibold tabular-nums">{BRL(s.revenue)}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}

        {/* Acessos rápidos */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold">Módulos disponíveis</h2>
          <div className={`rounded-xl border divide-y sm:divide-y-0 sm:grid sm:grid-cols-2 lg:grid-cols-4 ${surface} ${divider}`}>
            {quickModules.map((mod) => {
              const Icon = mod.icon;
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => onNavigate(mod.route)}
                  className={`p-4 text-left transition cursor-pointer flex items-start gap-3 ${isDark ? 'hover:bg-white/[0.02]' : 'hover:bg-slate-50'}`}
                >
                  <Icon className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">{mod.title}</p>
                    <p className={`text-xs mt-0.5 truncate ${muted}`}>{mod.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
