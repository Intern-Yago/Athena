import React, { useCallback, useEffect, useState } from 'react';
import { c2, qs, useUi, Section, Empty, ErrorBox, brl2, fdate, fdatetime } from './shared';

const OUTCOMES = [['revisao', 'Em revisão'], ['aceito', 'Aceitos'], ['duplicado', 'Duplicados'], ['rejeitado', 'Rejeitados']];

/** Revisão dos lotes importados: linhas com documento inválido, divergências e duplicidades ficam aqui para decisão humana. */
export default function ImportReview() {
  const ui = useUi();
  const [batches, setBatches] = useState([]);
  const [batch, setBatch] = useState(null);
  const [outcome, setOutcome] = useState('revisao');
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    c2('/imports').then((b) => { setBatches(b); setBatch((cur) => cur || b[0]?.id || null); }).catch((e) => setError(e.message));
  }, []);
  const loadRows = useCallback(async () => {
    if (!batch) return;
    try { setRows(await c2(`/imports/${batch}/rows${qs({ outcome })}`)); } catch (e) { setError(e.message); }
  }, [batch, outcome]);
  useEffect(() => { loadRows(); }, [loadRows]);

  const resolve = async (row) => {
    const r = window.prompt('Decisão sobre esta linha (ex.: "manter", "excluir pedido", "documento corrigido para …"):', row.resolution || '');
    if (!r) return;
    try { await c2(`/imports/rows/${row.id}/resolve`, { method: 'POST', body: { resolution: r } }); await loadRows(); } catch (e) { setError(e.message); }
  };
  const b = batches.find((x) => x.id === batch);
  const summary = b?.summary || {};

  return (
    <div className="space-y-4 max-w-6xl mx-auto">
      <ErrorBox error={error} />
      {batches.length === 0 ? <Empty>Nenhum lote importado.</Empty> : (
        <Section title="Lotes importados">
          <select value={batch || ''} onChange={(e) => setBatch(e.target.value)} className={ui.input}>
            {batches.map((x) => <option key={x.id} value={x.id}>{x.file_name} · {x.source} · {fdatetime(x.created_at)}</option>)}
          </select>
          {b && (
            <div className={`mt-2 text-[11px] ${ui.muted}`}>
              {summary.rows} linhas · {summary.aceito} aceitas · <b className="text-amber-400">{summary.revisao} em revisão</b> · {summary.duplicado} duplicadas · {summary.rejeitado} rejeitadas ·
              total da origem {brl2(summary.source_total)} · importado {brl2(summary.imported_total)} · sha256 {String(b.file_sha256 || '').slice(0, 12)}…
            </div>
          )}
        </Section>
      )}
      <div className="flex gap-2">
        {OUTCOMES.map(([k, v]) => <button key={k} type="button" onClick={() => setOutcome(k)} className={`${ui.btn} ${outcome === k ? ui.primary : ui.ghost}`}>{v}</button>)}
      </div>
      <div className={`rounded-2xl overflow-x-auto ${ui.card}`}>
        {rows.length === 0 ? <Empty>Nenhuma linha.</Empty> : (
          <table className="w-full text-xs min-w-[820px]">
            <thead><tr className={`text-left text-[10px] uppercase ${ui.muted}`}><th className="px-3 py-2">Linha</th><th>Cliente</th><th>Documento</th><th>Data</th><th className="text-right">Valor</th><th>Motivo</th><th>Decisão</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => {
                const raw = r.raw || {};
                return (
                  <tr key={r.id} className={ui.row}>
                    <td className="px-3 py-2 font-mono text-[10px]">{r.row_ref}</td>
                    <td className={`font-bold ${ui.strong}`}>{raw.customer_name}</td>
                    <td className="font-mono">{raw.document || '—'}</td>
                    <td>{fdate(raw.ordered_at)}</td>
                    <td className="text-right">{brl2(raw.value)}</td>
                    <td className="max-w-xs text-amber-300">{r.reason}</td>
                    <td className={ui.muted}>{r.resolution ? `${r.resolution} (${r.resolved_by || ''})` : '—'}</td>
                    <td className="pr-3"><button type="button" onClick={() => resolve(r)} className={`${ui.btn} ${ui.ghost} !py-1`}>{r.resolution ? 'Alterar' : 'Decidir'}</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
