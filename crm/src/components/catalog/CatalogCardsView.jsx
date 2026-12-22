import React, { useEffect, useMemo, useState } from 'react';
import { Search, ChevronLeft, ChevronRight, Package, Barcode, Printer, Check, X, Tag, ChevronDown, ExternalLink, Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { barcodeSvg } from './barcodeSvg';

const PER_PAGE = 24;
export const BRL = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function boletoText(b) {
  if (!b) return '—';
  return `${BRL(b.entrada)} + ${b.parcelas}× ${BRL(b.parcela)}`;
}

/** Todas as opções de preço de um produto, para escolher qual vai na etiqueta. */
function priceOptions(p) {
  const out = [];
  if (Number(p.price) > 0) out.push({ key: 'catalogo', label: 'Preço do catálogo', valor: Number(p.price) });
  const pt = p.price_tables || {};
  const add = (prefix, tabelas) => {
    for (const t of tabelas || []) {
      for (const v of t.valores || []) {
        if (v.valor != null) out.push({ key: `${prefix}${t.titulo} · ${v.rotulo}`, label: `${prefix}${t.titulo} · ${v.rotulo}`, valor: v.valor });
      }
    }
  };
  add('', pt.tabelas);
  for (const o of pt.opcoes || []) add(`${o.nome} · `, o.tabelas);
  return out;
}

function PriceTable({ tabela, isDark }) {
  return (
    <div className={`rounded-lg border p-2 ${isDark ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'}`}>
      <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400 mb-1">{tabela.titulo}</div>
      <dl className="space-y-0.5">
        {tabela.valores.map((v) => (
          <div key={v.rotulo} className="flex items-baseline justify-between gap-2 text-[11px]">
            <dt className="text-slate-400">{v.rotulo}</dt>
            <dd className="font-mono font-semibold text-emerald-500 tabular-nums text-right">
              {v.boleto ? boletoText(v.boleto) : BRL(v.valor)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

const NUM = (v) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

/** Colunas com nome curto (EAATA) viram uma tabela só: linhas = forma de pagamento, colunas = SP / fora SP... */
export function PriceTables({ tabelas, isDark }) {
  if (!tabelas?.length) return null;
  if (tabelas.length > 1 && tabelas.every((t) => t.curto)) {
    const rotulos = [...new Set(tabelas.flatMap((t) => t.valores.map((v) => v.rotulo)))];
    const cell = (t, r) => {
      const v = t.valores.find((x) => x.rotulo === r);
      if (!v) return <span className="text-slate-600">—</span>;
      if (v.boleto) return <span title={boletoText(v.boleto)}>{NUM(v.boleto.entrada)} + {v.boleto.parcelas}×{NUM(v.boleto.parcela)}</span>;
      return NUM(v.valor);
    };
    return (
      <div className={`rounded-lg border overflow-x-auto ${isDark ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200'}`}>
        <table className="w-full text-[11px] border-collapse">
          <thead>
            <tr className="text-[10px] uppercase tracking-wide text-slate-400">
              <th className="p-1.5 text-left font-semibold normal-case tracking-normal" scope="col">em R$</th>
              {tabelas.map((t) => <th key={t.titulo} scope="col" title={t.titulo} className="p-1.5 text-right font-semibold">{t.curto}</th>)}
            </tr>
          </thead>
          <tbody>
            {rotulos.map((r) => (
              <tr key={r} className={`border-t ${isDark ? 'border-slate-800' : 'border-slate-100'}`}>
                <th scope="row" className="p-1.5 text-left font-normal text-slate-400 whitespace-nowrap">{r}</th>
                {tabelas.map((t) => (
                  <td key={t.titulo} className="p-1.5 text-right font-semibold text-emerald-500 tabular-nums whitespace-nowrap">{cell(t, r)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      {tabelas.map((t) => <PriceTable key={t.titulo} tabela={t} isDark={isDark} />)}
    </div>
  );
}

// Detalhes do site (descrição, fotos, especificações), buscados só quando alguém clica: guardados para não buscar de novo.
const detailsCache = new Map();
function useProductDetails() {
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  return React.useCallback((id) => {
    if (!detailsCache.has(id)) {
      const pr = fetch(`${API_BASE_URL}/crm/catalog/products/${encodeURIComponent(id)}/details`, { headers: getAuthHeaders() })
        .then((r) => r.json())
        .then((j) => { if (!j.success) throw new Error(j.error || 'Erro ao buscar a descrição'); return j.data; })
        .catch((e) => { detailsCache.delete(id); throw e; });
      detailsCache.set(id, pr);
    }
    return detailsCache.get(id);
  }, [API_BASE_URL, getAuthHeaders]);
}

/** Foto em tela cheia, com as outras fotos do produto. Esc ou clique fora fecha; setas trocam. */
function ImageLightbox({ name, images, index, onIndex, onClose }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') onIndex((index + 1) % images.length);
      else if (e.key === 'ArrowLeft') onIndex((index - 1 + images.length) % images.length);
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [index, images.length, onIndex, onClose]);
  const many = images.length > 1;
  return (
    <div className="fixed inset-0 z-50 bg-black/90 flex flex-col" role="dialog" aria-modal="true" aria-label={`Foto: ${name}`} onClick={onClose}>
      <div className="flex items-center justify-between gap-3 px-4 py-3 text-white" onClick={(e) => e.stopPropagation()}>
        <p className="text-sm font-semibold truncate">{name}</p>
        <div className="flex items-center gap-3 shrink-0">
          {many && <span className="text-xs text-white/70 tabular-nums">{index + 1} / {images.length}</span>}
          <button type="button" onClick={onClose} aria-label="Fechar foto" className="p-2 rounded-lg hover:bg-white/10 cursor-pointer"><X className="w-5 h-5" /></button>
        </div>
      </div>
      <div className="relative flex-1 min-h-0 flex items-center justify-center px-4 pb-4">
        <img src={images[index]} alt={name} className="max-w-full max-h-full object-contain rounded-xl bg-white" onClick={(e) => e.stopPropagation()} />
        {many && (
          <>
            <button type="button" aria-label="Foto anterior" onClick={(e) => { e.stopPropagation(); onIndex((index - 1 + images.length) % images.length); }} className="absolute left-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer"><ChevronLeft className="w-6 h-6" /></button>
            <button type="button" aria-label="Próxima foto" onClick={(e) => { e.stopPropagation(); onIndex((index + 1) % images.length); }} className="absolute right-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer"><ChevronRight className="w-6 h-6" /></button>
          </>
        )}
      </div>
      {many && (
        <div className="flex gap-2 justify-center px-4 pb-4 overflow-x-auto" onClick={(e) => e.stopPropagation()}>
          {images.map((src, i) => (
            <button key={src} type="button" onClick={() => onIndex(i)} aria-label={`Foto ${i + 1}`} className={`w-14 h-14 shrink-0 rounded-lg overflow-hidden bg-white border-2 cursor-pointer ${i === index ? 'border-amber-500' : 'border-transparent opacity-70'}`}>
              <img src={src} alt="" className="w-full h-full object-contain" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ProductCard({ p, isDark, selected, onToggle }) {
  const [openOpt, setOpenOpt] = useState(null);
  const getDetails = useProductDetails();
  const [details, setDetails] = useState(null);
  const [detailsError, setDetailsError] = useState('');
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [lightbox, setLightbox] = useState(null); // índice da foto aberta
  const loadDetails = () => {
    if (details || loadingDetails) return;
    setLoadingDetails(true);
    setDetailsError('');
    getDetails(p.id).then(setDetails).catch((e) => setDetailsError(e.message)).finally(() => setLoadingDetails(false));
  };
  const openImage = () => { setLightbox(0); loadDetails(); };
  const toggleInfo = () => { setShowInfo((v) => !v); loadDetails(); };
  const gallery = details?.images?.length ? details.images : p.image ? [p.image] : [];
  const pt = p.price_tables || {};
  const hasTables = (pt.tabelas || []).length > 0 || (pt.opcoes || []).length > 0;
  const surface = isDark ? 'bg-slate-900/90 border-slate-800/80' : 'bg-white border-slate-200';

  return (
    <article className={`rounded-2xl border p-4 flex flex-col gap-3 ${surface} ${selected ? 'ring-2 ring-amber-500' : ''}`}>
      <div className="flex gap-3">
        <div className={`w-20 h-20 rounded-xl border shrink-0 overflow-hidden flex items-center justify-center ${isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-100 border-slate-200'}`}>
          {p.image ? (
            <button type="button" onClick={openImage} aria-label={`Ampliar foto de ${p.name}`} title="Ampliar foto" className="w-full h-full cursor-zoom-in">
              <img src={p.image} alt="" loading="lazy" className="w-full h-full object-contain p-1" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
            </button>
          ) : (
            <Package className="w-8 h-8 text-slate-500/40" />
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 mb-1">
            <span className={`text-[10px] font-mono px-2 py-0.5 rounded-md font-bold ${isDark ? 'bg-slate-800 text-amber-400' : 'bg-amber-50 text-amber-800 border border-amber-200'}`}>
              {p.sku || 'sem SKU'}
            </span>
            {p.brand_name && <span className="text-[10px] px-2 py-0.5 rounded-md font-semibold bg-slate-500/10 text-slate-400">{p.brand_name}</span>}
            {p.status !== 'published' && <span className="text-[10px] px-2 py-0.5 rounded-md font-semibold bg-slate-500/10 text-slate-500">rascunho</span>}
          </div>
          <h2 className="text-sm leading-tight">
            <button
              type="button"
              onClick={toggleInfo}
              aria-expanded={showInfo}
              title="Ver descrição do produto"
              className={`text-left font-bold line-clamp-2 cursor-pointer hover:text-amber-500 hover:underline underline-offset-2 ${isDark ? 'text-white' : 'text-slate-900'}`}
            >
              {p.name}
            </button>
          </h2>
          <div className="mt-1 text-[11px] text-slate-400 flex flex-wrap gap-x-3">
            <span>Estoque Omie: <strong className="tabular-nums">{p.estoque_quantidade ?? '—'}</strong></span>
            {p.crm_stock != null && <span>Estoque CRM: <strong className="tabular-nums">{p.crm_stock}</strong></span>}
          </div>
        </div>
      </div>

      {showInfo && (
        <div className={`rounded-xl border p-3 text-xs space-y-2 ${isDark ? 'bg-slate-950/70 border-slate-800/80 text-slate-300' : 'bg-slate-50 border-slate-200 text-slate-700'}`}>
          {loadingDetails && <p className="flex items-center gap-1.5 text-slate-400"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Buscando a descrição do site…</p>}
          {detailsError && <p className="text-rose-400">{detailsError}</p>}
          {details && (
            <>
              {details.resumo
                ? details.resumo.split('\n\n').map((par, i) => <p key={i} className="leading-relaxed">{par}</p>)
                : <p className="italic text-slate-400">Este produto ainda não tem descrição no site.</p>}
              {details.specs?.length > 0 && (
                <ul className="space-y-0.5 text-[11px] text-slate-400">
                  {details.specs.slice(0, 6).map((sp) => <li key={sp}>• {sp}</li>)}
                </ul>
              )}
              {details.url && (
                <a href={details.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-amber-500 hover:underline">
                  Ver no site <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </>
          )}
        </div>
      )}

      <div className={`rounded-xl border p-2.5 space-y-2 ${isDark ? 'bg-slate-950/70 border-slate-800/80' : 'bg-slate-50 border-slate-200'}`}>
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Preço do catálogo</span>
          <strong className={`font-mono tabular-nums ${Number(p.price) > 0 ? 'text-emerald-500' : 'text-rose-400'}`}>
            {Number(p.price) > 0 ? BRL(p.price) : 'sem preço'}
          </strong>
        </div>
        {hasTables && (
          <>
            <PriceTables tabelas={pt.tabelas} isDark={isDark} />
            {(pt.opcoes || []).map((o) => (
              <div key={o.sku} className={`rounded-lg border ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
                <button
                  type="button"
                  onClick={() => setOpenOpt(openOpt === o.sku ? null : o.sku)}
                  aria-expanded={openOpt === o.sku}
                  className="w-full flex items-center justify-between gap-2 px-2 py-1.5 text-[11px] font-semibold cursor-pointer"
                >
                  <span className="truncate">Opção: {o.nome}</span>
                  <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform ${openOpt === o.sku ? 'rotate-180' : ''}`} />
                </button>
                {openOpt === o.sku && (
                  <div className="p-2 pt-0">
                    <PriceTables tabelas={o.tabelas} isDark={isDark} />
                  </div>
                )}
              </div>
            ))}
            <p className="text-[10px] text-slate-500">Fonte: {pt.fonte}</p>
          </>
        )}
        {pt.aviso && <p className="text-[10px] text-amber-500">{pt.aviso}</p>}
      </div>

      <div className="flex items-center justify-between gap-2 mt-auto">
        <div className="min-w-0 text-[11px] text-slate-400 flex items-center gap-1.5">
          <Barcode className="w-3.5 h-3.5 shrink-0" />
          {p.barcodes?.length ? (
            <span className="font-mono truncate" title={p.barcodes.join(', ')}>{p.barcodes.join(' · ')}</span>
          ) : (
            <span className="italic">sem código de barras</span>
          )}
        </div>
        <button
          type="button"
          onClick={() => onToggle(p)}
          className={`shrink-0 px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer border ${
            selected ? 'bg-amber-500 border-amber-500 text-slate-950' : isDark ? 'border-slate-700 text-slate-300 hover:border-amber-500' : 'border-slate-300 text-slate-600 hover:border-amber-500'
          }`}
        >
          {selected ? <Check className="w-3.5 h-3.5" /> : <Tag className="w-3.5 h-3.5" />}
          {selected ? 'Na etiqueta' : 'Etiqueta'}
        </button>
      </div>
      {lightbox != null && gallery.length > 0 && (
        <ImageLightbox name={p.name} images={gallery} index={Math.min(lightbox, gallery.length - 1)} onIndex={setLightbox} onClose={() => setLightbox(null)} />
      )}
    </article>
  );
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function printLabels(items) {
  const labels = items.map(({ p, priceKey, barcode }) => {
    const opt = priceOptions(p).find((o) => o.key === priceKey);
    return `<div class="lbl">
      <div class="name">${escapeHtml(p.name)}</div>
      <div class="price">${opt ? escapeHtml(BRL(opt.valor)) : 'Consulte'}</div>
      <div class="bc">${barcode ? barcodeSvg(barcode) : `<div class="sku">${escapeHtml(p.sku || '')}</div>`}</div>
    </div>`;
  }).join('');
  const w = window.open('', '_blank', 'width=900,height=700');
  if (!w) return false;
  w.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Etiquetas de preço</title>
  <style>
    @page { size: A4; margin: 8mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #000; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; }
    .lbl { border: 1px dashed #999; border-radius: 2mm; padding: 3mm; height: 38mm; display: flex; flex-direction: column; justify-content: space-between; break-inside: avoid; }
    .name { font-size: 9pt; font-weight: 700; line-height: 1.15; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
    .price { font-size: 18pt; font-weight: 800; letter-spacing: -0.5px; }
    .bc { height: 13mm; display: flex; align-items: flex-end; justify-content: center; }
    .bc svg { height: 13mm; width: auto; max-width: 100%; }
    .sku { font-family: monospace; font-size: 9pt; }
    .bar { padding: 8px; font-size: 12px; display: flex; gap: 8px; align-items: center; }
    @media print { .bar { display: none; } }
  </style></head><body>
  <div class="bar"><button onclick="window.print()">Imprimir</button><span>${items.length} etiqueta(s). Recorte nas linhas tracejadas.</span></div>
  <div class="grid">${labels}</div>
  <script>window.onload = () => setTimeout(() => window.print(), 300);</script>
  </body></html>`);
  w.document.close();
  return true;
}

export default function CatalogCardsView() {
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  const { isDark } = useTheme();
  const [search, setSearch] = useState('');
  const [brand, setBrand] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [brands, setBrands] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState({}); // id → { p, priceKey, barcode }
  const [trayOpen, setTrayOpen] = useState(false);
  const [popupBlocked, setPopupBlocked] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setLoading(true);
      setError('');
      const qs = new URLSearchParams({ search, page: String(page), limit: String(PER_PAGE) });
      if (brand) qs.set('brand', brand);
      fetch(`${API_BASE_URL}/crm/catalog/products?${qs}`, { headers: getAuthHeaders() })
        .then((r) => r.json())
        .then((j) => {
          if (!j.success) throw new Error(j.error || 'Falha ao carregar o catálogo');
          setRows(j.data || []);
          setTotal(Number(j.total || 0));
          if (Array.isArray(j.brands) && j.brands.length) setBrands(j.brands);
        })
        .catch((e) => setError(e.message || 'Falha ao carregar o catálogo'))
        .finally(() => setLoading(false));
    }, 250);
    return () => clearTimeout(timer);
  }, [search, brand, page, API_BASE_URL, getAuthHeaders]);

  const totalPages = Math.max(1, Math.ceil(total / PER_PAGE));
  const selList = useMemo(() => Object.values(selected), [selected]);
  const surface = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const field = `px-3 py-2 rounded-xl text-xs border outline-none ${isDark ? 'bg-slate-950 border-slate-800 text-white' : 'bg-white border-slate-300'}`;

  const toggle = (p) => {
    setSelected((cur) => {
      const next = { ...cur };
      if (next[p.id]) delete next[p.id];
      else next[p.id] = { p, priceKey: priceOptions(p)[0]?.key || '', barcode: p.barcodes?.[0] || '' };
      return next;
    });
  };
  const updateSel = (id, patch) => setSelected((cur) => ({ ...cur, [id]: { ...cur[id], ...patch } }));

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Buscar por nome, SKU, marca ou código de barras..."
            aria-label="Buscar no catálogo"
            className={`w-full pl-9 ${field}`}
          />
        </div>
        <select value={brand} onChange={(e) => { setBrand(e.target.value); setPage(1); }} aria-label="Filtrar por marca" className={field}>
          <option value="">Todas as marcas</option>
          {brands.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.total})</option>)}
        </select>
        {selList.length > 0 && (
          <button type="button" onClick={() => setTrayOpen(true)} className="px-3 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center gap-1.5 cursor-pointer">
            <Printer className="w-4 h-4" /> Etiquetas ({selList.length})
          </button>
        )}
      </div>

      {error && <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-400 text-xs p-3">{error}</div>}

      {loading && rows.length === 0 ? (
        <div className="p-12 text-center text-xs text-slate-400">Carregando catálogo...</div>
      ) : rows.length === 0 ? (
        <div className="p-12 text-center text-xs text-slate-400">Nenhum produto encontrado.</div>
      ) : (
        <div className={`grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 ${loading ? 'opacity-60' : ''}`}>
          {rows.map((p) => <ProductCard key={p.id} p={p} isDark={isDark} selected={!!selected[p.id]} onToggle={toggle} />)}
        </div>
      )}

      <div className="flex items-center justify-between text-xs text-slate-400">
        <span className="tabular-nums">Total: {total} produto(s) — Página {page} de {totalPages}</span>
        <div className="flex items-center gap-2">
          <button type="button" disabled={page <= 1} onClick={() => setPage((x) => Math.max(1, x - 1))} className={`px-2.5 py-1.5 rounded-lg border flex items-center gap-1 cursor-pointer disabled:opacity-40 ${surface}`}>
            <ChevronLeft className="w-3.5 h-3.5" /> Anterior
          </button>
          <button type="button" disabled={page >= totalPages} onClick={() => setPage((x) => Math.min(totalPages, x + 1))} className={`px-2.5 py-1.5 rounded-lg border flex items-center gap-1 cursor-pointer disabled:opacity-40 ${surface}`}>
            Próxima <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {trayOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Etiquetas de preço">
          <div className={`w-full max-w-3xl max-h-[85vh] flex flex-col rounded-2xl border ${surface}`}>
            <div className="flex items-center justify-between p-4 border-b border-slate-800/60">
              <h3 className="font-bold text-sm flex items-center gap-2"><Printer className="w-4 h-4 text-amber-500" /> Etiquetas de preço ({selList.length})</h3>
              <button type="button" onClick={() => setTrayOpen(false)} aria-label="Fechar" className="p-1 rounded-lg hover:bg-slate-500/10 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="overflow-y-auto p-4 space-y-2">
              <p className="text-[11px] text-slate-400">Escolha qual preço e qual código vão em cada etiqueta. Saem 3 por linha numa folha A4.</p>
              {selList.map(({ p, priceKey, barcode }) => {
                const opts = priceOptions(p);
                return (
                  <div key={p.id} className={`rounded-xl border p-3 flex flex-col md:flex-row md:items-center gap-2 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-semibold truncate" title={p.name}>{p.name}</div>
                      <div className="text-[10px] font-mono text-slate-400">{p.sku}</div>
                    </div>
                    <select value={priceKey} onChange={(e) => updateSel(p.id, { priceKey: e.target.value })} aria-label="Preço da etiqueta" className={`${field} md:w-64`}>
                      {opts.length === 0 && <option value="">Sem preço (sai "Consulte")</option>}
                      {opts.map((o) => <option key={o.key} value={o.key}>{o.label}: {BRL(o.valor)}</option>)}
                    </select>
                    <select value={barcode} onChange={(e) => updateSel(p.id, { barcode: e.target.value })} aria-label="Código de barras da etiqueta" className={`${field} md:w-44`}>
                      {(p.barcodes || []).map((c) => <option key={c} value={c}>{c}</option>)}
                      {p.sku && <option value={p.sku}>SKU: {p.sku}</option>}
                      <option value="">Sem código</option>
                    </select>
                    <button type="button" onClick={() => toggle(p)} aria-label="Tirar da lista" className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 cursor-pointer"><X className="w-4 h-4" /></button>
                  </div>
                );
              })}
            </div>
            <div className="p-4 border-t border-slate-800/60 flex items-center justify-between gap-2">
              <button type="button" onClick={() => { setSelected({}); setTrayOpen(false); }} className="text-xs text-slate-400 hover:text-rose-400 cursor-pointer">Limpar lista</button>
              <div className="flex items-center gap-3">
                {popupBlocked && <span className="text-[11px] text-amber-500">O navegador bloqueou a janela. Libere pop-ups para o CRM.</span>}
                <button
                  type="button"
                  onClick={() => setPopupBlocked(!printLabels(selList))}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4" /> Imprimir
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
