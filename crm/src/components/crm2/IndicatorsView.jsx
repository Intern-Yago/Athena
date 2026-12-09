import React, { useEffect, useState } from 'react';
import { c2, useUi, Stat, Section, Empty, ErrorBox, brl, fdatetime } from './shared';

const RECENCY_ORDER = ['0-30', '31-90', '91-180', '181-365', '366+'];
const MIX = { distribuicao: 'Só distribuição', representacao: 'Só representação', ambos: 'As duas' };

/** Indicadores gerenciais (seção 10 do plano). */
export default function IndicatorsView() {
  const ui = useUi();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { c2('/indicators').then(setD).catch((e) => setError(e.message)); }, []);
  if (error) return <ErrorBox error={error} />;
  if (!d) return <Empty>Calculando indicadores…</Empty>;

  const v = d.volume || {};
  const t = d.tasks || {};
  const rec = [...(d.recency || [])].sort((a, b) => RECENCY_ORDER.indexOf(a.band) - RECENCY_ORDER.indexOf(b.band));
  const totalCustomers = (d.abc || []).reduce((s, r) => s + r.customers, 0);

  return (
    <div className="space-y-4 max-w-6xl mx-auto">
      <div className={`text-[11px] ${ui.muted}`}>Fotografia calculada em {fdatetime(d.reference_at)} · valores líquidos (bruto − desconto − devolução)</div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
        <Stat label="Volume total" value={brl(v.total?.volume)} hint={`${v.total?.orders ?? 0} pedidos · ${v.total?.buyers ?? 0} compradores`} tone="amber" />
        <Stat label="Distribuição" value={brl(v.distribuicao?.volume)} hint={`${v.distribuicao?.orders ?? 0} pedidos · ticket ${brl(v.distribuicao?.ticket)}`} />
        <Stat label="Representação" value={brl(v.representacao?.volume)} hint={`${v.representacao?.orders ?? 0} pedidos · ticket ${brl(v.representacao?.ticket)}`} />
        <Stat label="Recompra" value={`${d.rebuy?.pct ?? 0}%`} hint={`${d.rebuy?.rebuyers ?? 0} de ${d.rebuy?.buyers ?? 0} compraram 2+ vezes`} tone="green" />
        <Stat label="Tarefas concluídas" value={`${t.done ?? 0}/${t.total ?? 0}`} hint={`${t.answered ?? 0} com resposta`} />
        <Stat label="Tarefas atrasadas" value={t.overdue ?? 0} tone={t.overdue ? 'danger' : 'default'} />
        <Stat label="Pendências abertas" value={d.open_issues ?? 0} tone={d.open_issues ? 'danger' : 'default'} />
        <Stat label="Demanda mapeada" value={brl(d.demand?.estimated)} hint={`${d.demand?.open_needs ?? 0} necessidades abertas`} tone="sky" />
        <Stat label="Conversão comercial" value={d.conversion?.pct === null || d.conversion?.pct === undefined ? '—' : `${d.conversion.pct}%`} hint={`${d.conversion?.won ?? 0} ganhas de ${d.conversion?.closed ?? 0} fechadas`} />
        <Stat label="Clientes reativados" value={d.reactivated_customers ?? 0} hint="voltaram a comprar após o Reconecta" tone="green" />
      </div>

      <div className="grid md:grid-cols-2 gap-3">
        <Section title="Curva ABC">
          {(d.abc || []).map((r) => (
            <Bar key={r.abc} label={`Curva ${r.abc}`} value={r.volume} max={v.total?.volume || 1}
              text={`${r.customers} clientes (${totalCustomers ? Math.round(100 * r.customers / totalCustomers) : 0}%) · ${brl(r.volume)}`} />
          ))}
        </Section>
        <Section title="Recência da última compra">
          {rec.map((r) => {
            const max = Math.max(...rec.map((x) => x.customers), 1);
            return <Bar key={r.band} label={`${r.band} dias`} value={r.customers} max={max} text={`${r.customers} clientes`}
              tone={r.band === '0-30' || r.band === '31-90' ? 'bg-emerald-500' : r.band === '91-180' ? 'bg-amber-500' : 'bg-red-500'} />;
          })}
        </Section>
        <Section title="Frequência">
          {(d.frequency || []).map((r) => (
            <Bar key={r.frequency_type} label={r.frequency_type === 'unica' ? 'Compra única' : 'Recorrente'} value={r.customers} max={totalCustomers || 1} text={`${r.customers} clientes`} />
          ))}
        </Section>
        <Section title="Mix de modalidades">
          {(d.modality_mix || []).map((r) => (
            <Bar key={r.modality_mix} label={MIX[r.modality_mix] || r.modality_mix} value={r.customers} max={totalCustomers || 1} text={`${r.customers} clientes`} />
          ))}
        </Section>
      </div>
    </div>
  );
}

function Bar({ label, value, max, text, tone = 'bg-amber-500' }) {
  const ui = useUi();
  const pct = Math.max(2, Math.round((100 * Number(value || 0)) / Number(max || 1)));
  return (
    <div className="py-1.5">
      <div className="flex justify-between text-[11px] mb-1">
        <span className={`font-bold ${ui.strong}`}>{label}</span><span className={ui.muted}>{text}</span>
      </div>
      <div className={`h-2 rounded-full overflow-hidden ${ui.isDark ? 'bg-slate-800' : 'bg-slate-200'}`}>
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.min(pct, 100)}%` }} />
      </div>
    </div>
  );
}
