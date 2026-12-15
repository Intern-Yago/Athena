import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import {
  TrendingUp, Clock3, ClipboardList, Target, ChevronDown, ChevronRight, Check, Smartphone,
  UsersRound, CalendarDays, CalendarClock, UserCheck, FileText, DollarSign, Percent, ListTodo, AlarmClock,
} from 'lucide-react';

const BRL = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const BRL_SHORT = (v) => {
  const n = Number(v || 0);
  if (n >= 1e6) return `R$ ${(n / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} mi`;
  if (n >= 1e4) return `R$ ${(n / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil`;
  return BRL(n);
};
const PCT = (v) => (v == null ? '—' : `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`);
const fmtDate = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

const ALERT_ICONS = { estrategicos_sem_contato: Clock3, pos_venda_pendente: ClipboardList, oportunidades_previsao: Target };
const LEAD_STATUS = {
  agendamento: { label: 'Agendamento', cls: 'text-sky-500', icon: CalendarDays },
  venda_realizada: { label: 'Venda realizada', cls: 'text-emerald-500', icon: Check },
  venda_nao_realizada: { label: 'Venda não realizada', cls: 'text-rose-500', icon: null },
  pendente: { label: 'Pendente', cls: 'text-slate-400', icon: Clock3 },
};
// Os mesmos resultados da Central de Tarefas; pendência e nova necessidade pedem detalhes, então abrem a Central
const QUICK_RESULTS = [
  ['respondeu', 'Cliente respondeu'],
  ['satisfeito', 'Cliente satisfeito'],
  ['sem_resposta', 'Sem resposta'],
  ['recusou_contato', 'Recusou contato'],
];

function NewLeadsChart({ series = [], isDark }) {
  const W = 720; const H = 180; const P = { l: 28, r: 8, t: 12, b: 22 };
  const max = Math.max(4, ...series.map((s) => s.count));
  const step = series.length > 1 ? (W - P.l - P.r) / (series.length - 1) : 0;
  const x = (i) => P.l + i * step;
  const y = (v) => P.t + (H - P.t - P.b) * (1 - v / max);
  const path = series.map((s, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(s.count).toFixed(1)}`).join(' ');
  const grid = [0, Math.round(max / 2), max];
  const today = new Date().toISOString().slice(0, 10);
  const lastIdx = series.findIndex((s) => s.date > today);
  const shownTo = lastIdx === -1 ? series.length : lastIdx;
  const axis = isDark ? '#334155' : '#e2e8f0';
  const label = isDark ? '#94a3b8' : '#64748b';
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-44" role="img" aria-label="Novos leads por dia no mês">
      {grid.map((g) => (
        <g key={g}>
          <line x1={P.l} x2={W - P.r} y1={y(g)} y2={y(g)} stroke={axis} strokeWidth="1" />
          <text x={P.l - 6} y={y(g) + 3} textAnchor="end" fontSize="10" fill={label}>{g}</text>
        </g>
      ))}
      {series.map((s, i) => (i % Math.ceil(series.length / 10) === 0 || i === series.length - 1) && (
        <text key={s.date} x={x(i)} y={H - 6} textAnchor="middle" fontSize="10" fill={label}>{s.date.slice(8)}</text>
      ))}
      <path d={series.slice(0, shownTo).map((s, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(s.count).toFixed(1)}`).join(' ') || path}
        fill="none" stroke="#38bdf8" strokeWidth="2" strokeLinejoin="round" />
      {series.slice(0, shownTo).map((s, i) => (
        <circle key={s.date} cx={x(i)} cy={y(s.count)} r="3" fill="#38bdf8">
          <title>{`${fmtDate(s.date)}: ${s.count} novo(s) lead(s)`}</title>
        </circle>
      ))}
    </svg>
  );
}

export default function CommercialPanel({ owner = '', periodFrom = '', periodTo = '', isAdmin = false, showCommercial = true, team = [], onOpenTasks, onOpenCustomers, onNavigate }) {
  const { isDark } = useTheme();
  const { API_BASE_URL, getAuthHeaders, user } = useAuth();
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [funnel, setFunnel] = useState('comercial');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [openAlert, setOpenAlert] = useState(null);
  const [checking, setChecking] = useState(null);
  const [saving, setSaving] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const ym = `${year}-${String(month).padStart(2, '0')}`;
  useEffect(() => {
    const q = new URLSearchParams({ month: ym, funnel });
    if (isAdmin && owner) q.set('owner', owner);
    if (periodFrom) q.set('from', periodFrom);
    if (periodTo) q.set('to', periodTo);
    let alive = true;
    fetch(`${API_BASE_URL}/crm/dashboard/commercial?${q}`, { headers: getAuthHeaders() })
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        if (j.success && j.data) { setData(j.data); setError(''); } else setError(j.error || 'Não foi possível carregar o painel.');
      })
      .catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [API_BASE_URL, getAuthHeaders, ym, funnel, owner, isAdmin, reloadKey, periodFrom, periodTo]);

  const completeTask = useCallback(async (task, resultType, label) => {
    setSaving(true);
    try {
      const res = await fetch(`${API_BASE_URL}/crm/tasks/${task.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        body: JSON.stringify({ status: 'concluida', result_type: resultType, outcome: `${label} (pela Minha rotina)` }),
      });
      const j = await res.json();
      if (!j.success) throw new Error(j.error);
      setChecking(null);
      setReloadKey((k) => k + 1);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }, [API_BASE_URL, getAuthHeaders]);

  const years = useMemo(() => { const y = now.getFullYear(); return [y - 2, y - 1, y]; }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const surface = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const inner = isDark ? 'bg-slate-950/60 border-slate-800' : 'bg-slate-50 border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  const divider = isDark ? 'divide-slate-800' : 'divide-slate-200';
  const track = isDark ? 'bg-slate-800' : 'bg-slate-200';
  const hover = isDark ? 'hover:bg-white/[0.03]' : 'hover:bg-slate-50';

  if (error && !data) {
    return <section className={`p-5 rounded-xl border text-xs ${surface} text-rose-400`}>Painel comercial: {error}</section>;
  }
  if (!data) {
    return <section className={`p-5 rounded-xl border text-xs ${surface} ${muted}`} aria-busy="true">Carregando painel comercial…</section>;
  }

  const it = data.intelligence;
  const rt = data.routine || {};
  const fn = data.funnel || {};
  const firstName = String(user?.name || '').split(/[\s(]/)[0] || 'você';

  // Responsável gravado como e-mail aparece pelo nome da equipe
  const personName = (v) => {
    const raw = String(v || '').trim();
    if (!raw.includes('@')) return raw;
    const low = raw.toLowerCase();
    if (low === 'admathenas2026@gmail.com') return 'Nathália (Pós-Venda)';
    const m = team.find((u) => String(u.email || '').toLowerCase() === low);
    return m?.name || raw.split('@')[0];
  };
  const routineLabel = isAdmin && data.scope?.owner && data.scope.owner !== String(user?.email || '').toLowerCase()
    ? personName(data.scope.owner) : firstName;

  // Admin olhando outra pessoa: a Central abre já filtrada por ela
  const ownerPreset = isAdmin && data.scope?.owner ? { assignedTo: data.scope.owner } : {};
  const openTasks = (preset) => onOpenTasks({ ...ownerPreset, ...preset });

  const openAlertTarget = (a) => {
    if (!a.target) return;
    if (a.target.route === '/tarefas') openTasks(a.target.preset || {});
    else if (a.target.route === '/clientes') onOpenCustomers(a.target.preset || {});
    else onNavigate(a.target.route);
  };

  const funnelCards = [
    { key: 'inProgress', label: 'Leads em tratativa', hint: 'Cards abertos (acumulado)', value: fn.cards?.inProgress, color: 'bg-sky-500', icon: UsersRound, route: '/funil' },
    { key: 'pending', label: 'Leads pendentes', hint: 'Ainda na 1ª etapa do funil (acumulado)', value: fn.cards?.pending, color: 'bg-rose-500', icon: Clock3, route: '/funil' },
    { key: 'appointments', label: 'Agendamentos', hint: 'Compromissos do mês ligados a esses funis', value: fn.cards?.appointments, color: 'bg-amber-500', icon: CalendarDays, route: '/agenda' },
    { key: 'pendingAppointments', label: 'Agendamentos pendentes', hint: 'Do mês, ainda sem desfecho', value: fn.cards?.pendingAppointments, color: 'bg-rose-500', icon: CalendarClock, route: '/agenda' },
    { key: 'finished', label: 'Leads finalizados', hint: `Ganhos ou perdidos no mês (${fn.cards?.won || 0} ganhos)`, value: fn.cards?.finished, color: 'bg-sky-500', icon: UserCheck, route: '/funil' },
    { key: 'awaitingInvoice', label: 'Aguardando faturamento', hint: 'Ganhos sem pedido vinculado do Omie', value: fn.cards?.awaitingInvoice, color: 'bg-amber-500', icon: FileText, route: '/funil' },
    { key: 'invoiced', label: 'Vendas faturadas', hint: `Pedidos do mês · ${BRL(fn.cards?.invoicedValue)}`, value: fn.cards?.invoicedOrders, color: 'bg-emerald-500', icon: DollarSign, route: null },
    { key: 'conversion', label: 'Taxa de conversão', hint: fn.cards?.conversion == null ? 'Nenhum lead ganho ou perdido no mês' : 'Ganhos ÷ (ganhos + perdidos) no mês', value: PCT(fn.cards?.conversion), color: 'bg-sky-500', icon: Percent, route: null },
  ];

  return (
    <div className="space-y-6">
      {/* 1. Inteligência comercial (segue o período escolhido no topo da página) */}
      {isAdmin && (
        <section className={`p-5 rounded-xl border space-y-5 ${surface}`} aria-labelledby="intel-title">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="intel-title" className="text-base font-semibold text-amber-500 flex items-center gap-2">
              <TrendingUp className="w-4 h-4" aria-hidden="true" /> Athena | Inteligência comercial
            </h2>
            {it && !it.empty && (
              <p className={`text-xs ${muted}`}>
                {periodFrom || periodTo ? 'Período escolhido' : 'Histórico completo'}: {it.totalOrders} pedidos de {fmtDate(it.firstOrderDate)} a {fmtDate(it.lastOrderDate)} (planilha de pós-venda + Omie). "Sem comprar há mais de 90 dias" olha a última compra de cada cliente em todo o histórico.
              </p>
            )}
          </div>
          {it?.empty ? (
            <p className={`text-sm ${muted}`}>{it.empty}</p>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
                {[
                  [periodFrom || periodTo ? 'Volume de vendas no período' : 'Volume histórico de vendas', BRL_SHORT(it.totalVolume), BRL(it.totalVolume), null],
                  [periodFrom || periodTo ? 'Ticket médio no período' : 'Ticket médio histórico', BRL(it.avgTicket), `${it.totalOrders} pedidos`, null],
                  ['Compradores', it.buyers, 'clientes com pedido válido', { sortBy: 'rfv_v_desc' }],
                  [periodFrom || periodTo ? 'Recompra no período' : 'Taxa histórica de recompra', PCT(it.repurchaseRate), `${it.recurrentBuyers} compraram 2+ vezes`, null],
                  ['Sem comprar há mais de 90 dias', it.over90Days, 'clientes', { recencyFilter: '90+', sortBy: 'rfv_v_desc' }],
                  ['Clientes curva A', it.curveA, `${BRL_SHORT(it.curveAValue)} do volume`, { abcFilter: 'A', sortBy: 'rfv_v_desc' }],
                ].map(([label, value, sub, preset]) => {
                  const Tag = preset ? 'button' : 'div';
                  return (
                    <Tag
                      key={label}
                      type={preset ? 'button' : undefined}
                      onClick={preset ? () => onOpenCustomers(preset) : undefined}
                      className={`p-3.5 rounded-lg border text-left ${inner} ${preset ? `cursor-pointer transition ${hover}` : ''}`}
                    >
                      <p className={`text-xs ${muted}`}>{label}</p>
                      <p className="text-xl font-semibold tabular-nums text-amber-500 mt-1">{value}</p>
                      <p className={`text-[11px] mt-0.5 tabular-nums ${muted}`}>{sub}</p>
                    </Tag>
                  );
                })}
              </div>
              <div className="space-y-3">
                <h3 className="text-sm font-semibold">{periodFrom || periodTo ? 'Volume por modalidade no período' : 'Volume histórico por modalidade'}</h3>
                {[
                  ['Distribuição', it.byModality.distribuicao, 'bg-amber-500', 'distribuicao'],
                  ['Representação (EAATA e Mahovi)', it.byModality.representacao, 'bg-sky-500', 'representacao'],
                ].map(([label, m, color, origin]) => (
                  <button key={label} type="button" onClick={() => onOpenCustomers({ originFilter: origin, sortBy: 'rfv_v_desc' })} className="w-full text-left space-y-1.5 cursor-pointer hover:opacity-90">
                    <div className="flex items-baseline justify-between text-xs">
                      <span>{label} <span className={`tabular-nums ${muted}`}>{BRL(m.value)}</span></span>
                      <span className="font-semibold tabular-nums">{PCT(m.pct)}</span>
                    </div>
                    <div className={`h-2.5 rounded-full overflow-hidden ${track}`}>
                      <div className={`h-full rounded-full ${color}`} style={{ width: `${m.pct || 0}%` }} />
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        {showCommercial && (<>
        {/* 2. Central de alertas comerciais */}
        <section className={`p-5 rounded-xl border space-y-3 xl:col-span-2 ${surface}`} aria-labelledby="alerts-title">
          <h2 id="alerts-title" className="text-sm font-semibold">Central de alertas comerciais</h2>
          <ul className={`divide-y ${divider}`}>
            {(data.alerts || []).map((a) => {
              const Icon = ALERT_ICONS[a.key] || Clock3;
              const open = openAlert === a.key;
              return (
                <li key={a.key} className="py-1">
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenAlert(open ? null : a.key)}
                    className={`w-full py-2 flex items-center gap-3 text-left text-sm rounded-md cursor-pointer ${hover}`}
                  >
                    <Icon className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
                    <span className="flex-1 min-w-0">{a.label}</span>
                    <span className={`font-semibold tabular-nums ${a.count > 0 ? 'text-rose-400' : muted}`}>{a.count}</span>
                    {open ? <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" /> : <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />}
                  </button>
                  {open && (
                    <div className="pl-7 pb-2 space-y-2">
                      <p className={`text-xs ${muted}`}>{a.hint}</p>
                      {a.items.length === 0 ? (
                        <p className={`text-xs ${muted}`}>Nada aqui agora.</p>
                      ) : (
                        <ul className="space-y-1.5">
                          {a.items.map((x) => (
                            <li key={x.id} className="text-xs flex justify-between gap-3">
                              <span className="min-w-0">
                                <span className="font-medium">{x.title}</span>
                                <span className={`block truncate ${muted}`}>{x.detail}{x.owner ? ` · ${personName(x.owner)}` : ''}</span>
                              </span>
                              {x.value != null && <span className="tabular-nums shrink-0">{BRL(x.value)}</span>}
                            </li>
                          ))}
                        </ul>
                      )}
                      <button type="button" onClick={() => openAlertTarget(a)} className="text-xs font-semibold text-amber-500 hover:underline cursor-pointer">
                        {a.target?.route === '/funil' ? 'Abrir funis de vendas' : `Ver lista filtrada${a.count > a.items.length ? ` (${a.count})` : ''}`}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
        </>)}

        {/* 3. Minha rotina */}
        <section className={`p-5 rounded-xl border space-y-4 ${showCommercial ? 'xl:col-span-3' : 'xl:col-span-5'} ${surface}`} aria-labelledby="routine-title">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="routine-title" className="text-base font-semibold text-amber-500">{routineLabel === firstName ? 'Minha rotina' : 'Rotina'} | {routineLabel}</h2>
            <p className={`text-xs ${muted}`}>Tarefas que vencem até hoje e as concluídas hoje</p>
          </div>
          {rt.empty ? (
            <p className={`text-sm ${muted}`}>{rt.empty}</p>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-3">
                <div className={`p-3 rounded-lg border ${inner}`}><p className={`text-xs ${muted}`}>Pendentes</p><p className="text-xl font-semibold tabular-nums">{rt.pending}</p></div>
                <div className={`p-3 rounded-lg border ${inner}`}><p className={`text-xs ${muted}`}>Concluídas</p><p className="text-xl font-semibold tabular-nums text-emerald-500">{rt.done}</p></div>
                <div className={`p-3 rounded-lg border ${inner}`}><p className={`text-xs ${muted}`}>Progresso</p><p className="text-xl font-semibold tabular-nums">{PCT(rt.progress)}</p></div>
              </div>
              <div className={`h-2 rounded-full overflow-hidden ${track}`} role="progressbar" aria-valuenow={rt.progress || 0} aria-valuemin={0} aria-valuemax={100} aria-label="Progresso do dia">
                <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${rt.progress || 0}%` }} />
              </div>
              {rt.tasks.length === 0 ? (
                <p className={`text-sm ${muted}`}>Nenhuma tarefa vencendo hoje. As novas entram pela régua, pela Reconecta ou por delegação na Central de Tarefas.</p>
              ) : (
                <ul className="space-y-2 max-h-[26rem] overflow-y-auto pr-1">
                  {rt.tasks.map((t) => (
                    <li key={t.id} className={`p-3 rounded-lg border ${inner} ${t.done ? 'opacity-60' : ''}`}>
                      <div className="flex items-start gap-3">
                        <button
                          type="button"
                          disabled={t.done || saving}
                          onClick={() => setChecking(checking === t.id ? null : t.id)}
                          aria-label={t.done ? `${t.action}: concluída` : `Concluir ${t.action} de ${t.customerName || 'cliente'}`}
                          aria-expanded={checking === t.id}
                          className={`mt-0.5 w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${t.done ? 'bg-emerald-500 border-emerald-500' : 'border-slate-400 hover:border-amber-500 cursor-pointer'}`}
                        >
                          {t.done && <Check className="w-3 h-3 text-white" aria-hidden="true" />}
                        </button>
                        <div className="min-w-0 flex-1">
                          <p className={`text-sm font-semibold ${t.done ? 'line-through' : ''}`}>{t.action}</p>
                          <p className={`text-xs ${muted}`}>
                            {t.customerName || 'Sem cliente'}
                            {t.deadline ? ` · ${t.deadline}` : ''}
                            {!t.done && t.dueDate && t.dueDate < new Date().toISOString().slice(0, 10) ? <span className="text-rose-400"> · atrasada desde {fmtDate(t.dueDate)}</span> : ''}
                          </p>
                          <p className="text-[11px] text-amber-500 mt-0.5 flex items-center gap-1">
                            <Smartphone className="w-3 h-3" aria-hidden="true" /> Enviar pelo celular: {t.sendFrom?.label}
                          </p>
                        </div>
                        <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${t.priority === 'P0' ? 'bg-rose-500/20 text-rose-400' : t.priority === 'P1' ? 'bg-amber-500/20 text-amber-500' : 'bg-sky-500/15 text-sky-500'}`}>{t.priority}</span>
                      </div>
                      {checking === t.id && !t.done && (
                        <div className="mt-3 pl-8 space-y-2">
                          <p className={`text-xs ${muted}`}>Como foi o contato?</p>
                          <div className="flex flex-wrap gap-2">
                            {QUICK_RESULTS.map(([key, label]) => (
                              <button key={key} type="button" disabled={saving} onClick={() => completeTask(t, key, label)}
                                className="px-2.5 py-1 rounded-md text-xs font-semibold border border-amber-500/50 hover:bg-amber-500 hover:text-slate-950 cursor-pointer disabled:opacity-50">
                                {label}
                              </button>
                            ))}
                            <button type="button" onClick={() => openTasks({ statusFilter: 'pendente', taskId: t.id })}
                              className={`px-2.5 py-1 rounded-md text-xs font-semibold border cursor-pointer ${isDark ? 'border-slate-700' : 'border-slate-300'}`}>
                              Pendência ou nova necessidade: abrir na Central
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {rt.pending > (rt.shownOpen || 0) && (
                <button type="button" onClick={() => openTasks({ statusFilter: 'pendente', dueFilter: 'ate_hoje' })} className="text-xs font-semibold text-amber-500 hover:underline cursor-pointer">
                  Mostrando as {rt.shownOpen} mais urgentes de {rt.pending}. Ver todas na Central
                </button>
              )}
              {error && <p className="text-xs text-rose-400">{error}</p>}
            </>
          )}
        </section>
      </div>

      {showCommercial && (<>
      {/* 4. Funil de atendimento do mês */}
      <section className="space-y-4" aria-labelledby="funnel-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="funnel-title" className="text-sm font-semibold">Funil de atendimento</h2>
          <div className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="funnel-scope">Funil</label>
            <select id="funnel-scope" value={funnel} onChange={(e) => setFunnel(e.target.value)} className={`px-2 py-1.5 rounded-lg text-xs font-semibold border ${surface}`}>
              <option value="comercial">Funis comerciais (Distribuidora + Representação)</option>
              {(fn.funnelOptions || []).map((f) => <option key={f.id} value={f.id}>Só {f.name}</option>)}
              <option value="all">Todos os funis</option>
            </select>
            <label className="sr-only" htmlFor="funnel-month">Mês</label>
            <select id="funnel-month" value={month} onChange={(e) => setMonth(Number(e.target.value))} className={`px-2 py-1.5 rounded-lg text-xs font-semibold border ${surface}`}>
              {MONTHS.map((m, i) => <option key={m} value={i + 1}>Mês: {m}</option>)}
            </select>
            <label className="sr-only" htmlFor="funnel-year">Ano</label>
            <select id="funnel-year" value={year} onChange={(e) => setYear(Number(e.target.value))} className={`px-2 py-1.5 rounded-lg text-xs font-semibold border ${surface}`}>
              {years.map((y) => <option key={y} value={y}>Ano: {y}</option>)}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
          {funnelCards.map((c) => {
            const Icon = c.icon;
            const Tag = c.route ? 'button' : 'div';
            return (
              <Tag key={c.key} type={c.route ? 'button' : undefined} onClick={c.route ? () => onNavigate(c.route) : undefined}
                className={`p-3 sm:p-4 rounded-xl border flex flex-col sm:flex-row items-start sm:items-center gap-2 sm:gap-4 text-left ${surface} ${c.route ? `cursor-pointer transition ${hover}` : ''}`}>
                <span className={`w-9 h-9 sm:w-12 sm:h-12 rounded-full flex items-center justify-center shrink-0 ${c.color}`}>
                  <Icon className="w-5 h-5 text-white" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block text-2xl font-semibold tabular-nums leading-tight">{c.value ?? 0}</span>
                  <span className="block text-xs font-medium">{c.label}</span>
                  <span className={`block text-[11px] sm:truncate ${muted}`}>{c.hint}</span>
                </span>
              </Tag>
            );
          })}
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <div className={`p-5 rounded-xl border xl:col-span-2 ${surface}`}>
            <h3 className="text-sm font-semibold">Novos leads <span className={`font-normal ${muted}`}>({fn.newLeads?.total || 0} em {MONTHS[month - 1].toLowerCase()})</span></h3>
            {fn.totalLeads === 0 ? (
              <p className={`text-xs mt-3 ${muted}`}>Nenhum card nos funis ainda. Os leads entram pelos Funis de vendas, pelo handoff do pós-vendas e pelo Radar DF.</p>
            ) : <NewLeadsChart series={fn.newLeads?.series || []} isDark={isDark} />}
          </div>
          <div className="space-y-3">
            <button type="button" onClick={() => openTasks({ statusFilter: 'pendente', dueFilter: 'hoje' })} className={`w-full p-4 rounded-xl border flex items-center gap-4 text-left cursor-pointer ${surface} ${hover}`}>
              <span className="w-10 h-10 rounded-full bg-teal-500 flex items-center justify-center shrink-0"><ListTodo className="w-5 h-5 text-white" aria-hidden="true" /></span>
              <span><span className="block text-2xl font-semibold tabular-nums">{fn.tasksToday ?? 0}</span><span className="block text-xs font-medium">Tarefas do dia</span></span>
            </button>
            <button type="button" onClick={() => openTasks({ statusFilter: 'pendente', dueFilter: 'atrasadas' })} className={`w-full p-4 rounded-xl border flex items-center gap-4 text-left cursor-pointer ${surface} ${hover}`}>
              <span className="w-10 h-10 rounded-full bg-rose-500 flex items-center justify-center shrink-0"><AlarmClock className="w-5 h-5 text-white" aria-hidden="true" /></span>
              <span><span className="block text-2xl font-semibold tabular-nums">{fn.tasksOverdue ?? 0}</span><span className="block text-xs font-medium">Tarefas atrasadas</span></span>
            </button>
          </div>
        </div>

        <div className={`rounded-xl border ${surface}`}>
          <h3 className="text-sm font-semibold px-5 pt-4 pb-2">Contatos movimentados no mês</h3>
          {(fn.contacts || []).length === 0 ? (
            <p className={`text-xs px-5 pb-4 ${muted}`}>Nenhum card criado ou movido nos funis em {MONTHS[month - 1].toLowerCase()} de {year}.</p>
          ) : (
            <ul className={`divide-y ${divider}`}>
              {fn.contacts.map((c) => {
                const st = LEAD_STATUS[c.status] || LEAD_STATUS.pendente;
                const StIcon = st.icon;
                return (
                  <li key={c.id}>
                    <button type="button" onClick={() => onNavigate(`/funil?id=${c.funnelId}`)} className={`w-full px-5 py-2.5 grid grid-cols-2 sm:grid-cols-[2fr_1.5fr_1fr] gap-x-4 gap-y-0.5 text-left text-xs cursor-pointer ${hover}`}>
                      <span className="min-w-0">
                        <span className={`block text-[10px] uppercase tracking-wide ${muted}`}>Nome</span>
                        <span className="block font-semibold truncate">{c.name}{c.company ? <span className={`font-normal ${muted}`}> · {c.company}</span> : null}</span>
                      </span>
                      <span className="min-w-0">
                        <span className={`block text-[10px] uppercase tracking-wide ${muted}`}>Status</span>
                        <span className={`font-semibold inline-flex items-center gap-1 ${st.cls}`}>{st.label}{StIcon && <StIcon className="w-3 h-3" aria-hidden="true" />}</span>
                        <span className={`block truncate ${muted}`}>{c.funnelName} · {c.stage}</span>
                      </span>
                      <span className="min-w-0 col-span-2 sm:col-span-1">
                        <span className={`block text-[10px] uppercase tracking-wide ${muted}`}>Atendente</span>
                        <span className="block truncate">{personName(c.attendant) || <span className={muted}>sem responsável</span>}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
      </>)}
    </div>
  );
}
