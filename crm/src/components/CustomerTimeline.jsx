import React, { useEffect, useMemo, useState } from 'react';
import { ShoppingBag, Kanban, CheckCircle2, Circle, MessageSquare, Trophy, XCircle, ArrowRight } from 'lucide-react';
import { crmApiFetch } from '../utils/api';

/**
 * Linha do tempo da ficha: compras, cards de todos os funis, tarefas e anotações juntos (mais novo primeiro).
 * Cards em aberto ficam no topo, com o atalho para abrir o card no funil.
 */
const KINDS = {
  compra: { label: 'Compra', icon: ShoppingBag, tone: 'text-emerald-500 bg-emerald-500/10 border-emerald-500/30' },
  card: { label: 'Card', icon: Kanban, tone: 'text-sky-500 bg-sky-500/10 border-sky-500/30' },
  ganho: { label: 'Ganho', icon: Trophy, tone: 'text-emerald-500 bg-emerald-500/10 border-emerald-500/30' },
  perdido: { label: 'Perdido', icon: XCircle, tone: 'text-rose-500 bg-rose-500/10 border-rose-500/30' },
  tarefa: { label: 'Tarefa', icon: Circle, tone: 'text-amber-500 bg-amber-500/10 border-amber-500/30' },
  tarefa_feita: { label: 'Tarefa', icon: CheckCircle2, tone: 'text-slate-400 bg-slate-500/10 border-slate-500/30' },
  anotacao: { label: 'Anotação', icon: MessageSquare, tone: 'text-violet-400 bg-violet-500/10 border-violet-500/30' },
};
const FILTERS = [
  ['todos', 'Tudo'],
  ['compra', 'Compras'],
  ['card', 'Cards'],
  ['tarefa', 'Tarefas'],
  ['anotacao', 'Anotações'],
];
const group = (k) => (k === 'ganho' || k === 'perdido' ? 'card' : k === 'tarefa_feita' ? 'tarefa' : k);

const openLead = (ref) => window.dispatchEvent(new CustomEvent('crm:open-lead', { detail: { funnelId: ref.funnel_id, leadId: ref.lead_id } }));

function fmt(at) {
  if (!at) return '—';
  const d = new Date(at);
  const onlyDate = typeof at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(at);
  return onlyDate || (d.getUTCHours() === 0 && d.getUTCMinutes() === 0)
    ? d.toLocaleDateString('pt-BR', { timeZone: 'UTC' })
    : d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function CustomerTimeline({ customerId, isDark }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('todos');

  useEffect(() => {
    if (!customerId) return undefined;
    let alive = true;
    setData(null);
    setError('');
    crmApiFetch(`/crm/customers/${customerId}/timeline?_t=${Date.now()}`)
      .then((r) => r.json())
      .then((j) => { if (alive) (j.success ? setData(j.data) : setError(j.error || 'Não foi possível carregar.')); })
      .catch(() => alive && setError('Não foi possível carregar a linha do tempo.'));
    return () => { alive = false; };
  }, [customerId]);

  const events = useMemo(
    () => (data?.events || []).filter((e) => filter === 'todos' || group(e.kind) === filter),
    [data, filter]
  );

  const surface = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-xs';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  if (error) return <p className="text-sm text-rose-500">{error}</p>;
  if (!data) return <p className={`text-sm ${muted}`}>Carregando a linha do tempo...</p>;

  return (
    <div className="space-y-6">
      <div>
        <h3 className="font-black text-base tracking-tight">Linha do tempo do cliente</h3>
        <p className={`text-xs mt-0.5 ${muted}`}>Compras, cards de todos os funis, tarefas e anotações, do mais novo para o mais antigo.</p>
      </div>

      {data.open_cards.length > 0 && (
        <div className={`p-4 rounded-2xl border ${surface}`}>
          <h4 className="font-black text-xs uppercase tracking-wider text-sky-500 mb-2">Cards em aberto ({data.open_cards.length})</h4>
          <div className="flex flex-wrap gap-2">
            {data.open_cards.map((c) => (
              <button
                key={c.lead_id}
                type="button"
                onClick={() => openLead(c)}
                className="px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer bg-sky-500/10 hover:bg-sky-500/20 text-sky-500 border-sky-500/30"
                title="Abrir o card no funil"
              >
                {c.funnel_name}{c.stage_title ? ` · ${c.stage_title}` : ''} <ArrowRight className="w-3 h-3" />
              </button>
            ))}
          </div>
        </div>
      )}

      <div role="tablist" aria-label="Filtrar a linha do tempo" className="flex flex-wrap gap-1.5">
        {FILTERS.map(([id, label]) => {
          const n = id === 'todos' ? data.events.length : data.events.filter((e) => group(e.kind) === id).length;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={filter === id}
              onClick={() => setFilter(id)}
              className={`px-3 py-1 rounded-lg text-xs font-bold border cursor-pointer transition-colors ${filter === id
                ? 'bg-amber-500 text-slate-950 border-amber-500'
                : (isDark ? 'border-slate-800 text-slate-400 hover:text-white' : 'border-slate-200 text-slate-500 hover:text-slate-900')}`}
            >
              {label} ({n})
            </button>
          );
        })}
      </div>

      {events.length === 0 ? (
        <p className={`text-sm ${muted}`}>Nada por aqui ainda.</p>
      ) : (
        <ol className={`relative border-l pl-6 space-y-4 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
          {events.map((e, i) => {
            const k = KINDS[e.kind] || KINDS.anotacao;
            const Icon = k.icon;
            const clickable = Boolean(e.ref?.lead_id);
            const body = (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-md border ${k.tone}`}>{k.label}</span>
                  <span className={`text-[11px] ${muted}`}>{fmt(e.at)}</span>
                </div>
                <p className="text-sm font-semibold mt-1">{e.title}</p>
                {e.detail && <p className={`text-xs mt-0.5 ${muted}`}>{e.detail}</p>}
              </>
            );
            return (
              <li key={`${e.kind}-${i}`} className="relative">
                <span className={`absolute -left-[37px] top-0.5 w-6 h-6 rounded-full border flex items-center justify-center ${k.tone} ${isDark ? 'ring-4 ring-slate-950' : 'ring-4 ring-slate-50'}`}>
                  <Icon className="w-3.5 h-3.5" />
                </span>
                {clickable ? (
                  <button type="button" onClick={() => openLead(e.ref)} className={`w-full text-left p-3 rounded-xl border cursor-pointer transition-colors hover:border-amber-400 ${surface}`} title="Abrir o card no funil">
                    {body}
                  </button>
                ) : (
                  <div className={`p-3 rounded-xl border ${surface}`}>{body}</div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
