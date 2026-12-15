import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { Users, AlertTriangle, Bell, ArrowRightLeft, ListChecks, RefreshCw, Loader2, CheckCircle2, AlertCircle, ChevronDown, ChevronUp } from 'lucide-react';

const CATEGORY_LABEL = {
  regua: 'Régua', reconecta: 'Reconecta', vendas: 'Vendas', contato: 'Contato', pos_venda: 'Pós-venda',
  assistencia: 'Assistência', interno: 'Interno', cobranca: 'Cobrança',
};
const fmtDate = (s) => (s ? String(s).slice(0, 10).split('-').reverse().join('/') : '—');
const fmtWhen = (iso) => {
  if (!iso) return 'nunca';
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  if (days <= 0) return 'hoje';
  if (days === 1) return 'ontem';
  return `há ${days} dias`;
};

/**
 * Tarefas da equipe: a gestora vê, por pessoa, o que está aberto, atrasado e feito,
 * cobra quem está atrasado (aviso no sino) e passa uma tarefa atrasada para outra pessoa.
 */
export default function TeamTasksView({ onNavigate }) {
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  const { isDark } = useTheme();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState(null);
  const [open, setOpen] = useState({});
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/crm/tasks/team-overview`, { headers: getAuthHeaders() });
      const j = await res.json();
      if (!res.ok || !j.success) throw new Error(j.error || 'Não foi possível carregar as tarefas da equipe.');
      setData(j.data);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [API_BASE_URL, getAuthHeaders]);

  useEffect(() => { load(); }, [load]);

  const flash = (msg, type = 'success') => { setBanner({ msg, type }); setTimeout(() => setBanner(null), 5000); };

  const nudge = async (p) => {
    setBusy(`nudge:${p.email}`);
    try {
      const res = await fetch(`${API_BASE_URL}/crm/tasks/team-overview/nudge`, {
        method: 'POST', headers: getAuthHeaders(), body: JSON.stringify({ email: p.email }),
      });
      const j = await res.json();
      if (!res.ok || !j.success) throw new Error(j.error || 'Não foi possível cobrar.');
      flash(j.data.sent ? `${p.name} recebeu o aviso no sino.` : `${p.name} já foi cobrada nesta hora.`, j.data.sent ? 'success' : 'info');
    } catch (e) {
      flash(e.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const reassign = async (task, toEmail) => {
    const person = data?.people?.find((x) => x.email === toEmail);
    if (!person) return;
    setBusy(`task:${task.id}`);
    try {
      const res = await fetch(`${API_BASE_URL}/crm/tasks/${encodeURIComponent(task.id)}`, {
        method: 'PATCH', headers: getAuthHeaders(), body: JSON.stringify({ assigned_to: person.email, assigned_name: person.name }),
      });
      const j = await res.json();
      if (!res.ok || !j.success) throw new Error(j.error || 'Não foi possível passar a tarefa.');
      flash(`Tarefa passada para ${person.name}.`);
      await load();
    } catch (e) {
      flash(e.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const openTasks = (p, dueFilter = 'atrasadas') => {
    try { sessionStorage.setItem('athena_crm_tasks_preset', JSON.stringify({ assignedTo: p.email || 'all', dueFilter })); } catch (_) {}
    onNavigate?.('/tarefas');
  };

  const card = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  const sub = isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200';
  const btn = `px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${isDark ? 'border-slate-700 text-slate-200 hover:bg-slate-800' : 'border-slate-200 text-slate-700 hover:bg-slate-100'}`;

  const people = data?.people || [];
  const team = people.filter((p) => p.email);
  const t = data?.totals || {};

  return (
    <div className="relative flex-1 min-h-0 overflow-y-auto">
    <div className="p-3 sm:p-6 space-y-4 max-w-6xl mx-auto w-full min-w-0 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-black flex items-center gap-2"><Users className="w-5 h-5 text-amber-500" aria-hidden="true" /> Tarefas da equipe</h1>
          <p className={`text-xs ${muted}`}>Quem está com tarefa atrasada, quanto cada um concluiu e o que cobrar hoje.</p>
        </div>
        <button type="button" onClick={load} disabled={loading} className={btn}>
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Atualizar
        </button>
      </div>

      {banner && (
        <p role="status" className={`text-xs font-bold flex items-center gap-2 ${banner.type === 'error' ? 'text-rose-400' : banner.type === 'info' ? 'text-amber-400' : 'text-emerald-500'}`}>
          {banner.type === 'error' ? <AlertCircle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />} {banner.msg}
        </p>
      )}
      {error && <p role="alert" className="text-xs text-rose-400 flex items-center gap-2"><AlertCircle className="w-4 h-4" /> {error}</p>}

      {data && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
          {[
            ['Abertas', t.abertas, ''],
            ['Atrasadas', t.atrasadas, t.atrasadas ? 'text-rose-500' : ''],
            ['Para hoje', t.hoje, ''],
            ['P0 abertas', t.p0, t.p0 ? 'text-rose-500' : ''],
            ['Feitas em 7 dias', t.feitas7d, 'text-emerald-500'],
          ].map(([label, v, cls]) => (
            <div key={label} className={`rounded-2xl border p-3 ${card}`}>
              <p className={`text-[11px] font-bold uppercase tracking-wider ${muted}`}>{label}</p>
              <p className={`text-2xl font-black ${cls}`}>{v ?? 0}</p>
            </div>
          ))}
        </div>
      )}

      {loading && !data && <p className={`text-xs flex items-center gap-2 ${muted}`}><Loader2 className="w-4 h-4 animate-spin" /> Carregando...</p>}

      <div className="space-y-3">
        {people.map((p) => {
          const key = p.email || '__sem__';
          const isOpen = open[key] ?? p.atrasadas > 0;
          const health = p.atrasadas === 0 ? 'border-l-emerald-500' : p.maiorAtraso > 7 ? 'border-l-rose-500' : 'border-l-amber-500';
          return (
            <section key={key} className={`rounded-2xl border border-l-4 min-w-0 ${health} ${card}`} aria-label={`Tarefas de ${p.name}`}>
              <div className="p-3 sm:p-4 flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-black truncate">
                    {p.name}{p.foraDaEquipe && <span className={`ml-2 text-[11px] font-bold ${muted}`}>(fora da equipe)</span>}
                  </h2>
                  <p className={`text-[11px] ${muted}`}>
                    Última tarefa concluída: {fmtWhen(p.ultimaConclusao)}
                    {p.maiorAtraso > 0 && <> · a mais atrasada está {p.maiorAtraso} {p.maiorAtraso === 1 ? 'dia' : 'dias'} vencida</>}
                  </p>
                </div>
                <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                  <div><dt className={`inline ${muted}`}>Abertas </dt><dd className="inline font-black">{p.abertas}</dd></div>
                  <div><dt className={`inline ${muted}`}>Atrasadas </dt><dd className={`inline font-black ${p.atrasadas ? 'text-rose-500' : ''}`}>{p.atrasadas}</dd></div>
                  <div><dt className={`inline ${muted}`}>Hoje </dt><dd className="inline font-black">{p.hoje}</dd></div>
                  <div><dt className={`inline ${muted}`}>Aguardando cliente </dt><dd className="inline font-black">{p.aguardando}</dd></div>
                  <div><dt className={`inline ${muted}`}>Feitas hoje / 7 dias </dt><dd className="inline font-black text-emerald-500">{p.feitasHoje} / {p.feitas7d}</dd></div>
                </dl>
                <div className="flex flex-wrap gap-2">
                  {p.email && (
                    <button type="button" className={btn} disabled={busy === `nudge:${p.email}` || (p.atrasadas + p.hoje === 0)} onClick={() => nudge(p)}
                      title="Manda um aviso no sino da pessoa com o que está atrasado e para hoje">
                      {busy === `nudge:${p.email}` ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bell className="w-3.5 h-3.5" />} Cobrar
                    </button>
                  )}
                  <button type="button" className={btn} onClick={() => openTasks(p, p.atrasadas ? 'atrasadas' : 'all')} disabled={!p.email}>
                    <ListChecks className="w-3.5 h-3.5" /> Ver tarefas
                  </button>
                  {p.tarefasAtrasadas.length > 0 && (
                    <button type="button" className={btn} aria-expanded={isOpen} onClick={() => setOpen({ ...open, [key]: !isOpen })}>
                      {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />} Atrasadas
                    </button>
                  )}
                </div>
              </div>

              {isOpen && p.tarefasAtrasadas.length > 0 && (
                <div className={`mx-3 mb-3 sm:mx-4 sm:mb-4 rounded-xl border overflow-x-auto ${sub}`}>
                  <table className="hidden sm:table w-full text-xs">
                    <caption className="sr-only">Tarefas atrasadas de {p.name}</caption>
                    <thead>
                      <tr className={`text-left ${muted}`}>
                        <th className="p-2">Cliente / tarefa</th><th className="p-2">Tipo</th><th className="p-2">Venceu</th><th className="p-2">Atraso</th><th className="p-2">Passar para</th>
                      </tr>
                    </thead>
                    <tbody>
                      {p.tarefasAtrasadas.map((tk) => (
                        <tr key={tk.id} className={`border-t ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
                          <td className="p-2">
                            <span className="font-bold">{tk.customer_name || '—'}</span>
                            <span className={`block ${muted}`}>{tk.priority === 'P0' && <AlertTriangle className="inline w-3 h-3 text-rose-500 mr-1" aria-label="P0" />}{tk.title}</span>
                          </td>
                          <td className="p-2">{CATEGORY_LABEL[tk.task_category] || tk.task_category}</td>
                          <td className="p-2">{fmtDate(tk.due_date)}</td>
                          <td className={`p-2 font-black ${tk.dias_atraso > 7 ? 'text-rose-500' : 'text-amber-500'}`}>{tk.dias_atraso}d</td>
                          <td className="p-2">
                            <label className="sr-only" htmlFor={`re-${tk.id}`}>Passar a tarefa para</label>
                            <div className="flex items-center gap-1">
                              <ArrowRightLeft className={`w-3.5 h-3.5 ${muted}`} aria-hidden="true" />
                              <select id={`re-${tk.id}`} defaultValue="" disabled={busy === `task:${tk.id}`}
                                onChange={(e) => e.target.value && reassign(tk, e.target.value)}
                                className={`rounded-lg px-2 py-1 border text-xs ${isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'}`}>
                                <option value="">Escolher...</option>
                                {team.filter((x) => x.email !== p.email && !x.foraDaEquipe).map((x) => <option key={x.email} value={x.email}>{x.name}</option>)}
                              </select>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <ul className="sm:hidden divide-y divide-slate-500/20" aria-label={`Tarefas atrasadas de ${p.name}`}>
                    {p.tarefasAtrasadas.map((tk) => (
                      <li key={tk.id} className="p-3 space-y-2 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-bold break-words">{tk.customer_name || '—'}</p>
                            <p className={`break-words ${muted}`}>{tk.priority === 'P0' && <AlertTriangle className="inline w-3 h-3 text-rose-500 mr-1" aria-label="P0" />}{tk.title}</p>
                          </div>
                          <span className={`shrink-0 font-black ${tk.dias_atraso > 7 ? 'text-rose-500' : 'text-amber-500'}`}>{tk.dias_atraso}d</span>
                        </div>
                        <p className={muted}>{CATEGORY_LABEL[tk.task_category] || tk.task_category} · venceu {fmtDate(tk.due_date)}</p>
                        <div className="flex items-center gap-2">
                          <label className={`shrink-0 ${muted}`} htmlFor={`re-m-${tk.id}`}>Passar para</label>
                          <select id={`re-m-${tk.id}`} defaultValue="" disabled={busy === `task:${tk.id}`}
                            onChange={(e) => e.target.value && reassign(tk, e.target.value)}
                            className={`flex-1 min-w-0 rounded-lg px-2 py-1.5 border text-xs ${isDark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200'}`}>
                            <option value="">Escolher...</option>
                            {team.filter((x) => x.email !== p.email && !x.foraDaEquipe).map((x) => <option key={x.email} value={x.email}>{x.name}</option>)}
                          </select>
                        </div>
                      </li>
                    ))}
                  </ul>
                  {p.atrasadas > p.tarefasAtrasadas.length && (
                    <p className={`p-2 text-[11px] ${muted}`}>Mostrando as {p.tarefasAtrasadas.length} mais antigas de {p.atrasadas}. Use "Ver tarefas" para a lista completa.</p>
                  )}
                </div>
              )}
            </section>
          );
        })}
        {data && people.length === 0 && <p className={`text-xs ${muted}`}>Nenhuma tarefa na equipe.</p>}
      </div>
    </div>
    </div>
  );
}
