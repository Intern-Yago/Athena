import React, { useState, useEffect, useMemo } from 'react';
import ProductCard from '../components/ProductCard';
import Pagination from '../components/Pagination';
import NotFoundPage from './NotFoundPage';
import SearchBar from '../components/SearchBar';
import { Layers, ArrowLeft, Package, Search, LayoutGrid, List, SlidersHorizontal, RefreshCw } from 'lucide-react';
import { sortProducts } from '../utils/productSorting';
import { buildProductRelationsMap, matchProductWithRelations } from '../utils/productSearch';
import { isProductPublished } from '../utils/imageUrl';
import { setPageSeo } from '../utils/seoManager';
import { useListingPage, pageHref, seedFromString } from '../utils/listingPage';

export default function CategoryPage({ 
  categoryId, 
  categories = [], 
  products = [], 
  brands = [], 
  onSelectProduct, 
  isAdmin, 
  onEditProduct, 
  onDeleteProduct, 
  onNavigate,
  comparisonList,
  onToggleComparison,
  initialPriorityQuery = ''
}) {
  const [itemsPerPage, setItemsPerPage] = useState(12);
  const [sortBy, setSortBy] = useState('featured');
  const [searchTerm, setSearchTerm] = useState('');
  const [priorityQuery, setPriorityQuery] = useState(initialPriorityQuery || '');
  const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'list'
  // Ordem "destaque" fixa por categoria (antes era aleatória a cada visita): a página 2 mostra sempre os mesmos itens
  const [shuffleSeed, setShuffleSeed] = useState(() => seedFromString(categoryId));
  useEffect(() => {
    setShuffleSeed(seedFromString(categoryId));
  }, [categoryId]);
  // Página atual na URL (?pagina=N), com link próprio e canonical da própria página
  const [currentPage, setCurrentPage] = useListingPage(categoryId, [searchTerm, sortBy, itemsPerPage]);

  useEffect(() => {
    setPriorityQuery(initialPriorityQuery || '');
  }, [initialPriorityQuery, categoryId]);

  const category = (categories || []).find((c) => c.id === categoryId || c.slug === categoryId);


  const rawCategoryProducts = (products || []).filter((p) => category && p.categoryId === category.id && isProductPublished(p));

  // SEO Dinâmico (Title, Meta Description, Canonical e Schema CollectionPage + ItemList) para indexação de categorias no Google
  useEffect(() => {
    const slugFromUrl = typeof window !== 'undefined' ? window.location.pathname : `/categoria/${category?.slug || categoryId}`;
    const catName = category?.name || 'Equipamentos Automotivos';
    const catSlug = category?.slug || category?.id || categoryId;
    const canonicalPath = `/categoria/${catSlug}`;
    const desc = category?.description
      ? `${category.description.slice(0, 135)} Confira ${rawCategoryProducts.length} equipamento(s) com garantia na Athena.`
      : `Catálogo de ${catName} para oficinas mecânicas e auto centers (${rawCategoryProducts.length} equipamentos disponíveis). Pronta-entrega e suporte técnico na Athena.`;

    const itemListElements = rawCategoryProducts.slice(0, 20).map((prod, idx) => ({
      "@type": "ListItem",
      "position": idx + 1,
      "url": `https://www.athenaconsultoria.com.br/produto/${prod.slug || prod.id}`,
      "name": prod.name
    }));

    const isScannerCat = catSlug.toLowerCase().includes('scanner') || catName.toLowerCase().includes('scanner');
    const customCatTitle = isScannerCat
      ? `Scanners Automotivos Profissionais (EAATA 90, 360Pro, Thinkcar Stärkx) | Athena`
      : `${catName} para Oficina Mecânica | Pronta-Entrega - Athena Soluções Automotivas`;
    const customCatDesc = isScannerCat
      ? `Compare Scanners Automotivos com Topologia e IA: Scanner EAATA 90, EAATA 360Pro IMMO, Programadora PROG 5 e Thinkcar THINKTOOL LITE (Stärkx). Pronta-entrega na Athena!`
      : desc;

    setPageSeo({
      title: currentPage > 1 ? `${customCatTitle} - Página ${currentPage}` : customCatTitle,
      description: customCatDesc,
      canonicalPath: category ? pageHref(canonicalPath, currentPage) : slugFromUrl,
      schemaId: 'category-page-json-ld',
      schemaData: {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        "name": customCatTitle,
        "description": customCatDesc,
        "url": `https://www.athenaconsultoria.com.br${category ? pageHref(canonicalPath, currentPage) : slugFromUrl}`,
        "mainEntity": {
          "@type": "ItemList",
          "numberOfItems": rawCategoryProducts.length,
          "itemListElement": itemListElements
        }
      }
    });
  }, [category, categoryId, rawCategoryProducts.length, currentPage]);

  const normalizeText = (text) => {
    if (!text) return '';
    return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  };

  // Build bidirectional relation map across all catalog items
  const relationsMap = useMemo(() => {
    return buildProductRelationsMap(products);
  }, [products]);

  // Filter products by search term inside category (with related products support)
  const filteredProducts = useMemo(() => {
    const rawTerm = searchTerm.trim();
    if (!rawTerm) return rawCategoryProducts;

    const matched = [];
    for (const prod of rawCategoryProducts) {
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
  }, [rawCategoryProducts, searchTerm, categories, brands, relationsMap]);

  // Sort products (Diversifies brands when sortBy === 'featured', or relevance when searching / prioritizing MegaMenu search)
  const sortedProducts = useMemo(() => {
    if (searchTerm.trim() && sortBy === 'featured') {
      return filteredProducts;
    }
    const baseSorted = sortProducts(filteredProducts, sortBy, shuffleSeed);
    const pq = priorityQuery.trim();
    if (!pq || sortBy !== 'featured') return baseSorted;

    const prioritized = [];
    const rest = [];
    for (const prod of baseSorted) {
      const res = matchProductWithRelations(prod, pq, relationsMap, categories, brands);
      if (res.matches) {
        prioritized.push({ prod, score: res.score || 0, isDirect: res.isDirectMatch ? 1 : 0 });
      } else {
        rest.push(prod);
      }
    }
    prioritized.sort((a, b) => (b.isDirect - a.isDirect) || (b.score - a.score));
    return [...prioritized.map((x) => x.prod), ...rest];
  }, [filteredProducts, sortBy, shuffleSeed, searchTerm, priorityQuery, relationsMap, categories, brands]);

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

  if (!category) {
    return (
      <NotFoundPage
        onNavigate={onNavigate}
        message="A linha de categoria solicitada não foi encontrada ou não possui equipamentos vinculados."
      />
    );
  }

  return (
    <div className="py-10">
      <div className="container-custom space-y-8">
        
        {/* Category Header */}
        <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-4 text-xs">
            <button 
              onClick={() => onNavigate('categories')}
              className="btn-secondary text-xs py-2 px-3 gap-1.5 inline-flex font-bold"
            >
              <ArrowLeft className="w-4 h-4 text-amber-600" />
              <span>Voltar para Categorias</span>
            </button>

            <div className="flex items-center gap-2 text-slate-500 font-medium hidden sm:flex">
              <span onClick={() => onNavigate('catalog')} className="hover:text-amber-600 cursor-pointer">Catálogo</span>
              <span>/</span>
              <span onClick={() => onNavigate('categories')} className="hover:text-amber-600 cursor-pointer">Categorias</span>
              <span>/</span>
              <span className="text-slate-900 font-bold">{category.name}</span>
            </div>
          </div>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pt-2">
            <div className="space-y-2 max-w-2xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-xs font-bold">
                <Layers className="w-3.5 h-3.5 text-amber-600" /> Categoria Oficial
              </div>
              <h1 className="text-2xl sm:text-4xl font-extrabold text-slate-900">
                {category.name}
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                {category.description}
              </p>
            </div>

            <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 text-center shrink-0 min-w-[160px]">
              <span className="text-2xl font-extrabold text-amber-700 block font-display">
                {rawCategoryProducts.length}
              </span>
              <span className="text-xs text-slate-500 font-bold uppercase tracking-wider block mt-0.5">
                Equipamento(s)
              </span>
            </div>
          </div>
        </div>

        {/* Category Products Header & Controls */}
        <div className="space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
                Linha {category.name}
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                  {sortedProducts.length} encontrados
                </span>
              </h2>
            </div>

            {/* Filter / Search / Sort Controls */}
            <div className="flex flex-wrap items-center gap-3">
              {/* Mini Search inside Category */}
              <SearchBar
                value={searchTerm}
                onChange={setSearchTerm}
                placeholder={`Buscar em ${category.name}...`}
                variant="compact"
              />

              {/* Sort Dropdown */}
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-bold text-slate-500 hidden sm:inline">Ordenar:</span>
                <select
                  aria-label="Ordenar produtos da categoria"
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

          {/* Products Grid / List for this Category */}
          {paginatedProducts.length > 0 ? (
            <>
              <div className={
                viewMode === 'grid'
                  ? "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6"
                  : "flex flex-col space-y-4"
              }>
                {paginatedProducts.map((product) => {
                  const brand = brands.find((b) => b.id === product.brandId);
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
                getPageHref={(n) => pageHref(`/categoria/${category.slug || category.id}`, n)}
                totalItems={sortedProducts.length}
                itemsPerPage={itemsPerPage}
                onPageChange={goToPage}
                itemName={`equipamentos ${category.name}`}
              />
            </>
          ) : (
            <div className="bg-white border border-slate-200 rounded-3xl p-12 text-center space-y-4 max-w-lg mx-auto shadow-xs">
              <div className="w-16 h-16 rounded-full bg-slate-100 flex items-center justify-center mx-auto text-amber-600">
                <Package className="w-8 h-8" />
              </div>
              <h3 className="text-lg font-bold text-slate-900">
                {searchTerm ? 'Nenhum equipamento encontrado nesta busca' : 'Nenhum equipamento cadastrado nesta categoria'}
              </h3>
              <p className="text-xs text-slate-500">
                {searchTerm 
                  ? `Não encontramos nenhum resultado para "${searchTerm}" na categoria ${category.name}.`
                  : `Ainda não existem produtos vinculados à categoria "${category.name}".`}
              </p>
              {searchTerm ? (
                <button onClick={() => setSearchTerm('')} className="btn-secondary text-xs">
                  Limpar Busca
                </button>
              ) : (
                <button onClick={() => onNavigate('catalog')} className="btn-gold text-xs">
                  Ver Todos os Produtos
                </button>
              )}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
