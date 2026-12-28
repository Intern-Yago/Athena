import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScanBarcode, Camera, Undo2, PackagePlus, PackageMinus, ClipboardList, Search, Link2, Plus, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { useStockApi, beep, fmtQty, fmtDelta } from './stockApi';
import CameraScanner from './CameraScanner';
import { PriceTables, BRL } from '../catalog/CatalogCardsView';
import { useAuth } from '../../context/AuthContext';

const MODES = [
  { id: 'consulta', label: 'Consulta', icon: Search, hint: 'Só mostra o produto e o saldo, sem mexer no estoque.' },
  { id: 'entrada', label: 'Entrada', icon: PackagePlus, hint: 'Cada bipe soma ao estoque.' },
  { id: 'saida', label: 'Saída', icon: PackageMinus, hint: 'Cada bipe tira do estoque.' },
  { id: 'contagem', label: 'Contagem', icon: ClipboardList, hint: 'Bipe tudo o que está na prateleira e aplique a contagem no fim: o saldo vira o contado.' },
];

export default function StockScannerView() {
  const { isDark } = useTheme();
  const api = useStockApi();
  // abre só consultando: entrada e saída só quando a pessoa escolher
  const [mode, setMode] = useState('consulta');
  const [perBeep, setPerBeep] = useState(1);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [camera, setCamera] = useState(false);
  const [current, setCurrent] = useState(null); // último produto lido
  const [message, setMessage] = useState(null); // { type: 'ok'|'error', text }
  const [session, setSession] = useState([]); // bipes desta sessão
  const [tally, setTally] = useState({}); // contagem: item_id -> { item, counted }
  const [unknown, setUnknown] = useState(null); // código sem produto
  const inputRef = useRef(null);
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  const [prices, setPrices] = useState({ itemId: null, loading: false, data: null, error: '' });
  // valores do produto do catálogo ligado ao item lido (preço do catálogo e tabelas por marca)
  useEffect(() => {
    const id = current?.id;
    if (!id) return undefined;
    let alive = true;
    setPrices((p) => (p.itemId === id && p.data ? p : { itemId: id, loading: true, data: null, error: '' }));
    fetch(`${API_BASE_URL}/crm/catalog/stock-item/${encodeURIComponent(id)}/prices`, { headers: getAuthHeaders() })
      .then((r) => r.json())
      .then((j) => { if (alive) setPrices({ itemId: id, loading: false, data: j.success ? j.data : null, error: j.success ? '' : (j.error || 'Erro ao buscar valores') }); })
      .catch((e) => { if (alive) setPrices({ itemId: id, loading: false, data: null, error: e.message }); });
    return () => { alive = false; };
  }, [current?.id, API_BASE_URL, getAuthHeaders]);
  const queueRef = useRef(Promise.resolve());

  const surface = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  const field = `rounded-xl border outline-none ${isDark ? 'bg-slate-950 border-slate-800 text-white' : 'bg-white border-slate-300'}`;

  // Mantém o foco no campo do leitor (leitor USB = teclado que digita o código e aperta Enter).
  // Só em computador (mouse): no celular o foco abre o teclado por cima da tela e da câmera.
  const finePointer = useMemo(() => typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches, []);
  const refocus = useCallback(() => {
    if (!finePointer) return;
    setTimeout(() => {
      const a = document.activeElement;
      const typing = a && a !== inputRef.current && /INPUT|TEXTAREA|SELECT/.test(a.tagName);
      // um modal aberto (fundo fixo visível) fica com o foco; o menu lateral escondido (display:none) não conta
      const modalOpen = [...document.querySelectorAll('.fixed.inset-0')].some((el) => el.offsetParent !== null || getComputedStyle(el).display !== 'none');
      if (!typing && !modalOpen) inputRef.current?.focus();
    }, 50);
  }, [finePointer]);
  useEffect(() => { refocus(); }, [mode, refocus]);

  const qty = Math.max(0.01, Number(perBeep) || 1);

  const handleCode = useCallback(async (raw, { fromLink = false } = {}) => {
    const c = String(raw || '').replace(/\s+/g, '').trim();
    if (!c) return;
    setBusy(true);
    try {
      const { data: item } = await api(`/lookup?code=${encodeURIComponent(c)}`);
      if (!item) {
        beep(false);
        setUnknown({ code: c });
        setMessage({ type: 'error', text: `Código ${c} não está ligado a nenhum produto.` });
        return;
      }
      setUnknown(null);
      if (mode === 'entrada' || mode === 'saida') {
        const r = await api('/movements', { method: 'POST', body: { item_id: item.id, kind: mode, quantity: qty, barcode: c } });
        beep(true);
        setCurrent(r.item);
        setSession((s) => [{ key: r.data.id, movementId: r.data.id, item: r.item, kind: mode, qty, balance: r.data.balance_after, code: c, at: new Date() }, ...s]);
        setMessage({ type: 'ok', text: `${mode === 'entrada' ? '+' : '−'}${fmtQty(qty)} ${item.name} · saldo ${fmtQty(r.data.balance_after)}` });
      } else if (mode === 'contagem') {
        beep(true);
        setTally((t) => ({ ...t, [item.id]: { item, counted: (t[item.id]?.counted || 0) + qty } }));
        setCurrent(item);
        setSession((s) => [{ key: `c_${Date.now()}_${Math.random()}`, item, kind: 'contagem', qty, code: c, at: new Date() }, ...s]);
        setMessage({ type: 'ok', text: `${item.name}: contado +${fmtQty(qty)}` });
      } else {
        beep(true);
        const full = await api(`/items/${item.id}?limit=8`);
        setCurrent(full.data);
        setMessage({ type: 'ok', text: `${item.name} · saldo ${fmtQty(item.quantity)}` });
      }
      if (fromLink) refocus();
    } catch (e) {
      beep(false);
      setMessage({ type: 'error', text: e.message });
    } finally {
      setBusy(false);
    }
  }, [api, mode, qty, refocus]);

  // Bipes muito seguidos (leitor ou câmera) entram numa fila para não perder nenhum
  const enqueue = useCallback((c) => {
    queueRef.current = queueRef.current.then(() => handleCode(c)).catch(() => {});
  }, [handleCode]);

  const onKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const v = code;
      setCode('');
      enqueue(v);
    }
  };

  const undo = async (row) => {
    try {
      if (row.movementId) {
        const r = await api(`/movements/${row.movementId}/undo`, { method: 'POST' });
        setCurrent(r.item);
      } else if (row.kind === 'contagem') {
        setTally((t) => {
          const cur = t[row.item.id];
          if (!cur) return t;
          const left = cur.counted - row.qty;
          const next = { ...t };
          if (left <= 0) delete next[row.item.id];
          else next[row.item.id] = { ...cur, counted: left };
          return next;
        });
      }
      setSession((s) => s.map((x) => (x.key === row.key ? { ...x, undone: true } : x)));
      setMessage({ type: 'ok', text: `Desfeito: ${row.item.name}` });
    } catch (e) {
      setMessage({ type: 'error', text: e.message });
    }
    refocus();
  };

  const tallyRows = useMemo(() => Object.values(tally).sort((a, b) => a.item.name.localeCompare(b.item.name)), [tally]);

  const applyCount = async () => {
    if (!tallyRows.length) return;
    if (!window.confirm(`Aplicar a contagem de ${tallyRows.length} produto(s)? O saldo de cada um passa a ser o contado. Produtos não bipados não mudam.`)) return;
    try {
      await api('/count', { method: 'POST', body: { entries: tallyRows.map((r) => ({ item_id: r.item.id, counted: r.counted })) } });
      setTally({});
      if (current) api(`/items/${current.id}?limit=8`).then((r) => setCurrent(r.data)).catch(() => {});
      setSession((s) => s.map((x) => (x.kind === 'contagem' && !x.undone ? { ...x, applied: true } : x)));
      setMessage({ type: 'ok', text: `Contagem aplicada em ${tallyRows.length} produto(s).` });
      beep(true);
    } catch (e) {
      setMessage({ type: 'error', text: e.message });
    }
    refocus();
  };

  const modeInfo = MODES.find((m) => m.id === mode);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
      <div className="space-y-4 min-w-0">
        <div className={`rounded-xl border p-4 space-y-3 ${surface}`}>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Modo do leitor">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={mode === m.id}
                onClick={() => { setMode(m.id); setUnknown(null); setMessage(null); }}
                className={`px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer border ${
                  mode === m.id ? 'bg-amber-500 text-slate-950 border-amber-500' : `${muted} ${isDark ? 'border-slate-800' : 'border-slate-200'}`
                }`}
              >
                <m.icon className="w-3.5 h-3.5" /> {m.label}
              </button>
            ))}
          </div>
          <p className={`text-xs ${muted}`}>{modeInfo.hint}</p>

          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <ScanBarcode className="w-5 h-5 absolute left-3 top-1/2 -translate-y-1/2 text-amber-500" />
              <input
                ref={inputRef}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={onKeyDown}
                onBlur={refocus}
                inputMode="numeric"
                autoComplete="off"
                aria-label="Código de barras"
                placeholder="Bipe ou digite o código e aperte Enter"
                className={`w-full pl-11 pr-3 py-3 text-base font-mono ${field}`}
              />
            </div>
            {mode !== 'consulta' && (
              <label className={`flex items-center gap-2 text-xs ${muted}`}>
                Qtd por bipe
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={perBeep}
                  onChange={(e) => setPerBeep(e.target.value)}
                  onBlur={refocus}
                  className={`w-20 px-2 py-2.5 text-sm tabular-nums ${field}`}
                />
              </label>
            )}
            <button
              type="button"
              onClick={() => setCamera(true)}
              className={`px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer border ${surface}`}
            >
              <Camera className="w-4 h-4" /> Usar câmera
            </button>
          </div>

          {message && (
            <div
              role="status"
              className={`rounded-lg px-3 py-2 text-xs flex items-center gap-2 ${
                message.type === 'ok' ? 'bg-emerald-500/10 text-emerald-500' : 'bg-rose-500/10 text-rose-400'
              }`}
            >
              {message.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
              <span>{message.text}</span>
              {busy && <span className={`ml-auto ${muted}`}>…</span>}
            </div>
          )}

          {unknown && !camera && (
            <UnknownCodePanel
                key={unknown.code}
                quiet={mode === 'consulta'}
              code={unknown.code}
              api={api}
              isDark={isDark}
              onDone={(c) => { setUnknown(null); handleCode(c, { fromLink: true }); }}
              onCancel={() => { setUnknown(null); refocus(); }}
            />
          )}
        </div>

        {camera && (
          <CameraScanner
            paused={Boolean(unknown) && mode !== 'consulta'}
            lastRead={message?.text || ''}
            onCode={enqueue}
            onClose={() => { setCamera(false); refocus(); }}
          >
            {unknown && (
              <UnknownCodePanel
                key={unknown.code}
                quiet={mode === 'consulta'}
                code={unknown.code}
                api={api}
                isDark
                onDone={(c) => { setUnknown(null); handleCode(c, { fromLink: true }); }}
                onCancel={() => setUnknown(null)}
              />
            )}
          </CameraScanner>
        )}

        {current && (
          <div className={`rounded-xl border p-4 ${surface}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className={`text-[11px] font-mono ${muted}`}>{[current.sku, current.omie_code && current.omie_code !== current.sku ? `Omie ${current.omie_code}` : null].filter(Boolean).join(' · ') || 'sem SKU'}</p>
                <p className="text-sm font-semibold truncate">{current.name}</p>
                <p className={`text-[11px] font-mono ${muted}`}>{(current.barcodes || []).join(', ') || 'sem código de barras'}</p>
              </div>
              <div className="text-right shrink-0">
                <p className={`text-[11px] ${muted}`}>Saldo</p>
                <p className={`text-2xl font-bold tabular-nums ${current.low_stock ? 'text-rose-400' : ''}`}>{fmtQty(current.quantity)}</p>
                {current.min_quantity != null && <p className={`text-[11px] ${muted}`}>mínimo {fmtQty(current.min_quantity)}</p>}
              </div>
            </div>
            {prices.itemId === current.id && (
              <div className={`mt-3 rounded-xl border p-2.5 space-y-2 ${isDark ? 'bg-slate-950/70 border-slate-800/80' : 'bg-slate-50 border-slate-200'}`}>
                {prices.loading && <p className={`text-[11px] ${muted}`}>Buscando valores…</p>}
                {prices.error && <p className="text-[11px] text-rose-400">{prices.error}</p>}
                {!prices.loading && !prices.error && !prices.data && (
                  <p className="text-[11px] text-amber-500">Sem valores: este item do estoque não está ligado a um produto do catálogo.</p>
                )}
                {prices.data && (
                  <>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Preço do catálogo</span>
                      <strong className={`font-mono tabular-nums ${Number(prices.data.price) > 0 ? 'text-emerald-500' : 'text-rose-400'}`}>
                        {Number(prices.data.price) > 0 ? BRL(prices.data.price) : 'sem preço'}
                      </strong>
                    </div>
                    <PriceTables tabelas={prices.data.price_tables?.tabelas} isDark={isDark} />
                    {(prices.data.price_tables?.opcoes || []).map((o) => (
                      <div key={o.sku}>
                        <p className="text-[11px] font-semibold mb-1">Opção: {o.nome}</p>
                        <PriceTables tabelas={o.tabelas} isDark={isDark} />
                      </div>
                    ))}
                    {prices.data.price_tables?.aviso && <p className="text-[10px] text-amber-500">{prices.data.price_tables.aviso}</p>}
                    <p className={`text-[10px] ${muted}`}>Catálogo: {prices.data.name}{prices.data.brand_name ? ` · ${prices.data.brand_name}` : ''}</p>
                  </>
                )}
              </div>
            )}
            {mode === 'contagem' && tally[current.id] && (
              <p className="mt-2 text-xs text-amber-500">Contado nesta sessão: {fmtQty(tally[current.id].counted)} (no sistema: {fmtQty(current.quantity)})</p>
            )}
            {mode === 'consulta' && current.movements?.length > 0 && (
              <ul className={`mt-3 text-xs divide-y ${isDark ? 'divide-slate-800' : 'divide-slate-100'}`}>
                {current.movements.map((m) => (
                  <li key={m.id} className="py-1.5 flex justify-between gap-2">
                    <span className={muted}>{new Date(m.created_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · {m.kind}{m.actor_name ? ` · ${m.actor_name}` : ''}</span>
                    <span className="tabular-nums font-semibold">{fmtDelta(m.quantity)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {mode === 'contagem' && (
          <div className={`rounded-xl border ${surface}`}>
            <div className="flex items-center justify-between p-3 border-b border-slate-800/40">
              <p className="text-xs font-semibold">Contagem em andamento ({tallyRows.length} produto(s))</p>
              <button
                type="button"
                disabled={!tallyRows.length}
                onClick={applyCount}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 text-slate-950 disabled:opacity-40 cursor-pointer"
              >
                Aplicar contagem
              </button>
            </div>
            {tallyRows.length === 0 ? (
              <p className={`p-4 text-xs ${muted}`}>Nada contado ainda. Bipe os produtos da prateleira.</p>
            ) : (
              <table className="w-full text-xs">
                <thead className={muted}><tr><th className="p-2 text-left font-semibold">Produto</th><th className="p-2 text-right font-semibold">Sistema</th><th className="p-2 text-right font-semibold">Contado</th><th className="p-2 text-right font-semibold">Diferença</th></tr></thead>
                <tbody>
                  {tallyRows.map((r) => {
                    const diff = r.counted - Number(r.item.quantity);
                    return (
                      <tr key={r.item.id} className={`border-t ${isDark ? 'border-slate-800' : 'border-slate-100'}`}>
                        <td className="p-2 truncate max-w-[220px]">{r.item.name}</td>
                        <td className="p-2 text-right tabular-nums">{fmtQty(r.item.quantity)}</td>
                        <td className="p-2 text-right tabular-nums font-semibold">{fmtQty(r.counted)}</td>
                        <td className={`p-2 text-right tabular-nums ${diff === 0 ? muted : diff > 0 ? 'text-emerald-500' : 'text-rose-400'}`}>{fmtDelta(diff)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>

      <div className={`rounded-xl border self-start ${surface}`}>
        <div className="p-3 border-b border-slate-800/40 flex items-center justify-between">
          <p className="text-xs font-semibold">Bipes desta sessão</p>
          <span className={`text-[11px] tabular-nums ${muted}`}>{session.filter((s) => !s.undone).length}</span>
        </div>
        {session.length === 0 ? (
          <p className={`p-4 text-xs ${muted}`}>Os bipes aparecem aqui, com opção de desfazer.</p>
        ) : (
          <ul className={`max-h-[60vh] overflow-y-auto divide-y ${isDark ? 'divide-slate-800/60' : 'divide-slate-100'}`}>
            {session.map((row) => (
              <li key={row.key} className={`px-3 py-2 flex items-center gap-2 text-xs ${row.undone ? 'opacity-40 line-through' : ''}`}>
                <span className={`w-14 shrink-0 font-semibold ${row.kind === 'saida' ? 'text-rose-400' : row.kind === 'entrada' ? 'text-emerald-500' : 'text-amber-500'}`}>
                  {row.kind === 'saida' ? '−' : '+'}{fmtQty(row.qty)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{row.item.name}</span>
                  <span className={`block text-[10px] ${muted}`}>
                    {row.at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    {row.balance != null ? ` · saldo ${fmtQty(row.balance)}` : ''}
                    {row.applied ? ' · aplicada' : ''}
                  </span>
                </span>
                {!row.undone && !row.applied && (
                  <button type="button" onClick={() => undo(row)} title="Desfazer" aria-label={`Desfazer ${row.item.name}`} className={`p-1.5 rounded-lg cursor-pointer ${isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`}>
                    <Undo2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

// quiet (modo Consulta): o aviso não puxa o foco nem trava a leitura; bipar outro código substitui o aviso.
function UnknownCodePanel({ code, api, isDark, onDone, onCancel, quiet = false }) {
  const [search, setSearch] = useState('');
  const [results, setResults] = useState([]);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: '', sku: '', quantity: 0 });
  const [error, setError] = useState('');
  const field = `rounded-lg border outline-none px-2.5 py-2 text-xs ${isDark ? 'bg-slate-950 border-slate-800 text-white' : 'bg-white border-slate-300'}`;
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  useEffect(() => {
    if (!search.trim()) { setResults([]); return undefined; }
    const t = setTimeout(() => {
      api(`/items?search=${encodeURIComponent(search.trim())}&limit=8`).then((r) => setResults(r.data || [])).catch(() => setResults([]));
    }, 200);
    return () => clearTimeout(t);
  }, [search, api]);

  const link = async (item) => {
    setError('');
    try { await api(`/items/${item.id}/barcodes`, { method: 'POST', body: { code } }); onDone(code); } catch (e) { setError(e.message); }
  };
  const create = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await api('/items', { method: 'POST', body: { name: form.name, sku: form.sku || null, quantity: Number(form.quantity) || 0, barcode: code } });
      onDone(code);
    } catch (err) { setError(err.message); }
  };

  return (
    <div className={`rounded-lg border p-3 space-y-2 ${isDark ? 'border-amber-500/40 bg-amber-500/5' : 'border-amber-300 bg-amber-50'}`}>
      <p className="text-xs font-semibold flex items-center gap-1.5"><Link2 className="w-3.5 h-3.5 text-amber-500" /> Código novo: <span className="font-mono">{code}</span></p>
      {!creating ? (
        <>
          <input autoFocus={!quiet} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar produto do estoque para ligar este código (nome ou SKU)" className={`w-full ${field}`} />
          {results.length > 0 && (
            <ul className={`rounded-lg border divide-y text-xs ${isDark ? 'border-slate-800 divide-slate-800' : 'border-slate-200 divide-slate-100'}`}>
              {results.map((it) => (
                <li key={it.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                  <span className="min-w-0 truncate"><span className={`font-mono ${muted}`}>{it.sku || '—'}</span> {it.name}</span>
                  <button type="button" onClick={() => link(it)} className="shrink-0 px-2 py-1 rounded-md bg-amber-500 text-slate-950 font-semibold cursor-pointer">Ligar</button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={() => setCreating(true)} className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-amber-500/60 text-amber-500 flex items-center gap-1 cursor-pointer"><Plus className="w-3.5 h-3.5" /> Cadastrar produto novo</button>
            <button type="button" onClick={onCancel} className={`px-2.5 py-1.5 rounded-lg text-xs cursor-pointer ${muted}`}>Ignorar</button>
          </div>
        </>
      ) : (
        <form onSubmit={create} className="grid gap-2 sm:grid-cols-[1fr_140px_90px_auto]">
          <input autoFocus required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Nome do produto" className={field} />
          <input value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} placeholder="SKU / código Omie" className={field} />
          <input type="number" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} aria-label="Saldo inicial" title="Saldo inicial (antes deste bipe)" className={field} />
          <div className="flex gap-1.5">
            <button type="submit" className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 text-slate-950 cursor-pointer">Salvar</button>
            <button type="button" onClick={() => setCreating(false)} className={`px-2 py-1.5 rounded-lg text-xs cursor-pointer ${muted}`}>Voltar</button>
          </div>
        </form>
      )}
      {error && <p className="text-xs text-rose-400">{error}</p>}
    </div>
  );
}
