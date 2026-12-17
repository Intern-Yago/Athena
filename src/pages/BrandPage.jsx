import React, { useState, useEffect, useMemo } from 'react';
import ProductCard from '../components/ProductCard';
import Pagination from '../components/Pagination';
import NotFoundPage from './NotFoundPage';
import SearchBar from '../components/SearchBar';
import { Tag, ArrowLeft, Layers, ExternalLink, Globe, Search, LayoutGrid, List, SlidersHorizontal, Package, RefreshCw } from 'lucide-react';
import { sortProducts } from '../utils/productSorting';
import { buildProductRelationsMap, matchProductWithRelations } from '../utils/productSearch';
import { isProductPublished } from '../utils/imageUrl';
import { setPageSeo } from '../utils/seoManager';
import { useListingPage, pageHref, seedFromString } from '../utils/listingPage';

export default function BrandPage({
  brandId,
  brands = [],
  products = [],
  categories = [],
  onSelectProduct,
  isAdmin,
  onEditProduct,
  onDeleteProduct,
  onNavigate,
  comparisonList,
  onToggleComparison
}) {
  const [itemsPerPage, setItemsPerPage] = useState(12);
  const [sortBy, setSortBy] = useState('featured');
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'list'
  // Ordem "destaque" fixa por marca (antes era aleatória a cada visita): a página 2 mostra sempre os mesmos itens
  const [shuffleSeed, setShuffleSeed] = useState(() => seedFromString(brandId));
  useEffect(() => {
    setShuffleSeed(seedFromString(brandId));
  }, [brandId]);
  // Página atual na URL (?pagina=N), com link próprio e canonical da própria página
  const [currentPage, setCurrentPage] = useListingPage(brandId, [searchTerm, sortBy, itemsPerPage]);

  const brand = useMemo(() => {
    if (!brands || brands.length === 0) return null;
    const target = String(brandId || '').trim().toLowerCase();
    return brands.find((b) => 
      (b.id && String(b.id).toLowerCase() === target) || 
      (b.slug && String(b.slug).toLowerCase() === target) ||
      (b.name && String(b.name).toLowerCase() === target)
    ) || null;
  }, [brands, brandId]);


  const rawBrandProducts = (products || []).filter((p) => brand && p.brandId === brand.id && isProductPublished(p));

  // SEO Dinâmico (Title, Meta Description, Canonical e Schema Brand + ItemList + FAQPage para termos estratégicos como "scanner eaata")
  useEffect(() => {
    const slugFromUrl = typeof window !== 'undefined' ? window.location.pathname : `/marca/${brand?.slug || brandId}`;
    const bName = brand?.name || 'Marca Parceira';
    const bSlug = (brand?.slug || brand?.id || brandId || '').toLowerCase();
    const canonicalPath = `/marca/${brand?.slug || brand?.id || brandId}`;

    const isEaata = bSlug.includes('eaata') || bName.toLowerCase().includes('eaata');
    const customTitle = isEaata
      ? `Scanner EAATA Brasil (EAATA 90, 360Pro, PROG 5 e ECM 45) | Distribuidor Oficial Athena`
      : `Equipamentos ${bName} | Revenda Oficial - Athena Soluções Automotivas`;

    const desc = isEaata
      ? `Catálogo oficial EAATA Brasil na Athena: Scanner Automotivo EAATA 90 com Topologia e IA, EAATA 360Pro IMMO, Clonadora PROG 5 e ECM 45. Pronta-entrega e garantia!`
      : brand?.description
      ? `${brand.description.slice(0, 120)} Confira ${rawBrandProducts.length} equipamento(s) com pronta-entrega na Athena.`
      : `Catálogo oficial de equipamentos ${bName} na Athena Soluções Automotivas (${rawBrandProducts.length} produtos disponíveis com garantia de fábrica e pronta-entrega).`;

    const itemListElements = rawBrandProducts.slice(0, 20).map((prod, idx) => ({
      "@type": "ListItem",
      "position": idx + 1,
      "url": `https://www.athenaconsultoria.com.br/produto/${prod.slug || prod.id}`,
      "name": prod.name
    }));

    const schemaGraph = [
      {
        "@type": "CollectionPage",
        "name": customTitle,
        "description": desc,
        "url": `https://www.athenaconsultoria.com.br${brand ? pageHref(canonicalPath, currentPage) : slugFromUrl}`,
        "mainEntity": {
          "@type": "ItemList",
          "numberOfItems": rawBrandProducts.length,
          "itemListElement": itemListElements
        }
      }
    ];

    if (isEaata) {
      schemaGraph.push({
        "@type": "FAQPage",
        "mainEntity": [
          {
            "@type": "Question",
            "name": "Qual a diferença entre o Scanner EAATA 90 e o EAATA 360Pro?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "O Scanner Automotivo EAATA 90 é focado em diagnóstico avançado por topologia de rede colorida, Inteligência Artificial, protocolos CAN-FD/DoIP e 35 funções especiais de oficina. Já o EAATA 360Pro soma todos os recursos de diagnóstico avançado ao hardware dedicado de programação de chaves e imobilizadores (IMMO)."
            }
          },
          {
            "@type": "Question",
            "name": "Onde comprar Scanner EAATA e PROG 5 com garantia oficial no Brasil?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "A Athena Soluções Automotivas é distribuidora oficial homologada EAATA Brasil, com estoque próprio à pronta-entrega, faturamento para CNPJ e CPF, suporte técnico especializado e garantia de fábrica."
            }
          }
        ]
      });
    }

    setPageSeo({
      title: currentPage > 1 ? `${customTitle} - Página ${currentPage}` : customTitle,
      description: desc,
      canonicalPath: brand ? pageHref(canonicalPath, currentPage) : slugFromUrl,
      image: brand?.logo,
      schemaId: 'brand-page-json-ld',
      schemaData: {
        "@context": "https://schema.org",
        "@graph": schemaGraph
      }
    });
  }, [brand, brandId, rawBrandProducts.length, currentPage]);

  const normalizeText = (text) => {
    if (!text) return '';
    return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  };

  // Build bidirectional relation map across all catalog items
  const relationsMap = useMemo(() => {
    return buildProductRelationsMap(products);
  }, [products]);

  // Filter products by search term inside brand (with related products support)
  const filteredProducts = useMemo(() => {
    const rawTerm = searchTerm.trim();
    if (!rawTerm) return rawBrandProducts;

    const matched = [];
    for (const prod of rawBrandProducts) {
      const searchRes = matchProductWithRelations(prod, rawTerm, relationsMap, categories, brands);
      if (searchRes.matches) {
        matched.push({
          ...prod,
          _searchScore: searchRes.score || 0,
          _matchedVia: !searchRes.isDirectMatch ? searchRes.matchedViaProduct : null
        });
      }
    }

    matched.sort((a, b) => {
      const aDirect = !a._matchedVia ? 1 : 0;
      const bDirect = !b._matchedVia ? 1 : 0;
      if (bDirect !== aDirect) return bDirect - aDirect;
      return (b._searchScore || 0) - (a._searchScore || 0);
    });

    return matched;
  }, [rawBrandProducts, searchTerm, categories, brands, relationsMap]);

  // Sort products (Diversifies categories when sortBy === 'featured', or relevance when searching)
  const sortedProducts = useMemo(() => {
    if (searchTerm.trim() && sortBy === 'featured') {
      return filteredProducts;
    }
    return sortProducts(filteredProducts, sortBy, shuffleSeed);
  }, [filteredProducts, sortBy, shuffleSeed, searchTerm]);

  // Pagination calculation
  const totalPages = Math.ceil(sortedProducts.length / itemsPerPage);
  const safePage = Math.min(currentPage, Math.max(totalPages, 1));
  const paginatedProducts = sortedProducts.slice(
    (safePage - 1) * itemsPerPage,
    safePage * itemsPerPage
  );

  const goToPage = (pageNumber) => {
    setCurrentPage(pageNumber, { push: true });
    window.scrollTo({ top: 200, behavior: 'smooth' });
  };
  if (!brand) {
    return (
      <NotFoundPage
        onNavigate={onNavigate}
        message="A marca de fabricante solicitada não foi encontrada em nossa rede de parceiros."
      />
    );
  }

  return (
    <div className="py-10">
      <div className="container-custom space-y-8">
        
        {/* Back Button & Breadcrumbs */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200/80 pb-4 text-xs">
          <button 
            onClick={() => onNavigate('brands')}
            className="btn-secondary text-xs py-2 px-3.5 gap-1.5 font-bold"
          >
            <ArrowLeft className="w-4 h-4 text-sky-600 shrink-0" />
            <span>Voltar para Fabricantes</span>
          </button>

          <div className="flex items-center gap-2 text-slate-500 font-medium hidden sm:flex">
            <span onClick={() => onNavigate('catalog')} className="hover:text-amber-600 cursor-pointer">Catálogo</span>
            <span>/</span>
            <span onClick={() => onNavigate('brands')} className="hover:text-amber-600 cursor-pointer">Marcas</span>
            <span>/</span>
            <span className="text-slate-900 font-bold">{brand.name}</span>
          </div>
        </div>

        {/* Brand Banner Header Card */}
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5 text-center sm:text-left">
            
            {/* Logo Image or Fallback Badge */}
            <div className="w-24 h-24 rounded-2xl bg-slate-50 border border-slate-200 overflow-hidden flex items-center justify-center p-3 shrink-0 shadow-xs">
              {brand.logo ? (
                <img 
                  src={brand.logo} 
                  alt={brand.name} 
                  loading="lazy"
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = 'https://images.unsplash.com/photo-1619642751034-765dfdf7c58e?w=200&auto=format&fit=crop&q=80';
                  }}
                  className="max-h-full max-w-full object-contain"
                />
              ) : (
                <Tag className="w-10 h-10 text-sky-600" />
              )}
            </div>

            <div className="space-y-2 max-w-xl">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-50 text-sky-800 border border-sky-200 text-xs font-bold">
                <Tag className="w-3.5 h-3.5 text-sky-600" /> Fabricante Homologado
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                {brand.name}
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                {brand.description || 'Equipamentos automotivos de alta performance e garantia de fábrica.'}
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row md:flex-col items-center gap-3 shrink-0">
            {/* Partner Website Button */}
            {brand.websiteUrl && (
              <a
                href={brand.websiteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary text-xs font-bold py-2.5 px-4 text-sky-900 border-sky-300 bg-sky-50/60 hover:bg-sky-100 flex items-center gap-2 shadow-xs"
              >
                <Globe className="w-4 h-4 text-sky-600" />
                <span>Visitar Site Oficial</span>
                <ExternalLink className="w-3.5 h-3.5 text-sky-500" />
              </a>
            )}

            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 text-center w-full min-w-[160px]">
              <span className="text-2xl font-extrabold text-sky-700 font-display block">
                {rawBrandProducts.length}
              </span>
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block mt-0.5">
                Equipamento(s)
              </span>
            </div>
          </div>
        </div>

        {/* Brand Product Grid Header & Controls */}
        <div className="space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
                Equipamentos {brand.name}
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                  {sortedProducts.length} encontrados
                </span>
              </h2>
            </div>

            {/* Filter / Search / Sort Controls */}
            <div className="flex flex-wrap items-center gap-3">
              {/* Mini Search inside Brand */}
              <SearchBar
                value={searchTerm}
                onChange={setSearchTerm}
                placeholder={`Buscar em ${brand.name}...`}
                variant="compact"
              />

              {/* Sort Dropdown */}
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-bold text-slate-500 hidden sm:inline">Ordenar:</span>
                <select
                  aria-label="Ordenar produtos da marca"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  className="text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-slate-700 outline-none focus:ring-1 focus:ring-amber-500"
                >
                  <option value="featured">Mais Relevantes</option>
                  <option value="name-az">Nome (A-Z)</option>
                  <option value="price-low">Menor Preço</option>
                  <option value="price-high">Maior Preço</option>
                </select>

                {sortBy === 'featured' && (
                  <button
                    type="button"
                    onClick={() => {
                      setShuffleSeed(Math.floor(Math.random() * 1000000));
                      setCurrentPage(1);
                    }}
                    className="p-1.5 text-slate-500 hover:text-amber-700 hover:bg-amber-50 rounded-xl transition-all border border-slate-200 bg-white group"
                    title="Nova combinação de destaques"
                  >
                    <RefreshCw className="w-3.5 h-3.5 group-hover:rotate-180 transition-transform duration-500 text-amber-600" />
                  </button>
                )}
              </div>

              {/* Items Per Page */}
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-bold text-slate-500 hidden sm:inline">Exibir:</span>
                <select
                  aria-label="Quantidade de itens por página"
                  value={itemsPerPage}
                  onChange={(e) => setItemsPerPage(Number(e.target.value))}
                  className="text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-slate-700 outline-none focus:ring-1 focus:ring-amber-500"
                >
                  <option value={12}>12 por pág.</option>
                  <option value={24}>24 por pág.</option>
                  <option value={48}>48 por pág.</option>
                </select>
              </div>

              {/* Grid / List View Toggle */}
              <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className={`p-1.5 rounded-lg transition-colors ${viewMode === 'grid' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'}`}
                  title="Visualização em Grade"
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  className={`p-1.5 rounded-lg transition-colors ${viewMode === 'list' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'}`}
                  title="Visualização em Lista"
                >
                  <List className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Product Grid / List */}
          {paginatedProducts.length > 0 ? (
            <>
              <div className={
                viewMode === 'grid'
                  ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6"
                  : "flex flex-col space-y-4"
              }>
                {paginatedProducts.map((product) => {
                  const category = categories.find((c) => c.id === product.categoryId);
                  return (
                    <ProductCard
                      key={product.id}
                      product={product}
                      category={category}
                      brand={brand}
                      onSelectProduct={onSelectProduct}
                      isAdmin={isAdmin}
                      onEditProduct={onEditProduct}
                      onDeleteProduct={onDeleteProduct}
                      isInComparison={comparisonList?.some((p) => p.id === product.id)}
                      onToggleComparison={onToggleComparison}
                      viewMode={viewMode}
                    />
                  );
                })}
              </div>

              {/* Pagination Controls */}
              <Pagination
                currentPage={safePage}
                totalPages={totalPages}
                getPageHref={(n) => pageHref(`/marca/${brand.slug || brand.id}`, n)}
                totalItems={sortedProducts.length}
                itemsPerPage={itemsPerPage}
                onPageChange={goToPage}
                itemName={`equipamentos ${brand.name}`}
              />
            </>
          ) : (
            <div className="bg-white p-12 rounded-3xl border border-slate-200 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center mx-auto text-slate-400">
                <Package className="w-6 h-6" />
              </div>
              <p className="text-sm font-semibold text-slate-600">
                {searchTerm 
                  ? `Nenhum equipamento da marca ${brand.name} corresponde à busca "${searchTerm}".`
                  : `Nenhum equipamento cadastrado para a marca ${brand.name} no momento.`}
              </p>
              {searchTerm ? (
                <button onClick={() => setSearchTerm('')} className="btn-secondary text-xs">
                  Limpar Busca
                </button>
              ) : (
                <button onClick={() => onNavigate('catalog')} className="btn-gold text-xs">
                  Ver todo o catálogo
                </button>
              )}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
