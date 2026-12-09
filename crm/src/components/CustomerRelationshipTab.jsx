import React, { useEffect, useState } from 'react';
import { crmApiFetch } from '../utils/api';

const BRL = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const fmtDate = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '—');
const STATUS = { aberta: 'Em aberto', ganha: 'Ganha', perdida: 'Perdida' };
const ORIGIN = { handoff_pos_venda: 'Pós-venda', reconecta: 'Reconecta' };

/**
 * Aba "Pós-venda & Necessidades" da ficha (Plano Diretor 04): próxima tarefa, pendências,
 * última interação, necessidades/oportunidades e venda cruzada sugerida.
 */
export default function CustomerRelationshipTab({ customerId, isDark }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!customerId) return undefined;
    let alive = true;
    setData(null);
    setError(false);
    crmApiFetch(`/crm/customers/${encodeURIComponent(customerId)}/relationship`)
      .then((r) => r.json())
      .then((j) => { if (alive) { if (j.success) setData(j.data); else setError(true); } })
      .catch(() => { if (alive) setError(true); });
    return () => { alive = false; };
  }, [customerId]);

  const card = `p-5 rounded-2xl border space-y-3 ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`;
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  const divide = isDark ? 'divide-slate-800' : 'divide-slate-200';

  if (error) return <p className="p-8 text-center text-xs text-rose-400">Não foi possível carregar o pós-venda deste cliente.</p>;
  if (!data) return <p className={`p-8 text-center text-xs ${muted}`}>Carregando pós-venda e necessidades…</p>;

  const today = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  const cs = data.crossSell;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <section className={card}>
        <h3 className="text-sm font-black">Próximas tarefas</h3>
        {data.openTasks.length === 0 ? (
          <p className={`text-xs ${muted}`}>Nenhuma tarefa em aberto para este cliente.</p>
        ) : (
          <ul className={`divide-y ${divide}`}>
            {data.openTasks.map((t) => {
              const due = String(t.due_date || '').slice(0, 10);
              return (
                <li key={t.id} className="py-2 text-xs flex justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold truncate">{t.title}</p>
                    <p className={`truncate ${muted}`}>{t.owner || 'sem responsável'} · {t.priority}</p>
                  </div>
                  <span className={`shrink-0 tabular-nums ${due && due < today ? 'text-rose-400 font-bold' : muted}`}>
                    {fmtDate(due)}{due && due < today ? ' · atrasada' : ''}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className={card}>
        <h3 className="text-sm font-black">Pendências e última interação</h3>
        {data.openIssues.length === 0 ? (
          <p className={`text-xs ${muted}`}>Nenhuma pendência de atendimento aberta.</p>
        ) : (
          <ul className={`divide-y ${divide}`}>
            {data.openIssues.map((i) => (
              <li key={i.id} className="py-2 text-xs">
                <p className="font-semibold text-rose-400">{i.summary}</p>
                <p className={muted}>{fmtDate(i.occurred_at)} · {i.author_name || '—'}</p>
              </li>
            ))}
          </ul>
        )}
        <div className={`pt-3 border-t text-xs ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
          <p className={muted}>Última interação</p>
          {data.lastInteraction ? (
            <p className="mt-0.5">{data.lastInteraction.summary} <span className={muted}>· {fmtDate(data.lastInteraction.occurred_at)} · {data.lastInteraction.author_name || '—'}</span></p>
          ) : (
            <p className={`mt-0.5 ${muted}`}>Nenhuma interação registrada.</p>
          )}
        </div>
      </section>

      <section className={`${card} lg:col-span-2`}>
        <h3 className="text-sm font-black">Necessidades e oportunidades</h3>
        {data.opportunities.length === 0 ? (
          <p className={`text-xs ${muted}`}>Nenhuma necessidade mapeada. Elas entram pelo botão Handoff na Central de Tarefas.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className={muted}>
                <tr className="text-left">
                  <th className="py-1.5 pr-3 font-semibold">Produto</th>
                  <th className="py-1.5 pr-3 font-semibold">Qtd.</th>
                  <th className="py-1.5 pr-3 font-semibold">Prazo</th>
                  <th className="py-1.5 pr-3 font-semibold">Valor</th>
                  <th className="py-1.5 pr-3 font-semibold">Responsável</th>
                  <th className="py-1.5 pr-3 font-semibold">Origem</th>
                  <th className="py-1.5 font-semibold">Situação</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${divide}`}>
                {data.opportunities.map((o) => (
                  <tr key={o.id}>
                    <td className="py-2 pr-3 font-semibold">{o.desired_product}</td>
                    <td className="py-2 pr-3 tabular-nums">{o.quantity}</td>
                    <td className="py-2 pr-3 tabular-nums">{fmtDate(o.expected_date)}</td>
                    <td className="py-2 pr-3 tabular-nums">{o.estimated_value != null ? BRL(o.estimated_value) : '—'}</td>
                    <td className="py-2 pr-3">{o.owner || '—'}</td>
                    <td className="py-2 pr-3">{ORIGIN[o.origin] || o.origin || '—'}</td>
                    <td className={`py-2 ${o.status === 'ganha' ? 'text-emerald-400' : o.status === 'perdida' ? 'text-rose-400' : ''}`}>
                      {STATUS[o.status] || o.status}{o.status === 'perdida' && o.loss_reason ? `: ${o.loss_reason}` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {cs && (cs.blocked || cs.suggestions?.length > 0 || cs.evoluiu) && (
        <section className={`${card} lg:col-span-2`}>
          <h3 className="text-sm font-black">Venda cruzada sugerida</h3>
          {cs.blocked ? (
            <p className="text-xs text-rose-400">{cs.blocked}</p>
          ) : (
            <ul className={`divide-y ${divide}`}>
              {cs.suggestions.map((sg) => (
                <li key={sg.base} className="py-2 text-xs">
                  <span className="font-semibold">{sg.ofertas.join(', ')}</span>
                  <span className={muted}> · tem {sg.base} ({sg.evidence === 'comprou' ? 'comprou conosco' : 'parque cadastrado'})</span>
                </li>
              ))}
              {cs.evoluiu && (
                <li className="py-2 text-xs">
                  <span className="font-semibold">{cs.evoluiu.oferta}</span>
                  <span className={muted}> · Athena Evoluiu: {cs.evoluiu.motivo}</span>
                </li>
              )}
            </ul>
          )}
          <p className={`text-xs ${muted}`}>Confirme a necessidade com o cliente antes de ofertar.</p>
        </section>
      )}
    </div>
  );
}
