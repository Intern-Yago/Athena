import React, { useState, useEffect } from 'react';
import { Search, TrendingUp, MessageSquare, Globe } from 'lucide-react';

export default function ProductDemandTab({ apiBaseUrl, API_BASE_URL, authToken, getAuthHeaders }) {
  const resolvedBaseUrl = apiBaseUrl || API_BASE_URL || '';
  const [search, setSearch] = useState('');
  const [brand, setBrand] = useState('all');
  const [sort, setSort] = useState('most'); // 'most' | 'least'
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setLoading(true);
      const headers = typeof getAuthHeaders === 'function'
        ? getAuthHeaders()
        : (authToken ? { Authorization: `Bearer ${authToken}` } : {});
      const url = `${resolvedBaseUrl}/crm/analytics/product-demand?brand=${encodeURIComponent(brand)}&search=${encodeURIComponent(search)}&sort=${sort}&limit=50`;
      fetch(url, { headers })
        .then((r) => r.json())
        .then((j) => {
          if (j.success && Array.isArray(j.data)) setRows(j.data);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }, 220);
    return () => clearTimeout(timer);
  }, [search, brand, sort, resolvedBaseUrl, authToken, getAuthHeaders]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-amber-500" aria-hidden="true" />
            Demanda de Produtos (Site + WhatsApp/Kommo)
          </h2>
          <p className="text-xs text-slate-500">
            Consulte os produtos mais ou menos procurados por marca, somando buscas no catálogo com citações no WhatsApp.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <label htmlFor="product-demand-search" className="sr-only">
            Buscar produto ou SKU na demanda consolidada
          </label>
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            id="product-demand-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Ex.: politriz, SGT-7503, scanner..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs outline-none focus:border-amber-500"
          />
        </div>
        <div>
          <label htmlFor="product-demand-brand" className="sr-only">Filtrar demanda por marca</label>
          <select
            id="product-demand-brand"
            value={brand}
            onChange={(e) => setBrand(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white cursor-pointer"
          >
            <option value="all">Todas as marcas</option>
            <option value="sigma">Sigma Tools</option>
            <option value="eaata">EAATA</option>
            <option value="mahovi">Mahovi</option>
            <option value="delta">Delta Pro</option>
          </select>
        </div>
        <div>
          <label htmlFor="product-demand-sort" className="sr-only">Ordenar produtos por volume de procura</label>
          <select
            id="product-demand-sort"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white cursor-pointer"
          >
            <option value="most">Mais procurados</option>
            <option value="least">Menos procurados (menor demanda)</option>
          </select>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <caption className="sr-only">
            Ranking consolidado de demanda de produtos somando buscas no site e citações comerciais no WhatsApp
          </caption>
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
            <tr>
              <th scope="col" className="p-3 font-semibold">SKU</th>
              <th scope="col" className="p-3 font-semibold">Produto</th>
              <th scope="col" className="p-3 font-semibold">Marca</th>
              <th scope="col" className="p-3 font-semibold text-right">
                <span className="inline-flex items-center gap-1">
                  <Globe className="w-3.5 h-3.5" aria-hidden="true" /> Site
                </span>
              </th>
              <th scope="col" className="p-3 font-semibold text-right">
                <span className="inline-flex items-center gap-1">
                  <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" /> WhatsApp
                </span>
              </th>
              <th scope="col" className="p-3 font-semibold text-right">Demanda total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {loading ? (
              <tr><td colSpan={6} className="p-8 text-center text-slate-400">Calculando demanda...</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={6} className="p-8 text-center text-slate-400">Nenhum produto encontrado para este filtro.</td></tr>
            ) : rows.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <td className="p-3 font-mono text-[11px] text-slate-500">{r.sku || '—'}</td>
                <td className="p-3 font-medium text-slate-900 max-w-md truncate">{r.name}</td>
                <td className="p-3 text-slate-500">{r.brand_name}</td>
                <td className="p-3 text-right tabular-nums text-slate-700">{r.siteHits}</td>
                <td className="p-3 text-right tabular-nums text-emerald-600 font-semibold">{r.wppHits}</td>
                <td className="p-3 text-right tabular-nums font-bold text-amber-600">{r.totalDemand}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
