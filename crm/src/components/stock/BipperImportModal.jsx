import React, { useMemo, useState } from 'react';
import { Upload } from 'lucide-react';
import ModalShell from './ModalShell';
import { fmtQty } from './stockApi';

const STATUS = {
  novo: { label: 'Novo', cls: 'text-emerald-500', hint: 'entra no estoque com a quantidade contada' },
  ja_no_estoque: { label: 'Já no estoque', cls: 'text-sky-400', hint: 'mesmo código de barras ou SKU: não mexe' },
  ja_importado: { label: 'Já importado', cls: 'text-slate-400', hint: 'veio deste bipper antes: não mexe' },
  ambiguo: { label: 'Ambíguo', cls: 'text-amber-500', hint: 'precisa de decisão: fica de fora' },
};
const MATCH = { ean: 'pelo EAN', sku: 'pelo SKU', nome: 'pelo nome' };

/**
 * Importação do contagem.json do bipper. Primeiro sempre simula (nada é gravado) e mostra o que casa
 * com o Omie/estoque; só grava quando a gestão clica em "Aplicar".
 */
export default function BipperImportModal({ api, isDark, onClose, onApplied }) {
  const [fileName, setFileName] = useState('');
  const [data, setData] = useState(null);
  const [plan, setPlan] = useState(null);
  const [filter, setFilter] = useState('todos');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  const simulate = async (json) => {
    setBusy(true);
    setMsg('');
    try {
      const { data: r } = await api('/import-bipper', { method: 'POST', body: { data: json } });
      setPlan(r);
    } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  };

  const onFile = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setFileName(f.name);
    try {
      const json = JSON.parse(await f.text());
      setData(json);
      simulate(json);
    } catch (_) {
      setMsg('Arquivo inválido: escolha o contagem.json do bipper.');
    }
  };

  const apply = async () => {
    const n = plan?.summary?.novo || 0;
    if (!n) return;
    if (!window.confirm(`Criar ${n} produto(s) no estoque do CRM com ${fmtQty(plan.summary.unidades_novas)} unidade(s)? Os ambíguos e os que já existem ficam de fora.`)) return;
    setBusy(true);
    setMsg('');
    try {
      const { data: r } = await api('/import-bipper', { method: 'POST', body: { data, apply: true } });
      setMsg(`${r.created} produto(s) criados no estoque.`);
      onApplied?.();
      setPlan(r);
      const again = await api('/import-bipper', { method: 'POST', body: { data } });
      setPlan(again.data);
    } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  };

  const rows = useMemo(() => (plan?.rows || []).filter((r) => filter === 'todos' || r.status === filter), [plan, filter]);

  return (
    <ModalShell title="Importar contagem do bipper" isDark={isDark} onClose={onClose} wide>
      <div className="space-y-3">
        <p className={`text-xs ${muted}`}>
          Escolha o arquivo <span className="font-mono">contagem.json</span> da pasta do bipper. Primeiro é feita uma simulação: nada é gravado até você clicar em Aplicar.
          O casamento com o Omie usa o EAN e o SKU (só leitura; o estoque do Omie não é usado).
        </p>
        <label className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold border cursor-pointer ${isDark ? 'border-slate-700' : 'border-slate-300'}`}>
          <Upload className="w-3.5 h-3.5" /> {fileName || 'Escolher contagem.json'}
          <input type="file" accept=".json,application/json" onChange={onFile} className="hidden" />
        </label>
        {busy && <p className={`text-xs ${muted}`}>Processando…</p>}
        {msg && <p className="text-xs text-amber-500" role="status">{msg}</p>}

        {plan && (
          <>
            <div className="flex flex-wrap gap-1.5">
              {['todos', 'novo', 'ja_no_estoque', 'ja_importado', 'ambiguo'].map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFilter(k)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${filter === k ? 'bg-amber-500 text-slate-950 border-amber-500' : `${muted} ${isDark ? 'border-slate-700' : 'border-slate-300'}`}`}
                >
                  {k === 'todos' ? 'Todos' : STATUS[k].label} ({k === 'todos' ? plan.summary.total : plan.summary[k] || 0})
                </button>
              ))}
            </div>
            <p className={`text-[11px] ${muted}`}>
              {plan.summary.com_codigo_omie} com código Omie encontrado · {plan.summary.sem_codigo_barras} sem código de barras
              · {fmtQty(plan.summary.unidades_novas)} unidade(s) entrariam
            </p>
            <div className={`rounded-lg border overflow-x-auto max-h-[45vh] overflow-y-auto ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
              <table className="w-full text-xs">
                <thead className={`sticky top-0 ${isDark ? 'bg-slate-950 text-slate-400' : 'bg-slate-50 text-slate-600'}`}>
                  <tr>
                    <th className="p-2 text-left font-semibold">Situação</th>
                    <th className="p-2 text-left font-semibold">SKU</th>
                    <th className="p-2 text-left font-semibold">Produto</th>
                    <th className="p-2 text-left font-semibold">Omie</th>
                    <th className="p-2 text-right font-semibold">Qtd</th>
                    <th className="p-2 text-left font-semibold">Observações</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.bipper_id || r.sku} className={`border-t ${isDark ? 'border-slate-800' : 'border-slate-100'}`}>
                      <td className={`p-2 font-semibold whitespace-nowrap ${STATUS[r.status]?.cls}`} title={STATUS[r.status]?.hint}>{STATUS[r.status]?.label || r.status}</td>
                      <td className="p-2 font-mono text-[11px]">{r.sku || '—'}</td>
                      <td className="p-2">
                        <span className="block max-w-[260px] truncate">{r.name}</span>
                        <span className={`block font-mono text-[10px] ${muted}`}>{r.codes.join(', ') || 'sem código de barras'}</span>
                      </td>
                      <td className="p-2 text-[11px]">
                        {r.omie_code ? <><span className="font-mono">{r.omie_code}</span> <span className={muted}>{MATCH[r.match_by] || ''}</span></> : <span className={muted}>não achado</span>}
                        {r.sold ? <span className={`block text-[10px] ${muted}`}>{fmtQty(r.sold.units)} vendido(s) no CRM</span> : null}
                      </td>
                      <td className="p-2 text-right tabular-nums">{fmtQty(r.count)}</td>
                      <td className={`p-2 text-[11px] ${muted}`}>{r.issues.join('; ') || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className={`px-3 py-2 rounded-lg text-xs cursor-pointer ${muted}`}>Fechar</button>
              <button
                type="button"
                disabled={busy || !(plan.summary.novo > 0)}
                onClick={apply}
                className="px-3 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-slate-950 disabled:opacity-40 cursor-pointer"
              >
                Aplicar ({plan.summary.novo || 0} novos)
              </button>
            </div>
          </>
        )}
      </div>
    </ModalShell>
  );
}
