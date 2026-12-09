import React, { useCallback, useEffect, useState } from 'react';
import { Star, Ban, AlertTriangle } from 'lucide-react';
import { c2, useUi, Drawer, Section, Empty, ErrorBox, AbcBadge, PriorityBadge, brl, brl2, fdate, PRIORITY_LABELS } from './shared';

const MOD = { distribuicao: 'Distribuição', representacao: 'Representação', ambos: 'Distribuição + Representação' };
const PREF = { permitido: 'Contato permitido', restrito: 'Restrito (sem ofertas)', nao_contatar: 'Não contatar' };

/** Ficha resumida do cliente (seção 04 do plano): compras, ABC/RFV, prioridade, equipamentos, necessidades e pendências. */
export default function CustomerDrawer({ customerId, onClose, onChanged }) {
  const ui = useUi();
  const [s, setS] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ summary: '', is_issue: false, product: '', estimated_value: '', desired_date: '', type: '', brand: '', model: '' });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const load = useCallback(async () => {
    try { setS(await c2(`/customers/${customerId}/summary`)); } catch (e) { setError(e.message); }
  }, [customerId]);
  useEffect(() => { load(); }, [load]);

  const act = async (fn, reset) => {
    setBusy(true); setError('');
    try { await fn(); if (reset) setForm((f) => ({ ...f, ...reset })); await load(); onChanged?.(); } catch (e) { setError(e.message); }
    setBusy(false);
  };

  if (!s) return <Drawer title="Carregando ficha…" onClose={onClose}><ErrorBox error={error} /></Drawer>;
  const c = s.customer; const m = s.metrics;
  const doc = c.document_norm ? `${c.document_norm}${c.document_valid ? '' : ' (documento inválido — revisar)'}` : 'sem documento';

  return (
    <Drawer title={c.fantasy_name || c.name} subtitle={`${doc} · ${[c.city, c.state].filter(Boolean).join('/') || '—'} · ${c.phone || 'sem telefone'}`} onClose={onClose} width="max-w-3xl">
      <div className="flex flex-wrap items-center gap-2">
        <AbcBadge abc={m?.abc} />
        {m && <span className={`px-2 py-1 rounded-lg text-[11px] font-black ${ui.ghost}`}>RFV {m.rfv_code}</span>}
        {m && <PriorityBadge p={m.priority} />}
        {m && <span className={`text-[11px] font-bold ${ui.muted}`}>{PRIORITY_LABELS[m.priority]}</span>}
        {c.is_strategic && <span className="px-2 py-1 rounded-lg text-[11px] font-black bg-amber-500/20 text-amber-300"><Star className="w-3 h-3 inline mr-1" />Estratégico</span>}
        {c.contact_preference === 'nao_contatar' && <span className="px-2 py-1 rounded-lg text-[11px] font-black bg-red-500/20 text-red-300"><Ban className="w-3 h-3 inline mr-1" />Não contatar</span>}
      </div>

      {s.open_issues.length > 0 && (
        <div className="px-3 py-2 rounded-xl text-xs font-bold bg-red-500/10 border border-red-500/40 text-red-300">
          <AlertTriangle className="w-4 h-4 inline mr-1" />{s.open_issues.length} pendência(s) aberta(s): ofertas bloqueadas até resolver.
          {s.open_issues.map((i) => (
            <div key={i.id} className="mt-1 flex items-center gap-2 font-medium">
              <span className="flex-1">• {i.summary}</span>
              <button type="button" disabled={busy} className={`${ui.btn} ${ui.ghost} !py-1`}
                onClick={() => { const r = window.prompt('Como a pendência foi resolvida?'); if (r) act(() => c2(`/interactions/${i.id}/resolve`, { method: 'POST', body: { resolution: r } })); }}>
                Resolver
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
        <Kpi label="Total comprado" value={brl(m?.total_value)} />
        <Kpi label="Distribuição" value={brl(m?.total_distribuicao)} />
        <Kpi label="Representação" value={brl(m?.total_representacao)} />
        <Kpi label="Ticket médio" value={brl(m?.ticket)} />
        <Kpi label="Pedidos" value={m?.orders_count ?? 0} />
        <Kpi label="1ª compra" value={fdate(m?.first_order_at)} />
        <Kpi label="Última compra" value={fdate(m?.last_order_at)} />
        <Kpi label="Dias sem comprar" value={m?.days_since_last ?? '—'} />
      </div>
      <div className={`text-[11px] ${ui.muted}`}>Origem: <b>{MOD[m?.modality_mix] || '—'}</b> · Frequência: <b>{m?.frequency_type || '—'}</b> · Tarefas abertas: <b>{s.open_tasks}</b>
        {s.next_task && <> · Próxima: <b>{s.next_task.title}</b> em {fdate(s.next_task.due_at)}</>}</div>

      <Section title="Preferências de contato">
        <div className="flex flex-wrap gap-2">
          {Object.entries(PREF).map(([k, v]) => (
            <button key={k} type="button" disabled={busy}
              onClick={() => (k !== 'nao_contatar' || window.confirm('Marcar como "não contatar"? As tarefas de contato abertas serão canceladas.'))
                && act(() => c2(`/customers/${c.id}/contact`, { method: 'PATCH', body: { contact_preference: k } }))}
              className={`${ui.btn} ${(c.contact_preference || 'permitido') === k ? ui.primary : ui.ghost}`}>{v}</button>
          ))}
          <button type="button" disabled={busy} onClick={() => act(() => c2(`/customers/${c.id}/contact`, { method: 'PATCH', body: { is_strategic: !c.is_strategic } }))}
            className={`${ui.btn} ${c.is_strategic ? ui.primary : ui.ghost}`}><Star className="w-3 h-3 inline mr-1" />{c.is_strategic ? 'Estratégico' : 'Marcar como estratégico'}</button>
        </div>
      </Section>

      <Section title={`Compras (${s.orders.length})`}>
        {s.orders.length === 0 ? <Empty>Sem pedidos registrados.</Empty> : (
          <table className="w-full text-xs">
            <thead><tr className={`text-left text-[10px] uppercase ${ui.muted}`}><th className="py-1">Data</th><th>Modalidade</th><th>Fornecedor</th><th>Origem</th><th className="text-right">Valor líquido</th><th className="text-right">Status</th></tr></thead>
            <tbody>
              {s.orders.map((o) => (
                <tr key={o.id} className={ui.row}>
                  <td className="py-1.5">{fdate(o.ordered_at)}</td>
                  <td>{MOD[o.modality] || o.modality}</td>
                  <td>{o.supplier}</td>
                  <td className={ui.muted}>{o.source}{o.external_id ? ` #${o.external_id}` : ''}{o.is_historical ? ' · histórico' : ''}</td>
                  <td className={`text-right font-bold ${ui.strong}`}>{brl2(o.net_value)}</td>
                  <td className="text-right">{o.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <div className="grid md:grid-cols-2 gap-3">
        <Section title="Equipamentos do cliente">
          {s.equipments.length === 0 ? <Empty>Nenhum equipamento mapeado.</Empty> : s.equipments.map((e) => (
            <div key={e.id} className="text-xs py-1">• <b>{e.type}</b> {[e.brand, e.model].filter(Boolean).join(' ')} {e.quantity > 1 ? `×${e.quantity}` : ''}</div>
          ))}
          <div className="grid grid-cols-3 gap-1.5 mt-2">
            <input placeholder="Tipo *" value={form.type} onChange={set('type')} className={ui.input} />
            <input placeholder="Marca" value={form.brand} onChange={set('brand')} className={ui.input} />
            <input placeholder="Modelo" value={form.model} onChange={set('model')} className={ui.input} />
          </div>
          <button type="button" disabled={busy || !form.type} className={`${ui.btn} ${ui.ghost} mt-2`}
            onClick={() => act(() => c2(`/customers/${c.id}/equipments`, { method: 'POST', body: { type: form.type, brand: form.brand, model: form.model } }), { type: '', brand: '', model: '' })}>
            Adicionar equipamento</button>
        </Section>
        <Section title="Necessidades em aberto">
          {s.needs.length === 0 ? <Empty>Nenhuma necessidade aberta.</Empty> : s.needs.map((n) => (
            <div key={n.id} className="text-xs py-1">• <b>{n.product}</b> {n.estimated_value ? `· ${brl(n.estimated_value)}` : ''} {n.desired_date ? `· até ${fdate(n.desired_date)}` : ''} <span className={ui.muted}>({n.status})</span></div>
          ))}
          <div className="grid grid-cols-3 gap-1.5 mt-2">
            <input placeholder="Produto *" value={form.product} onChange={set('product')} className={ui.input} />
            <input placeholder="Valor est." type="number" value={form.estimated_value} onChange={set('estimated_value')} className={ui.input} />
            <input type="date" value={form.desired_date} onChange={set('desired_date')} className={ui.input} />
          </div>
          <button type="button" disabled={busy || !form.product} className={`${ui.btn} ${ui.ghost} mt-2`}
            onClick={() => act(() => c2(`/customers/${c.id}/needs`, { method: 'POST', body: {
              product: form.product, estimated_value: form.estimated_value ? Number(form.estimated_value) : undefined, desired_date: form.desired_date || undefined } }),
            { product: '', estimated_value: '', desired_date: '' })}>Registrar necessidade</button>
        </Section>
      </div>

      <Section title="Registrar interação">
        {s.last_interaction && <div className={`text-[11px] mb-2 ${ui.muted}`}>Última: {fdate(s.last_interaction.occurred_at)} — {s.last_interaction.summary}</div>}
        <textarea rows={2} placeholder="Resumo do contato" value={form.summary} onChange={set('summary')} className={ui.input} />
        <label className="flex items-center gap-2 text-xs font-bold mt-2 cursor-pointer">
          <input type="checkbox" checked={form.is_issue} onChange={set('is_issue')} /> É uma pendência (cria tarefa P0 e bloqueia ofertas)
        </label>
        <button type="button" disabled={busy || !form.summary.trim()} className={`${ui.btn} ${ui.primary} mt-2`}
          onClick={() => act(() => c2(`/customers/${c.id}/interactions`, { method: 'POST', body: { summary: form.summary, is_issue: form.is_issue, channel: 'whatsapp' } }),
            { summary: '', is_issue: false })}>Salvar interação</button>
      </Section>
      <ErrorBox error={error} />
    </Drawer>
  );
}

function Kpi({ label, value }) {
  const ui = useUi();
  return (
    <div className={`p-3 rounded-xl ${ui.soft}`}>
      <div className={`text-[10px] uppercase font-extrabold ${ui.muted}`}>{label}</div>
      <div className={`text-sm font-black mt-0.5 ${ui.strong}`}>{value}</div>
    </div>
  );
}
