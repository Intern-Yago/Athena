import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { X, FileSpreadsheet, Upload, Loader2, CheckCircle2, AlertCircle } from 'lucide-react';
import { readSpreadsheet, guessColumns, rowsToLeads, IMPORT_FIELDS } from '../utils/readSpreadsheet';

/**
 * Importar planilha (.xlsx ou .csv) como cards do funil, ex.: uma lista de distribuidoras.
 * O arquivo é lido no navegador; as colunas são reconhecidas pelo nome e podem ser trocadas
 * antes de importar. Cada linha passa pela mesma trava de duplicado do "Nova oportunidade".
 */
export default function ImportSpreadsheetModal({ isOpen, onClose, funnel, onImported }) {
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  const { isDark } = useTheme();
  const [file, setFile] = useState(null);
  const [sheet, setSheet] = useState(null);
  const [map, setMap] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (isOpen) { setFile(null); setSheet(null); setMap({}); setError(''); setBusy(false); setResult(null); }
  }, [isOpen]);

  if (!isOpen) return null;

  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  const box = isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200';
  const input = `w-full rounded-lg px-2 py-1.5 text-xs border focus:outline-none ${isDark ? 'bg-slate-950 border-slate-800 text-white focus:border-amber-400' : 'bg-white border-slate-200 text-slate-900 focus:border-amber-500'}`;

  const pickFile = async (f) => {
    setError(''); setSheet(null); setResult(null); setFile(f || null);
    if (!f) return;
    setBusy(true);
    try {
      const s = await readSpreadsheet(f);
      setSheet(s);
      setMap(guessColumns(s.headers));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const leads = sheet ? rowsToLeads(sheet.rows, map) : [];
  const withName = leads.filter((l) => (l.name || l.company || '').trim()).length;
  const canImport = sheet && (map.name >= 0 || map.company >= 0) && withName > 0 && !busy;

  const doImport = async () => {
    setBusy(true); setError('');
    try {
      const res = await fetch(`${API_BASE_URL}/crm/funnels/${funnel.id}/import`, {
        method: 'POST', headers: getAuthHeaders(), body: JSON.stringify({ rows: leads }),
      });
      const j = await res.json();
      if (!res.ok || !j.success) throw new Error(j.error || 'Falha ao importar.');
      setResult(j.data);
      if (j.data.created > 0) onImported?.(j.data);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-slate-950/80 backdrop-blur-xs flex items-start justify-center p-3 sm:p-6 overflow-y-auto" role="dialog" aria-modal="true" aria-labelledby="import-title">
      <div className={`w-full max-w-3xl rounded-3xl p-5 sm:p-6 shadow-2xl border my-auto ${isDark ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'}`}>
        <div className={`flex items-center justify-between pb-4 mb-4 border-b ${isDark ? 'border-slate-800' : 'border-slate-100'}`}>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 flex items-center justify-center">
              <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="import-title" className="text-sm sm:text-base font-black">Importar planilha no funil {funnel?.name}</h2>
              <p className={`text-xs ${muted}`}>Cada linha vira um card. Excel (.xlsx) ou CSV, com a primeira linha de cabeçalho.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className={`p-1.5 rounded-xl border cursor-pointer ${isDark ? 'bg-slate-950 text-slate-400 hover:text-white border-slate-800' : 'bg-slate-100 text-slate-500 hover:text-slate-800 border-slate-200'}`}>
            <X className="w-4 h-4" />
          </button>
        </div>

        {!result && (
          <label className={`flex flex-col items-center justify-center gap-2 p-5 rounded-2xl border-2 border-dashed cursor-pointer transition ${isDark ? 'border-slate-700 hover:border-amber-500/60' : 'border-slate-300 hover:border-amber-500'}`}>
            <Upload className="w-5 h-5 text-amber-500" aria-hidden="true" />
            <span className="text-xs font-bold">{file ? file.name : 'Escolher arquivo .xlsx ou .csv'}</span>
            <span className={`text-[11px] ${muted}`}>Colunas reconhecidas: nome, empresa, CNPJ/CPF, telefone, e-mail, endereço, cidade, valor, produto, etapa, observações</span>
            <input type="file" accept=".xlsx,.csv,.txt" className="sr-only" onChange={(e) => pickFile(e.target.files?.[0])} />
          </label>
        )}

        {busy && !result && (
          <p className={`mt-3 text-xs flex items-center gap-2 ${muted}`}><Loader2 className="w-3.5 h-3.5 animate-spin" /> {sheet ? 'Importando...' : 'Lendo a planilha...'}</p>
        )}
        {error && (
          <p className="mt-3 text-xs text-rose-400 flex items-start gap-2" role="alert"><AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" /> {error}</p>
        )}

        {sheet && !result && (
          <div className="mt-4 space-y-4">
            <div>
              <h3 className="text-xs font-black uppercase tracking-wider text-amber-500 mb-2">Colunas da planilha</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {IMPORT_FIELDS.map((f) => (
                  <label key={f.key} className="text-[11px] font-bold space-y-1">
                    <span className={muted}>{f.label}</span>
                    <select className={input} value={map[f.key] ?? -1} onChange={(e) => setMap({ ...map, [f.key]: Number(e.target.value) })}>
                      <option value={-1}>(não usar)</option>
                      {sheet.headers.map((h, i) => <option key={i} value={i}>{h || `Coluna ${i + 1}`}</option>)}
                    </select>
                  </label>
                ))}
              </div>
              {map.name < 0 && map.company < 0 && (
                <p className="mt-2 text-xs text-amber-400">Escolha qual coluna tem o nome do cliente ou da empresa.</p>
              )}
            </div>

            <div>
              <h3 className="text-xs font-black uppercase tracking-wider text-amber-500 mb-2">Prévia ({sheet.rows.length} linhas)</h3>
              <div className={`rounded-xl border overflow-x-auto ${box}`}>
                <table className="w-full text-[11px]">
                  <thead>
                    <tr className={muted}>
                      <th className="text-left p-2">Nome</th><th className="text-left p-2">Telefone</th><th className="text-left p-2">CNPJ/CPF</th><th className="text-left p-2">Produto</th><th className="text-left p-2">Etapa</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leads.slice(0, 5).map((l) => (
                      <tr key={l._line} className={`border-t ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
                        <td className="p-2">{l.name || l.company || <span className="text-rose-400">sem nome</span>}</td>
                        <td className="p-2">{l.phone || '—'}</td>
                        <td className="p-2">{l.document || '—'}</td>
                        <td className="p-2">{l.desired_product || '—'}</td>
                        <td className="p-2">{l.stage || (funnel?.stages?.[0]?.title ? `${funnel.stages[0].title} (1ª etapa)` : '—')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className={`mt-2 text-[11px] ${muted}`}>
                Quem já está neste funil (mesmo cliente ou telefone) é pulado. Cliente achado pelo CNPJ/CPF ou telefone fica ligado ao cadastro; os outros são cadastrados.
              </p>
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className={`px-3.5 py-2 rounded-xl border text-xs font-bold cursor-pointer ${isDark ? 'border-slate-700 text-slate-300' : 'border-slate-200 text-slate-700'}`}>Cancelar</button>
              <button type="button" disabled={!canImport} onClick={doImport} className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-black text-xs flex items-center gap-1.5 cursor-pointer">
                {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                Importar {withName} {withName === 1 ? 'linha' : 'linhas'}
              </button>
            </div>
          </div>
        )}

        {result && (
          <div className="space-y-3" role="status">
            <p className="text-sm font-bold flex items-center gap-2 text-emerald-500">
              <CheckCircle2 className="w-4 h-4" /> {result.created} {result.created === 1 ? 'card criado' : 'cards criados'} de {result.total} linhas.
            </p>
            {result.skipped?.length > 0 && (
              <div className={`rounded-xl border p-3 max-h-60 overflow-y-auto ${box}`}>
                <p className="text-xs font-bold mb-1.5">{result.skipped.length} {result.skipped.length === 1 ? 'linha não entrou' : 'linhas não entraram'}:</p>
                <ul className="space-y-1 text-[11px]">
                  {result.skipped.map((s) => (
                    <li key={s.line}><span className="font-mono text-amber-500">linha {s.line}</span>{s.name ? ` (${s.name})` : ''}: {s.reason}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex justify-end">
              <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs cursor-pointer">Fechar</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
