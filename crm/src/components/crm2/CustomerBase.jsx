import React, { useCallback, useEffect, useState } from 'react';
import { Search, Star, Ban } from 'lucide-react';
import { c2, qs, useUi, Empty, ErrorBox, AbcBadge, PriorityBadge, brl, fdate } from './shared';
import CustomerDrawer from './CustomerDrawer';

const EMPTY = { search: '', abc: '', recency: '', origin: '', frequency: '', priority: '', rfv: '', equipment: '', need: '' };
const PAGE = 50;

/** Base de compradores com filtros ABC/RFV, recência, origem, frequência, prioridade, equipamento e necessidade. */
export default function CustomerBase() {
  const ui = useUi();
  const [f, setF] = useState(EMPTY);
  const [applied, setApplied] = useState(EMPTY);
  const [sort, setSort] = useState('priority');
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setRows(await c2(`/customers${qs({ ...applied, sort, limit: PAGE, offset })}`)); } catch (e) { setError(e.message); }
    setLoading(false);
  }, [applied, sort, offset]);
  useEffect(() => { load(); }, [load]);

  const set = (k) => (e) => {
    const v = e.target.value;
    setF((x) => ({ ...x, [k]: v }));
    if (e.target.tagName === 'SELECT') { setOffset(0); setApplied((x) => ({ ...x, [k]: v })); }
  };
  const submit = (e) => { e.preventDefault(); setOffset(0); setApplied(f); };
  const total = rows[0] ? Number(rows[0].total_count) : 0;

  return (
    <div className="space-y-3 max-w-7xl mx-auto">
      <form onSubmit={submit} className={`p-3 rounded-2xl grid grid-cols-2 md:grid-cols-5 gap-2 ${ui.card}`}>
        <div className="col-span-2 relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-500" />
          <input placeholder="Nome, fantasia ou CPF/CNPJ" value={f.search} onChange={set('search')} className={`${ui.input} pl-8`} />
        </div>
        <select value={f.abc} onChange={set('abc')} className={ui.input}><option value="">Curva ABC</option><option>A</option><option>B</option><option>C</option></select>
        <select value={f.recency} onChange={set('recency')} className={ui.input}>
          <option value="">Recência</option><option value="0-30">0–30 dias</option><option value="31-90">31–90 dias</option>
          <option value="91-180">91–180 dias</option><option value="181-365">181–365 dias</option><option value="366+">+1 ano</option>
        </select>
        <select value={f.priority} onChange={set('priority')} className={ui.input}>
          <option value="">Prioridade</option><option value="0">P0 · Pendência/atraso</option><option value="1">P1 · A recorrente parado</option>
          <option value="2">P2 · Alto valor parado</option><option value="3">P3 · Recompra</option><option value="4">P4 · Recente</option>
        </select>
        <select value={f.origin} onChange={set('origin')} className={ui.input}>
          <option value="">Origem</option><option value="distribuicao">Distribuição</option><option value="representacao">Representação</option><option value="ambos">Ambas</option>
        </select>
        <select value={f.frequency} onChange={set('frequency')} className={ui.input}>
          <option value="">Frequência</option><option value="unica">Compra única</option><option value="recorrente">Recorrente</option>
        </select>
        <input placeholder="RFV (ex.: 155)" value={f.rfv} onChange={set('rfv')} className={ui.input} />
        <input placeholder="Equipamento" value={f.equipment} onChange={set('equipment')} className={ui.input} />
        <input placeholder="Necessidade" value={f.need} onChange={set('need')} className={ui.input} />
        <div className="col-span-2 md:col-span-5 flex flex-wrap items-center gap-2">
          <button type="submit" className={`${ui.btn} ${ui.primary}`}>Filtrar</button>
          <button type="button" onClick={() => { setF(EMPTY); setApplied(EMPTY); setOffset(0); }} className={`${ui.btn} ${ui.ghost}`}>Limpar</button>
          <div className="flex-1" />
          <span className={`text-[11px] font-bold ${ui.muted}`}>Ordenar:</span>
          <select value={sort} onChange={(e) => { setSort(e.target.value); setOffset(0); }} className={`${ui.input} !w-auto`}>
            <option value="priority">Prioridade</option><option value="value">Valor comprado</option><option value="recency">Compra mais recente</option><option value="name">Nome</option>
          </select>
        </div>
      </form>

      <ErrorBox error={error} />
      <div className={`rounded-2xl overflow-x-auto ${ui.card}`}>
        {loading ? <Empty>Carregando base…</Empty> : rows.length === 0 ? <Empty>Nenhum cliente com esses filtros.</Empty> : (
          <table className="w-full text-xs min-w-[860px]">
            <thead>
              <tr className={`text-left text-[10px] uppercase tracking-wider ${ui.muted}`}>
                <th className="px-3 py-2">Prio.</th><th>ABC</th><th>RFV</th><th>Cliente</th><th>Origem</th>
                <th className="text-right">Pedidos</th><th className="text-right">Total</th><th className="text-right">Última compra</th><th className="text-right pr-3">Dias</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} onClick={() => setOpenId(r.id)} className={`cursor-pointer ${ui.row}`}>
                  <td className="px-3 py-2"><PriorityBadge p={r.priority} /></td>
                  <td><AbcBadge abc={r.abc} /></td>
                  <td className="font-mono font-bold">{r.rfv_code}</td>
                  <td className="max-w-xs">
                    <div className={`font-bold truncate ${ui.strong}`}>
                      {r.is_strategic && <Star className="w-3 h-3 inline mr-1 text-amber-400" />}
                      {r.contact_preference === 'nao_contatar' && <Ban className="w-3 h-3 inline mr-1 text-red-400" />}
                      {r.fantasy_name || r.name}
                    </div>
                    <div className={`text-[10px] ${ui.muted}`}>{r.document_norm || 'sem documento'}{r.document_valid === false && r.document_norm ? ' · inválido' : ''}</div>
                  </td>
                  <td className={ui.muted}>{r.modality_mix}</td>
                  <td className="text-right">{r.orders_count}</td>
                  <td className={`text-right font-bold ${ui.strong}`}>{brl(r.total_value)}</td>
                  <td className="text-right">{fdate(r.last_order_at)}</td>
                  <td className={`text-right pr-3 font-bold ${Number(r.days_since_last) > 180 ? 'text-red-400' : Number(r.days_since_last) > 90 ? 'text-amber-400' : 'text-emerald-400'}`}>{r.days_since_last}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="flex items-center justify-between">
        <span className={`text-[11px] font-bold ${ui.muted}`}>{total} cliente(s) · mostrando {rows.length ? offset + 1 : 0}–{offset + rows.length}</span>
        <div className="flex gap-2">
          <button type="button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))} className={`${ui.btn} ${ui.ghost}`}>Anterior</button>
          <button type="button" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)} className={`${ui.btn} ${ui.ghost}`}>Próxima</button>
        </div>
      </div>
      {openId && <CustomerDrawer customerId={openId} onClose={() => setOpenId(null)} onChanged={load} />}
    </div>
  );
}
