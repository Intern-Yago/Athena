import React, { useState, useEffect } from 'react';
import { Package, ShoppingBag, Search, ChevronLeft, ChevronRight, Ticket, Boxes, ScanBarcode } from 'lucide-react';
import StockListView from './stock/StockListView';
import StockScannerView from './stock/StockScannerView';
import VouchersPanel, { useCanCreateVouchers } from './vouchers/VouchersPanel';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

const BRL = (v) =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export default function CatalogSalesView() {
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  const { isDark } = useTheme();
  const [tab, setTab] = useState(() => {
    const t = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('aba') : null;
    return ['products', 'orders', 'vouchers', 'stock', 'scan'].includes(t) ? t : 'products';
  }); // 'products' | 'orders' | 'vouchers' | 'stock' | 'scan'
  const isStockTab = tab === 'stock' || tab === 'scan';
  const [generateRequest, setGenerateRequest] = useState(false);
  const canCreateVouchers = useCanCreateVouchers();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (tab === 'vouchers' || tab === 'stock' || tab === 'scan') return undefined;
    const timer = setTimeout(() => {
      setLoading(true);
      const url =
        tab === 'products'
          ? `${API_BASE_URL}/crm/catalog/products?search=${encodeURIComponent(search)}&page=${page}&limit=30`
          : `${API_BASE_URL}/crm/orders?page=${page}&limit=30`;
      fetch(url, { headers: getAuthHeaders() })
        .then((r) => r.json())
        .then((j) => {
          if (j.success) {
            setRows(j.data || []);
            setTotal(Number(j.total || 0));
          }
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }, 200);
    return () => clearTimeout(timer);
  }, [tab, search, page, API_BASE_URL, getAuthHeaders]);

  const totalPages = Math.max(1, Math.ceil(total / 30));
  const surface = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="p-4 sm:p-6 max-w-[1440px] mx-auto space-y-4 pb-12">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-slate-800/80 pb-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight flex items-center gap-2">
              <Package className="w-5 h-5 text-amber-500" />
              Produtos e vendas
            </h1>
            <p className={`text-xs mt-0.5 ${muted}`}>
              {isStockTab
                ? 'Estoque próprio do CRM: bipe para dar entrada, saída ou contar. As vendas dão baixa sozinhas.'
                : 'Consulta rápida paginada do catálogo oficial e histórico consolidado de pedidos.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
          {canCreateVouchers && (
            <button
              type="button"
              onClick={() => { setTab('vouchers'); setGenerateRequest(true); }}
              className="px-3 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center gap-1.5 cursor-pointer"
            >
              <Ticket className="w-4 h-4" /> Gerar voucher
            </button>
          )}
          <div className={`inline-flex flex-wrap p-1 rounded-xl border ${surface}`}>
            <button
              type="button"
              onClick={() => { setTab('products'); setPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5 ${
                tab === 'products' ? 'bg-amber-500 text-slate-950' : muted
              }`}
            >
              <Package className="w-3.5 h-3.5" /> Catálogo
            </button>
            <button
              type="button"
              onClick={() => { setTab('orders'); setPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5 ${
                tab === 'orders' ? 'bg-amber-500 text-slate-950' : muted
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5" /> Vendas ({tab === 'orders' ? total : 'Pedidos'})
            </button>
            <button
              type="button"
              onClick={() => setTab('vouchers')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5 ${
                tab === 'vouchers' ? 'bg-amber-500 text-slate-950' : muted
              }`}
            >
              <Ticket className="w-3.5 h-3.5" /> Vouchers
            </button>
            <button
              type="button"
              onClick={() => setTab('stock')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5 ${
                tab === 'stock' ? 'bg-amber-500 text-slate-950' : muted
              }`}
            >
              <Boxes className="w-3.5 h-3.5" /> Estoque
            </button>
            <button
              type="button"
              onClick={() => setTab('scan')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer flex items-center gap-1.5 ${
                tab === 'scan' ? 'bg-amber-500 text-slate-950' : muted
              }`}
            >
              <ScanBarcode className="w-3.5 h-3.5" /> Bipar
            </button>
          </div>
          </div>
        </div>

        {tab === 'vouchers' && <VouchersPanel openGenerateRequest={generateRequest} onGenerateRequestHandled={() => setGenerateRequest(false)} hideGenerateButton />}

        {tab === 'stock' && <StockListView />}
        {tab === 'scan' && <StockScannerView />}

        {tab !== 'vouchers' && !isStockTab && (<>
        {tab === 'products' && (
          <div className="relative max-w-md">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Buscar por nome, SKU ou marca (ex.: Sigma, EAATA)..."
              className={`w-full pl-9 pr-3 py-2 rounded-xl text-xs border outline-none ${isDark ? 'bg-slate-950 border-slate-800 text-white' : 'bg-white border-slate-300'}`}
            />
          </div>
        )}

        <div className={`rounded-xl border overflow-x-auto ${surface}`}>
          {tab === 'products' ? (
            <table className="w-full text-left text-xs border-collapse">
              <thead className={`border-b ${isDark ? 'bg-slate-950 border-slate-800 text-slate-400' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
                <tr>
                  <th className="p-3 font-semibold">SKU</th>
                  <th className="p-3 font-semibold">Produto</th>
                  <th className="p-3 font-semibold">Marca</th>
                  <th className="p-3 font-semibold text-right">Estoque</th>
                  <th className="p-3 font-semibold text-right">Preço</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${isDark ? 'divide-slate-800/60' : 'divide-slate-200'}`}>
                {loading ? (
                  <tr><td colSpan={5} className="p-8 text-center text-slate-400">Carregando...</td></tr>
                ) : rows.length === 0 ? (
                  <tr><td colSpan={5} className="p-8 text-center text-slate-400">Nenhum produto encontrado.</td></tr>
                ) : rows.map((p) => (
                  <tr key={p.id} className={isDark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'}>
                    <td className="p-3 font-mono text-[11px] text-slate-400">{p.sku || '—'}</td>
                    <td className="p-3 font-medium max-w-md truncate">{p.name}</td>
                    <td className="p-3 text-slate-400">{p.brand_name || '—'}</td>
                    <td className="p-3 text-right tabular-nums">{p.estoque_quantidade ?? '—'}</td>
                    <td className="p-3 text-right font-semibold tabular-nums text-emerald-400">
                      {Number(p.price) > 0 ? BRL(p.price) : 'Sob consulta'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left text-xs border-collapse">
              <thead className={`border-b ${isDark ? 'bg-slate-950 border-slate-800 text-slate-400' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
                <tr>
                  <th className="p-3 font-semibold">Data</th>
                  <th className="p-3 font-semibold">Cliente</th>
                  <th className="p-3 font-semibold">Fornecedor</th>
                  <th className="p-3 font-semibold">Modalidade</th>
                  <th className="p-3 font-semibold text-right">Valor líquido</th>
                </tr>
              </thead>
              <tbody className={`divide-y ${isDark ? 'divide-slate-800/60' : 'divide-slate-200'}`}>
                {loading ? (
                  <tr><td colSpan={5} className="p-8 text-center text-slate-400">Carregando...</td></tr>
                ) : rows.map((o) => (
                  <tr key={o.id} className={isDark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'}>
                    <td className="p-3 tabular-nums text-slate-400">{String(o.order_date || '').slice(0, 10)}</td>
                    <td className="p-3 font-medium">{o.customer_name}</td>
                    <td className="p-3">{o.supplier || 'Athena'}</td>
                    <td className="p-3 text-slate-400 capitalize">{o.origin || '—'}</td>
                    <td className="p-3 text-right font-semibold tabular-nums text-emerald-400">{BRL(o.net_amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="flex items-center justify-between text-xs text-slate-400">
          <span className="tabular-nums">Total: {total} registro(s) — Página {page} de {totalPages}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className={`px-2.5 py-1.5 rounded-lg border flex items-center gap-1 cursor-pointer disabled:opacity-40 ${surface}`}
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Anterior
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className={`px-2.5 py-1.5 rounded-lg border flex items-center gap-1 cursor-pointer disabled:opacity-40 ${surface}`}
            >
              Próxima <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
        </>)}
      </div>
    </div>
  );
}
