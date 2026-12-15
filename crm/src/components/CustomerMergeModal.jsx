import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { GitMerge, X, Loader2, Search, AlertTriangle, CheckCircle2, History, Undo2, Plus, Trash2 } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';

/**
 * Unificar cadastros repetidos (só admin/gestão).
 * Abas: Possíveis duplicados (sugestões) · Escolher manualmente · Histórico (com Desfazer).
 * Comparação lado a lado: escolhe o cadastro que fica e, campo por campo, qual valor manter.
 */
const REF_LABELS = {
  crm_orders: 'pedidos', crm_leads: 'cards', crm_tasks: 'tarefas', crm_customer_history: 'histórico',
  crm_interactions: 'interações', crm_opportunities: 'oportunidades', crm_kommo_analyzed_talks: 'conversas',
  crm_vouchers: 'vouchers', crm_appointments: 'agendamentos', crm_sector_tickets: 'chamados',
};
const fmtDate = (d) => (d ? new Date(d).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const digits = (s) => String(s || '').replace(/\D/g, '');
const show = (v) => {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return v.slice(0, 10).split('-').reverse().join('/');
  return String(v);
};

export default function CustomerMergeModal({ isOpen, onClose, onMerged }) {
  const { isDark } = useTheme();
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  const [tab, setTab] = useState('duplicates');
  const [groups, setGroups] = useState(null);
  const [history, setHistory] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null); // { text, mergeId }

  // Escolha manual
  const [term, setTerm] = useState('');
  const [results, setResults] = useState([]);
  const [picked, setPicked] = useState([]); // [{ id, name }]

  // Comparação
  const [preview, setPreview] = useState(null);
  const [keepId, setKeepId] = useState('');
  const [fieldSrc, setFieldSrc] = useState({});
  const [confirming, setConfirming] = useState(false);

  const api = useCallback(async (path, opts = {}) => {
    const res = await fetch(`${API_BASE_URL}/crm${path}`, {
      ...opts,
      headers: { 'Content-Type': 'application/json', ...getAuthHeaders(), ...(opts.headers || {}) },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.success === false) throw new Error(json.error || `Erro ${res.status}`);
    return json.data;
  }, [API_BASE_URL, getAuthHeaders]);

  const loadGroups = useCallback(async () => {
    setGroups(null);
    try { setGroups(await api('/customer-merge/duplicates?limit=200')); } catch (e) { setError(e.message); setGroups([]); }
  }, [api]);
  const loadHistory = useCallback(async () => {
    setHistory(null);
    try { setHistory(await api('/customer-merge/history?limit=30')); } catch (e) { setError(e.message); setHistory([]); }
  }, [api]);

  useEffect(() => {
    if (!isOpen) return;
    setError(''); setNotice(null); setPreview(null); setConfirming(false);
    loadGroups();
  }, [isOpen, loadGroups]);
  useEffect(() => { if (isOpen && tab === 'history') loadHistory(); }, [isOpen, tab, loadHistory]);

  // Busca manual (debounce)
  useEffect(() => {
    if (!isOpen || tab !== 'manual' || term.trim().length < 2) { setResults([]); return undefined; }
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/crm/customers?search=${encodeURIComponent(term.trim())}&page=1&limit=15`, { headers: getAuthHeaders() });
        const j = await res.json();
        setResults(j.customers || j.data?.customers || []);
      } catch (_) { setResults([]); }
    }, 300);
    return () => clearTimeout(t);
  }, [term, tab, isOpen, API_BASE_URL, getAuthHeaders]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape' && !busy) { if (preview) setPreview(null); else onClose?.(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, busy, preview, onClose]);

  const openCompare = async (ids, suggested) => {
    setError(''); setBusy(true); setConfirming(false);
    try {
      const data = await api('/customer-merge/preview', { method: 'POST', body: JSON.stringify({ ids }) });
      setPreview(data);
      const keep = suggested && ids.includes(suggested) ? suggested : data.suggested_keep;
      setKeepId(keep);
      setFieldSrc({});
    } catch (e) { setError(e.message); }
    setBusy(false);
  };

  const byId = useMemo(() => Object.fromEntries((preview?.customers || []).map((c) => [c.id, c])), [preview]);

  // Valor que vai ficar em cada campo: escolhido, ou o do mantido, ou (se vazio) o primeiro preenchido
  const finalSource = useCallback((field) => {
    if (fieldSrc[field]) return fieldSrc[field];
    const kept = byId[keepId];
    if (kept && show(kept[field])) return keepId;
    const other = (preview?.customers || []).find((c) => c.id !== keepId && show(c[field]));
    return other ? other.id : keepId;
  }, [fieldSrc, byId, keepId, preview]);

  const differingFields = useMemo(() => (preview?.fields || []).filter((f) => {
    const vals = new Set((preview?.customers || []).map((c) => show(c[f.key])).filter(Boolean));
    return vals.size > 0;
  }), [preview]);

  const cnpjWarning = useMemo(() => {
    const valid = (preview?.customers || []).filter((c) => c.cnpj_valid).map((c) => digits(c.cnpj));
    const uniq = [...new Set(valid)];
    if (uniq.length < 2) return '';
    const roots = new Set(uniq.map((c) => c.slice(0, 8)));
    return roots.size === 1
      ? 'Os CNPJs são da mesma empresa, mas de estabelecimentos diferentes (matriz/filial). Só unifique se for mesmo o mesmo cliente.'
      : 'Os cadastros têm CNPJs válidos de empresas diferentes. Confira antes de unificar.';
  }, [preview]);

  const totals = useMemo(() => {
    const out = {};
    for (const c of preview?.customers || []) {
      if (c.id === keepId) continue;
      for (const [t, n] of Object.entries(c.refs || {})) out[t] = (out[t] || 0) + n;
    }
    return out;
  }, [preview, keepId]);

  const doMerge = async () => {
    setBusy(true); setError('');
    try {
      const mergeIds = preview.customers.map((c) => c.id).filter((id) => id !== keepId);
      const fields = {};
      for (const f of preview.fields) {
        const src = finalSource(f.key);
        if (src && src !== keepId) fields[f.key] = src;
      }
      const r = await api('/customer-merge', { method: 'POST', body: JSON.stringify({ keepId, mergeIds, fields }) });
      const keptName = show(byId[finalSource('name')]?.name) || byId[keepId]?.name;
      setNotice({ text: `${mergeIds.length + 1} cadastros viraram um só: ${keptName}.`, mergeId: r.merge_id });
      setPreview(null); setConfirming(false); setPicked([]);
      loadGroups();
      onMerged?.();
    } catch (e) { setError(e.message); }
    setBusy(false);
  };

  const doUndo = async (mergeId) => {
    if (!window.confirm('Desfazer esta unificação? Os cadastros voltam a ser separados, cada um com o que era dele.')) return;
    setBusy(true); setError('');
    try {
      await api(`/customer-merge/${mergeId}/undo`, { method: 'POST' });
      setNotice({ text: 'Unificação desfeita: os cadastros voltaram a ser separados.' });
      loadHistory(); loadGroups(); onMerged?.();
    } catch (e) { setError(e.message); }
    setBusy(false);
  };

  if (!isOpen) return null;

  const card = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const sub = isDark ? 'text-slate-400' : 'text-slate-500';
  const strong = isDark ? 'text-white' : 'text-slate-900';
  const tabBtn = (id, label, Icon) => (
    <button
      type="button"
      onClick={() => { setTab(id); setPreview(null); }}
      className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition ${
        tab === id ? 'bg-amber-500 text-slate-950' : isDark ? 'text-slate-300 hover:bg-slate-800' : 'text-slate-600 hover:bg-slate-100'
      }`}
    >
      <Icon className="w-3.5 h-3.5" /> {label}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-start justify-center p-3 sm:p-6 overflow-y-auto" role="dialog" aria-modal="true" aria-label="Unificar cadastros">
      <div className={`w-full max-w-5xl rounded-2xl border shadow-2xl p-5 ${card}`}>
        <div className="flex items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-700/40">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-500 border border-amber-500/30 flex items-center justify-center">
              <GitMerge className="w-4.5 h-4.5" />
            </div>
            <div>
              <h2 className={`font-black text-base ${strong}`}>Unificar cadastros</h2>
              <p className={`text-xs ${sub}`}>Junta cadastros repetidos do mesmo cliente sem perder pedidos, cards, tarefas nem histórico.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={busy} className={`p-2 rounded-lg cursor-pointer ${isDark ? 'hover:bg-slate-800 text-slate-400' : 'hover:bg-slate-100 text-slate-500'}`} aria-label="Fechar">
            <X className="w-4 h-4" />
          </button>
        </div>

        {notice && (
          <div className="mb-4 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs flex items-center justify-between gap-3">
            <span className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 shrink-0" /> {notice.text}</span>
            {notice.mergeId && (
              <button type="button" disabled={busy} onClick={() => doUndo(notice.mergeId)} className="px-2.5 py-1 rounded-lg border border-emerald-500/40 font-bold flex items-center gap-1 cursor-pointer hover:bg-emerald-500/10">
                <Undo2 className="w-3.5 h-3.5" /> Desfazer
              </button>
            )}
          </div>
        )}
        {error && (
          <div className="mb-4 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs flex items-center gap-2" role="alert">
            <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
          </div>
        )}

        {!preview && (
          <>
            <div className={`flex items-center gap-1 p-1 rounded-xl border mb-4 w-fit ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-100 border-slate-200'}`}>
              {tabBtn('duplicates', 'Possíveis duplicados', AlertTriangle)}
              {tabBtn('manual', 'Escolher manualmente', Search)}
              {tabBtn('history', 'Histórico', History)}
            </div>

            {tab === 'duplicates' && (
              groups === null ? (
                <p className={`text-xs flex items-center gap-2 ${sub}`}><Loader2 className="w-3.5 h-3.5 animate-spin" /> Procurando cadastros parecidos...</p>
              ) : groups.length === 0 ? (
                <p className={`text-xs ${sub}`}>Nenhum cadastro repetido encontrado.</p>
              ) : (
                <div className="space-y-2">
                  <p className={`text-[11px] ${sub}`}>
                    {groups.length} {groups.length === 1 ? 'grupo' : 'grupos'} de cadastros parecidos. São sugestões: revise antes de unificar.
                  </p>
                  {groups.map((g) => (
                    <div key={g.ids.join('|')} className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${isDark ? 'border-slate-800 bg-slate-950/50' : 'border-slate-200 bg-slate-50'}`}>
                      <div className="min-w-0">
                        <div className="flex flex-wrap gap-1.5 mb-1">
                          {g.reasons.map((r) => (
                            <span key={r} className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-500/10 text-amber-500 border border-amber-500/30">{r}</span>
                          ))}
                        </div>
                        <p className={`text-xs ${strong}`}>
                          {g.customers.map((c, i) => (
                            <span key={c.id}>
                              {i > 0 && <span className={sub}> · </span>}
                              <span className="font-bold">{c.name}</span>
                              <span className={sub}> {c.cnpj || c.phone || ''}{c.orders ? ` (${c.orders} ped.)` : ''}</span>
                            </span>
                          ))}
                        </p>
                      </div>
                      <button type="button" disabled={busy} onClick={() => openCompare(g.ids, g.suggested_keep)} className="shrink-0 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer">
                        Revisar
                      </button>
                    </div>
                  ))}
                </div>
              )
            )}

            {tab === 'manual' && (
              <div className="space-y-3">
                <div className="relative">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                  <input
                    autoFocus
                    value={term}
                    onChange={(e) => setTerm(e.target.value)}
                    placeholder="Busque por nome, CNPJ ou telefone e adicione os cadastros repetidos"
                    className={`w-full rounded-xl pl-9 pr-3 py-2 text-xs border focus:outline-none ${isDark ? 'bg-slate-950 border-slate-800 text-white focus:border-amber-400' : 'bg-white border-slate-200 text-slate-900 focus:border-amber-500'}`}
                  />
                </div>
                {results.length > 0 && (
                  <ul className={`rounded-xl border divide-y max-h-56 overflow-y-auto ${isDark ? 'border-slate-800 divide-slate-800' : 'border-slate-200 divide-slate-200'}`}>
                    {results.map((c) => {
                      const already = picked.some((p) => p.id === c.id);
                      return (
                        <li key={c.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                          <span className="min-w-0 truncate"><span className={`font-bold ${strong}`}>{c.name}</span> <span className={sub}>{c.cnpj || c.cpf || c.phone || ''} {c.city ? `· ${c.city}` : ''}</span></span>
                          <button type="button" disabled={already} onClick={() => setPicked([...picked, { id: c.id, name: c.name }])} className={`shrink-0 px-2 py-1 rounded-lg font-bold flex items-center gap-1 ${already ? 'text-emerald-500' : 'text-amber-500 hover:bg-amber-500/10 cursor-pointer'}`}>
                            {already ? <><CheckCircle2 className="w-3.5 h-3.5" /> Adicionado</> : <><Plus className="w-3.5 h-3.5" /> Adicionar</>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <div>
                  <p className={`text-[11px] font-bold mb-1.5 ${sub}`}>Cadastros escolhidos ({picked.length})</p>
                  {picked.length === 0 ? (
                    <p className={`text-[11px] ${sub}`}>Adicione pelo menos dois cadastros do mesmo cliente.</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {picked.map((p) => (
                        <span key={p.id} className={`text-xs px-2.5 py-1 rounded-full border flex items-center gap-1.5 ${isDark ? 'border-slate-700 text-slate-200' : 'border-slate-300 text-slate-700'}`}>
                          {p.name}
                          <button type="button" onClick={() => setPicked(picked.filter((x) => x.id !== p.id))} className="cursor-pointer text-slate-500 hover:text-red-400" aria-label={`Tirar ${p.name}`}>
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <button type="button" disabled={picked.length < 2 || busy} onClick={() => openCompare(picked.map((p) => p.id))} className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 text-xs font-bold cursor-pointer flex items-center gap-1.5">
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <GitMerge className="w-3.5 h-3.5" />} Comparar {picked.length >= 2 ? `${picked.length} cadastros` : ''}
                </button>
              </div>
            )}

            {tab === 'history' && (
              history === null ? (
                <p className={`text-xs flex items-center gap-2 ${sub}`}><Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando...</p>
              ) : history.length === 0 ? (
                <p className={`text-xs ${sub}`}>Nenhuma unificação feita pelo painel ainda.</p>
              ) : (
                <ul className="space-y-2">
                  {history.map((h) => (
                    <li key={h.id} className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-3 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
                      <div className="min-w-0">
                        <p className={strong}><span className="font-bold">{h.kept_name || h.kept_id}</span>{h.kept_before_name && h.kept_before_name !== h.kept_name ? <span className={sub}> (antes "{h.kept_before_name}")</span> : null} recebeu {h.merged.map((m) => `"${m.name}"`).join(', ')}</p>
                        <p className={sub}>
                          {fmtDate(h.created_at)} · por {h.actor_name || '—'}
                          {Object.keys(h.moved || {}).length > 0 && ` · moveu ${Object.entries(h.moved).map(([t, n]) => `${n} ${REF_LABELS[t] || t.replace(/^crm_/, '').replace(/_/g, ' ')}`).join(', ')}`}
                          {h.undone_at && ` · desfeita em ${fmtDate(h.undone_at)}${h.undone_by ? ` por ${h.undone_by}` : ''}`}
                        </p>
                      </div>
                      {!h.undone_at && (
                        <button type="button" disabled={busy} onClick={() => doUndo(h.id)} className={`shrink-0 px-2.5 py-1 rounded-lg border font-bold flex items-center gap-1 cursor-pointer ${isDark ? 'border-slate-700 text-slate-300 hover:bg-slate-800' : 'border-slate-300 text-slate-600 hover:bg-slate-100'}`}>
                          <Undo2 className="w-3.5 h-3.5" /> Desfazer
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )
            )}
          </>
        )}

        {preview && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <p className={`text-xs ${sub}`}>Escolha o cadastro que <span className="font-bold text-amber-500">fica</span> e, em cada linha, qual informação manter. Os outros cadastros são apagados depois de passar tudo para ele.</p>
              <button type="button" onClick={() => setPreview(null)} disabled={busy} className={`shrink-0 text-xs font-bold px-3 py-1.5 rounded-xl border cursor-pointer ${isDark ? 'border-slate-700 text-slate-300 hover:bg-slate-800' : 'border-slate-300 text-slate-600 hover:bg-slate-100'}`}>
                Voltar
              </button>
            </div>
            {cnpjWarning && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" /> {cnpjWarning}
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-separate border-spacing-0">
                <thead>
                  <tr>
                    <th className={`text-left font-bold p-2 w-36 ${sub}`}>Campo</th>
                    {preview.customers.map((c) => (
                      <th key={c.id} className={`text-left p-2 align-top rounded-t-xl ${c.id === keepId ? 'bg-amber-500/10' : ''}`}>
                        <label className="flex items-start gap-2 cursor-pointer">
                          <input type="radio" name="keep" checked={c.id === keepId} onChange={() => { setKeepId(c.id); setFieldSrc({}); }} className="mt-0.5 accent-amber-500" />
                          <span>
                            <span className={`block font-black ${strong}`}>{c.name}</span>
                            <span className={`block text-[10px] font-normal ${sub}`}>criado em {fmtDate(c.created_at)}</span>
                            <span className={`block text-[10px] font-bold ${c.id === keepId ? 'text-amber-500' : sub}`}>{c.id === keepId ? 'FICA ESTE' : 'será juntado e apagado'}</span>
                          </span>
                        </label>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {differingFields.map((f) => {
                    const src = finalSource(f.key);
                    return (
                      <tr key={f.key}>
                        <td className={`p-2 font-bold border-t ${isDark ? 'border-slate-800' : 'border-slate-200'} ${sub}`}>{f.label}</td>
                        {preview.customers.map((c) => {
                          const v = show(c[f.key]);
                          const chosen = src === c.id;
                          return (
                            <td key={c.id} className={`p-2 border-t ${isDark ? 'border-slate-800' : 'border-slate-200'} ${c.id === keepId ? 'bg-amber-500/10' : ''}`}>
                              {v ? (
                                <label className="flex items-center gap-2 cursor-pointer">
                                  <input type="radio" name={`f_${f.key}`} checked={chosen} onChange={() => setFieldSrc({ ...fieldSrc, [f.key]: c.id })} className="accent-amber-500" />
                                  <span className={`${chosen ? `font-bold ${strong}` : sub} break-all`}>
                                    {v}
                                    {f.key === 'cnpj' && !c.cnpj_valid && <span className="ml-1 text-[10px] text-red-400 font-bold">inválido</span>}
                                  </span>
                                </label>
                              ) : <span className="text-slate-600">—</span>}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                  <tr>
                    <td className={`p-2 font-bold border-t ${isDark ? 'border-slate-800' : 'border-slate-200'} ${sub}`}>Ligado a ele</td>
                    {preview.customers.map((c) => (
                      <td key={c.id} className={`p-2 border-t align-top ${isDark ? 'border-slate-800' : 'border-slate-200'} ${c.id === keepId ? 'bg-amber-500/10 rounded-b-xl' : ''}`}>
                        {c.refs_total === 0 ? <span className="text-slate-600">nada</span> : (
                          <ul className={sub}>
                            {Object.entries(c.refs).map(([t, n]) => <li key={t}>{n} {preview.ref_labels?.[t] || t}</li>)}
                          </ul>
                        )}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>

            {!confirming ? (
              <div className="flex justify-end">
                <button type="button" disabled={busy || !keepId} onClick={() => setConfirming(true)} className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer flex items-center gap-1.5">
                  <GitMerge className="w-3.5 h-3.5" /> Unificar {preview.customers.length} cadastros em 1
                </button>
              </div>
            ) : (
              <div className={`p-4 rounded-xl border ${isDark ? 'border-amber-500/40 bg-amber-500/5' : 'border-amber-300 bg-amber-50'}`}>
                <p className={`text-xs font-bold mb-1 ${strong}`}>Confirmar unificação</p>
                <p className={`text-xs mb-3 ${sub}`}>
                  Fica <span className="font-bold text-amber-500">{show(byId[finalSource('name')]?.name) || byId[keepId]?.name}</span>.
                  {' '}{Object.keys(totals).length ? `Vão para ele: ${Object.entries(totals).map(([t, n]) => `${n} ${preview.ref_labels?.[t] || t}`).join(', ')}.` : 'Os outros cadastros não têm nada ligado.'}
                  {' '}{preview.customers.length - 1 === 1 ? 'O outro cadastro é apagado' : `Os outros ${preview.customers.length - 1} cadastros são apagados`}, com cópia guardada: dá para desfazer no Histórico.
                </p>
                <div className="flex justify-end gap-2">
                  <button type="button" disabled={busy} onClick={() => setConfirming(false)} className={`px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${isDark ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-600'}`}>Cancelar</button>
                  <button type="button" disabled={busy} onClick={doMerge} className="px-4 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer flex items-center gap-1.5">
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />} Sim, unificar
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
