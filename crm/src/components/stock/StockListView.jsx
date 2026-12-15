import React, { useCallback, useEffect, useState } from 'react';
import { Search, AlertTriangle, Upload, Plus, RefreshCw, Trash2, ChevronDown, ChevronRight } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useStockApi, KIND_LABEL, fmtQty, fmtDelta, fmtDateTime } from './stockApi';
import BipperImportModal from './BipperImportModal';
import ModalShell from './ModalShell';

export default function StockListView() {
  const { isDark } = useTheme();
  const { user } = useAuth();
  const api = useStockApi();
  const [search, setSearch] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [rows, setRows] = useState([]);
  const [totals, setTotals] = useState({ items: 0, units: 0, low: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState(null);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');
  const [unmatched, setUnmatched] = useState(null);
  const [showUnmatched, setShowUnmatched] = useState(false);

  const surface = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  const canImport = ['admin', 'gestor', 'gerente', 'administrativo'].includes(String(user?.role || '').toLowerCase());

  const load = useCallback(() => {
    setLoading(true);
    api(`/items?search=${encodeURIComponent(search)}${lowOnly ? '&low=1' : ''}&limit=500`)
      .then((j) => { setRows(j.data || []); setTotals(j.totals || {}); setError(''); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [api, search, lowOnly]);

  useEffect(() => {
    const t = setTimeout(load, 200);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    if (showUnmatched && unmatched === null) api('/unmatched-sales?limit=50').then((j) => setUnmatched(j.data || [])).catch(() => setUnmatched([]));
  }, [showUnmatched, unmatched, api]);

  const syncSales = async () => {
    setSyncMsg('Conferindo vendas…');
    try {
      const { data } = await api('/sync-sales', { method: 'POST' });
      setSyncMsg(`${data.deducted} baixa(s) por venda e ${data.reversed} estorno(s).`);
      load();
    } catch (e) { setSyncMsg(e.message); }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        {[
          ['Produtos', fmtQty(totals.items), ''],
          ['Unidades', fmtQty(totals.units), ''],
          ['Abaixo do mínimo', fmtQty(totals.low), totals.low > 0 ? 'text-rose-400' : ''],
        ].map(([label, value, cls]) => (
          <div key={label} className={`rounded-xl border p-3 ${surface}`}>
            <p className={`text-[11px] ${muted}`}>{label}</p>
            <p className={`text-xl font-bold tabular-nums ${cls}`}>{value}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome, SKU, código Omie ou código de barras"
            className={`w-full pl-9 pr-3 py-2 rounded-xl text-xs border outline-none ${isDark ? 'bg-slate-950 border-slate-800 text-white' : 'bg-white border-slate-300'}`}
          />
        </div>
        <label className={`flex items-center gap-1.5 text-xs cursor-pointer ${muted}`}>
          <input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} /> Só abaixo do mínimo
        </label>
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          <button type="button" onClick={syncSales} className={`px-3 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 cursor-pointer ${surface}`}>
            <RefreshCw className="w-3.5 h-3.5" /> Baixar vendas agora
          </button>
          {canImport && (
            <button type="button" onClick={() => setImporting(true)} className={`px-3 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 cursor-pointer ${surface}`}>
              <Upload className="w-3.5 h-3.5" /> Importar bipper
            </button>
          )}
          <button type="button" onClick={() => setCreating(true)} className="px-3 py-2 rounded-xl text-xs font-semibold bg-amber-500 text-slate-950 flex items-center gap-1.5 cursor-pointer">
            <Plus className="w-3.5 h-3.5" /> Novo produto
          </button>
        </div>
      </div>
      {syncMsg && <p className={`text-xs ${muted}`}>{syncMsg}</p>}
      {error && <p className="text-xs text-rose-400">{error}</p>}

      <div className={`rounded-xl border overflow-x-auto ${surface}`}>
        <table className="w-full text-left text-xs border-collapse">
          <thead className={`border-b ${isDark ? 'bg-slate-950 border-slate-800 text-slate-400' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
            <tr>
              <th className="p-3 font-semibold">SKU</th>
              <th className="p-3 font-semibold">Produto</th>
              <th className="p-3 font-semibold hidden md:table-cell">Código de barras</th>
              <th className="p-3 font-semibold text-right">Saldo</th>
              <th className="p-3 font-semibold text-right hidden sm:table-cell">Mínimo</th>
            </tr>
          </thead>
          <tbody className={`divide-y ${isDark ? 'divide-slate-800/60' : 'divide-slate-200'}`}>
            {loading && rows.length === 0 ? (
              <tr><td colSpan={5} className="p-8 text-center text-slate-400">Carregando...</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={5} className="p-8 text-center text-slate-400">
                {search || lowOnly ? 'Nenhum produto encontrado.' : 'Estoque vazio. Importe a contagem do bipper ou cadastre bipando na aba Bipar.'}
              </td></tr>
            ) : rows.map((p) => (
              <tr key={p.id} onClick={() => setOpenId(p.id)} className={`cursor-pointer ${isDark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'}`}>
                <td className="p-3 font-mono text-[11px] text-slate-400">{p.sku || '—'}{p.omie_code && p.omie_code !== p.sku ? <span className="block">Omie {p.omie_code}</span> : null}</td>
                <td className="p-3 font-medium max-w-md truncate">{p.name}</td>
                <td className="p-3 font-mono text-[11px] text-slate-400 hidden md:table-cell">{p.barcodes.join(', ') || '—'}</td>
                <td className={`p-3 text-right tabular-nums font-semibold ${p.low_stock ? 'text-rose-400' : p.quantity < 0 ? 'text-rose-400' : ''}`}>
                  {p.low_stock && <AlertTriangle className="inline w-3.5 h-3.5 mr-1 -mt-0.5" aria-label="Abaixo do mínimo" />}
                  {fmtQty(p.quantity)}
                </td>
                <td className="p-3 text-right tabular-nums text-slate-400 hidden sm:table-cell">{p.min_quantity != null ? fmtQty(p.min_quantity) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className={`rounded-xl border ${surface}`}>
        <button type="button" onClick={() => setShowUnmatched((v) => !v)} className="w-full p-3 flex items-center gap-1.5 text-xs font-semibold cursor-pointer text-left">
          {showUnmatched ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          Vendidos sem produto no estoque
          <span className={`font-normal ${muted}`}>: itens de pedido cujo código Omie não casa com nenhum SKU ou código Omie do estoque (não dão baixa)</span>
        </button>
        {showUnmatched && (
          unmatched === null ? <p className={`px-3 pb-3 text-xs ${muted}`}>Carregando…</p>
          : unmatched.length === 0 ? <p className={`px-3 pb-3 text-xs ${muted}`}>Nenhum.</p>
          : (
            <table className="w-full text-xs">
              <thead className={muted}><tr><th className="px-3 py-1.5 text-left font-semibold">Código Omie</th><th className="px-3 py-1.5 text-left font-semibold">Produto</th><th className="px-3 py-1.5 text-right font-semibold">Unidades vendidas</th><th className="px-3 py-1.5 text-right font-semibold">Última venda</th></tr></thead>
              <tbody>
                {unmatched.map((u) => (
                  <tr key={u.sku} className={`border-t ${isDark ? 'border-slate-800' : 'border-slate-100'}`}>
                    <td className="px-3 py-1.5 font-mono">{u.sku}</td>
                    <td className="px-3 py-1.5 truncate max-w-xs">{u.product_name}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{fmtQty(u.units)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{u.last_sale ? String(u.last_sale).slice(0, 10).split('-').reverse().join('/') : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}
      </div>

      {openId && <StockItemModal id={openId} api={api} isDark={isDark} onClose={() => setOpenId(null)} onChanged={load} />}
      {creating && <NewItemModal api={api} isDark={isDark} onClose={() => setCreating(false)} onCreated={(it) => { setCreating(false); load(); setOpenId(it.id); }} />}
      {importing && <BipperImportModal api={api} isDark={isDark} onClose={() => setImporting(false)} onApplied={load} />}
    </div>
  );
}


function StockItemModal({ id, api, isDark, onClose, onChanged }) {
  const [item, setItem] = useState(null);
  const [form, setForm] = useState(null);
  const [mov, setMov] = useState({ kind: 'entrada', quantity: '', note: '' });
  const [newCode, setNewCode] = useState('');
  const [msg, setMsg] = useState('');
  const field = `rounded-lg border outline-none px-2.5 py-2 text-xs ${isDark ? 'bg-slate-950 border-slate-800 text-white' : 'bg-white border-slate-300'}`;
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  const load = useCallback(() => api(`/items/${id}?limit=200`).then((j) => {
    setItem(j.data);
    setForm({ name: j.data.name, sku: j.data.sku || '', omie_code: j.data.omie_code || '', min_quantity: j.data.min_quantity ?? '' });
  }).catch((e) => setMsg(e.message)), [api, id]);
  useEffect(() => { load(); }, [load]);

  const run = async (fn, ok) => {
    setMsg('');
    try { await fn(); await load(); onChanged(); if (ok) setMsg(ok); } catch (e) { setMsg(e.message); }
  };

  if (!item || !form) return <ModalShell title="Produto do estoque" isDark={isDark} onClose={onClose}><p className={`text-xs ${muted}`}>{msg || 'Carregando…'}</p></ModalShell>;

  return (
    <ModalShell title={item.name} isDark={isDark} onClose={onClose} wide>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3">
          <div className="flex items-end justify-between">
            <div>
              <p className={`text-[11px] ${muted}`}>Saldo atual</p>
              <p className={`text-3xl font-bold tabular-nums ${item.low_stock || item.quantity < 0 ? 'text-rose-400' : ''}`}>{fmtQty(item.quantity)}</p>
            </div>
            <p className={`text-[11px] text-right ${muted}`}>
              Origem: {item.source === 'bipper' ? 'contagem do bipper' : 'manual'}<br />
              Baixa por venda desde {fmtDateTime(item.tracking_since)}
              {item.last_counted_at ? <><br />Última contagem {fmtDateTime(item.last_counted_at)}</> : null}
            </p>
          </div>

          <form
            className="grid grid-cols-2 gap-2"
            onSubmit={(e) => { e.preventDefault(); run(() => api(`/items/${id}`, { method: 'PATCH', body: { ...form, min_quantity: form.min_quantity === '' ? null : Number(form.min_quantity) } }), 'Dados salvos.'); }}
          >
            <label className="col-span-2 text-[11px] space-y-1"><span className={muted}>Nome</span><input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={`w-full ${field}`} /></label>
            <label className="text-[11px] space-y-1"><span className={muted}>SKU</span><input value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} className={`w-full font-mono ${field}`} /></label>
            <label className="text-[11px] space-y-1"><span className={muted}>Código no Omie (baixa por venda)</span><input value={form.omie_code} onChange={(e) => setForm({ ...form, omie_code: e.target.value })} className={`w-full font-mono ${field}`} /></label>
            <label className="text-[11px] space-y-1"><span className={muted}>Alerta abaixo de</span><input type="number" min="0" value={form.min_quantity} onChange={(e) => setForm({ ...form, min_quantity: e.target.value })} placeholder="sem alerta" className={`w-full ${field}`} /></label>
            <div className="flex items-end"><button type="submit" className="w-full px-3 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-slate-950 cursor-pointer">Salvar dados</button></div>
          </form>

          <div className="space-y-1.5">
            <p className={`text-[11px] ${muted}`}>Códigos de barras</p>
            <div className="flex flex-wrap gap-1.5">
              {item.barcodes.length === 0 && <span className={`text-xs ${muted}`}>Nenhum.</span>}
              {item.barcodes.map((c) => (
                <span key={c} className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-mono text-[11px] ${isDark ? 'bg-slate-800' : 'bg-slate-100'}`}>
                  {c}
                  <button type="button" aria-label={`Remover código ${c}`} onClick={() => window.confirm(`Desligar o código ${c} deste produto?`) && run(() => api(`/items/${id}/barcodes/${encodeURIComponent(c)}`, { method: 'DELETE' }))} className="cursor-pointer text-slate-400 hover:text-rose-400">
                    <Trash2 className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (newCode.trim()) run(() => api(`/items/${id}/barcodes`, { method: 'POST', body: { code: newCode } }).then(() => setNewCode('')), 'Código ligado.'); }}>
              <input value={newCode} onChange={(e) => setNewCode(e.target.value)} placeholder="Bipe ou digite um código para ligar" className={`flex-1 font-mono ${field}`} />
              <button type="submit" className={`px-3 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${isDark ? 'border-slate-700' : 'border-slate-300'}`}>Ligar</button>
            </form>
          </div>

          <form
            className={`rounded-lg border p-3 space-y-2 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}
            onSubmit={(e) => {
              e.preventDefault();
              run(() => api('/movements', { method: 'POST', body: { item_id: id, kind: mov.kind, quantity: Number(mov.quantity), note: mov.note || null } }).then(() => setMov({ ...mov, quantity: '', note: '' })), 'Movimento registrado.');
            }}
          >
            <p className="text-xs font-semibold">Movimentar à mão</p>
            <div className="grid grid-cols-[1fr_90px] gap-2">
              <select value={mov.kind} onChange={(e) => setMov({ ...mov, kind: e.target.value })} className={field}>
                <option value="entrada">Entrada (soma)</option>
                <option value="saida">Saída (tira)</option>
                <option value="contagem">Contagem (saldo passa a ser)</option>
                <option value="ajuste">Ajuste (+/−)</option>
              </select>
              <input required type="number" step="any" value={mov.quantity} onChange={(e) => setMov({ ...mov, quantity: e.target.value })} placeholder="Qtd" className={field} />
            </div>
            <input value={mov.note} onChange={(e) => setMov({ ...mov, note: e.target.value })} placeholder="Observação (opcional)" className={`w-full ${field}`} />
            <button type="submit" className="px-3 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-slate-950 cursor-pointer">Registrar</button>
          </form>
          {msg && <p className="text-xs text-amber-500" role="status">{msg}</p>}
        </div>

        <div className="min-w-0">
          <p className="text-xs font-semibold mb-2">Histórico</p>
          <ul className={`text-xs divide-y ${isDark ? 'divide-slate-800' : 'divide-slate-100'}`}>
            {item.movements.length === 0 && <li className={`py-2 ${muted}`}>Sem movimentos.</li>}
            {item.movements.map((m) => (
              <li key={m.id} className={`py-2 flex items-start gap-2 ${m.undone_by ? 'opacity-50' : ''}`}>
                <div className="min-w-0 flex-1">
                  <p>
                    <span className="font-semibold">{KIND_LABEL[m.kind] || m.kind}</span>
                    {m.undone_by ? <span className={muted}> (desfeito)</span> : null}
                    <span className={muted}> · {fmtDateTime(m.created_at)}{m.actor_name ? ` · ${m.actor_name}` : ''}</span>
                  </p>
                  {m.note && <p className={`truncate ${muted}`} title={m.note}>{m.note}</p>}
                </div>
                <div className="text-right shrink-0">
                  <p className={`tabular-nums font-semibold ${m.quantity < 0 ? 'text-rose-400' : 'text-emerald-500'}`}>{fmtDelta(m.quantity)}</p>
                  {m.balance_after != null && <p className={`tabular-nums text-[10px] ${muted}`}>saldo {fmtQty(m.balance_after)}</p>}
                </div>
                {['entrada', 'saida', 'ajuste', 'contagem'].includes(m.kind) && !m.undone_by && (
                  <button type="button" onClick={() => window.confirm('Desfazer este movimento?') && run(() => api(`/movements/${m.id}/undo`, { method: 'POST' }), 'Movimento desfeito.')} className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] border cursor-pointer ${isDark ? 'border-slate-700' : 'border-slate-300'}`}>
                    desfazer
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </ModalShell>
  );
}

function NewItemModal({ api, isDark, onClose, onCreated }) {
  const [form, setForm] = useState({ name: '', sku: '', omie_code: '', barcode: '', quantity: '', min_quantity: '' });
  const [msg, setMsg] = useState('');
  const field = `w-full rounded-lg border outline-none px-2.5 py-2 text-xs ${isDark ? 'bg-slate-950 border-slate-800 text-white' : 'bg-white border-slate-300'}`;
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  const submit = async (e) => {
    e.preventDefault();
    setMsg('');
    try {
      const { data } = await api('/items', { method: 'POST', body: {
        name: form.name, sku: form.sku || null, omie_code: form.omie_code || null, barcode: form.barcode || null,
        quantity: Number(form.quantity) || 0, min_quantity: form.min_quantity === '' ? null : Number(form.min_quantity),
      } });
      onCreated(data);
    } catch (err) { setMsg(err.message); }
  };
  return (
    <ModalShell title="Novo produto no estoque" isDark={isDark} onClose={onClose}>
      <form onSubmit={submit} className="grid grid-cols-2 gap-2">
        <label className="col-span-2 text-[11px] space-y-1"><span className={muted}>Nome</span><input required autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={field} /></label>
        <label className="text-[11px] space-y-1"><span className={muted}>SKU</span><input value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} className={`${field} font-mono`} /></label>
        <label className="text-[11px] space-y-1"><span className={muted}>Código no Omie</span><input value={form.omie_code} onChange={(e) => setForm({ ...form, omie_code: e.target.value })} className={`${field} font-mono`} /></label>
        <label className="col-span-2 text-[11px] space-y-1"><span className={muted}>Código de barras</span><input value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} placeholder="Bipe aqui" className={`${field} font-mono`} /></label>
        <label className="text-[11px] space-y-1"><span className={muted}>Saldo inicial</span><input type="number" step="any" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} className={field} /></label>
        <label className="text-[11px] space-y-1"><span className={muted}>Alerta abaixo de</span><input type="number" min="0" value={form.min_quantity} onChange={(e) => setForm({ ...form, min_quantity: e.target.value })} className={field} /></label>
        {msg && <p className="col-span-2 text-xs text-rose-400">{msg}</p>}
        <div className="col-span-2 flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className={`px-3 py-2 rounded-lg text-xs cursor-pointer ${muted}`}>Cancelar</button>
          <button type="submit" className="px-3 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-slate-950 cursor-pointer">Cadastrar</button>
        </div>
      </form>
    </ModalShell>
  );
}
