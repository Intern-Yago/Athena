import React, { useState, useEffect } from 'react';
import { Search, Layers, Tag, PackageCheck, Menu, ChevronDown, Info, X, User, LogOut, Shield, ShoppingCart, BookOpen } from 'lucide-react';
import { useCart } from '../context/CartContext';
import MegaMenu from './MegaMenu';
import MobileDrawer from './MobileDrawer';
import SearchBar from './SearchBar';
import AppLink from './AppLink';
import { isPlainLeftClick } from '../utils/links';

export default function Header({ 
  activeTab, 
  onNavigate,
  searchTerm, 
  setSearchTerm,
  productsCount,
  categoriesCount,
  brandsCount,
  categories,
  brands,
  departments,
  products,
  currentUser,
  onLogout,
  activeAdminTab = 'products',
  onSelectAdminTab
}) {
  const { totalItemCount, setIsCartOpen } = useCart();
  const [activeMegaMenu, setActiveMegaMenu] = useState(null);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);

  useEffect(() => {
    const handleOpenMenu = () => setIsMobileDrawerOpen(true);
    window.addEventListener('open-mobile-menu', handleOpenMenu);
    return () => window.removeEventListener('open-mobile-menu', handleOpenMenu);
  }, []);

  const toggleMegaMenu = (menuType) => {
    setActiveMegaMenu(activeMegaMenu === menuType ? null : menuType);
  };

  const handleSearchSubmit = (e) => {
    if (e && e.preventDefault) e.preventDefault();
    setActiveMegaMenu(null);
    if (onNavigate) {
      onNavigate('catalog');
    }
    setTimeout(() => {
      const catEl = document.getElementById('catalogo-produtos');
      if (catEl) {
        catEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        window.scrollTo({ top: 580, behavior: 'smooth' });
      }
    }, 120);
  };

  return (
    <>
      <header className="fixed top-0 left-0 right-0 z-50 bg-white border-b border-slate-200/90 shadow-md">
        <div className="container-custom">
          <div className="flex items-center justify-between h-16 sm:h-20 gap-2">
            
            {/* Logo & Brand Name */}
            <div 
              onClick={() => onNavigate('catalog')} 
              className="flex items-center gap-2 sm:gap-3 cursor-pointer group shrink-0"
            >
              <div className="relative w-9 h-9 sm:w-12 sm:h-12 rounded-xl border border-slate-200 overflow-hidden bg-slate-950 p-0.5 sm:p-1 shadow-xs shrink-0 flex items-center justify-center">
                <img 
                  src="/athena-consultoria-logo-df.jpg" 
                  alt="Athena Soluções Automotivas Logo" 
                  width="48"
                  height="48"
                  loading="eager"
                  decoding="sync"
                  fetchPriority="high"
                  className="w-full h-full object-contain"
                />
              </div>
              
              <div className="flex flex-col">
                <span className="font-display font-black text-base sm:text-xl tracking-tight text-slate-900 group-hover:text-amber-600 transition-colors leading-none">
                  ATHENA
                </span>
                <span className="hidden min-[380px]:block text-[9px] sm:text-[11px] font-bold text-amber-700 uppercase tracking-wider mt-0.5 whitespace-nowrap">
                  Soluções Automotivas
                </span>
              </div>
            </div>

            {/* Desktop Navigation Links */}
            <nav className="hidden md:flex items-center justify-center gap-1 bg-slate-100/90 p-1.5 rounded-2xl border border-slate-200/90">
              <AppLink
                to="catalog"
                href="/"
                onNavigate={onNavigate}
                onClick={() => setActiveMegaMenu(null)}
                className={`flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  activeTab === 'catalog' && !activeMegaMenu
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white'
                }`}
              >
                <PackageCheck className="w-4 h-4 shrink-0" />
                <span>Catálogo</span>
              </AppLink>

              <a
                href="/categorias"
                aria-haspopup="true"
                aria-expanded={activeMegaMenu === 'categories'}
                onClick={(e) => {
                  if (!isPlainLeftClick(e)) return;
                  e.preventDefault();
                  toggleMegaMenu('categories');
                }}
                className={`flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  activeMegaMenu === 'categories' || activeTab.startsWith('category')
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white'
                }`}
              >
                <Layers className="w-4 h-4 shrink-0" />
                <span>Categorias</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${activeMegaMenu === 'categories' ? 'rotate-180' : ''}`} />
              </a>

              <a
                href="/marcas"
                aria-haspopup="true"
                aria-expanded={activeMegaMenu === 'brands'}
                onClick={(e) => {
                  if (!isPlainLeftClick(e)) return;
                  e.preventDefault();
                  toggleMegaMenu('brands');
                }}
                className={`flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  activeMegaMenu === 'brands' || activeTab === 'brands' || activeTab === 'marcas' || activeTab.startsWith('brand') || activeTab.startsWith('marca')
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white'
                }`}
              >
                <Tag className="w-4 h-4 shrink-0" />
                <span>Marcas</span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${activeMegaMenu === 'brands' ? 'rotate-180' : ''}`} />
              </a>

              <AppLink
                to="about"
                href="/sobre"
                onNavigate={onNavigate}
                onClick={() => setActiveMegaMenu(null)}
                className={`flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  activeTab === 'about'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white'
                }`}
              >
                <Info className="w-4 h-4 shrink-0" />
                <span>Sobre</span>
              </AppLink>

              <AppLink
                to="blog"
                href="/blog"
                onNavigate={onNavigate}
                onClick={() => setActiveMegaMenu(null)}
                className={`flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  activeTab === 'blog' || (typeof activeTab === 'string' && activeTab.startsWith('blog/'))
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white'
                }`}
              >
                <BookOpen className="w-4 h-4 shrink-0" />
                <span>Blog</span>
              </AppLink>
            </nav>

            {/* Desktop Search Bar & Phone */}
            <div className="hidden lg:flex items-center gap-3">
              <SearchBar
                value={searchTerm}
                onChange={setSearchTerm}
                onSubmit={handleSearchSubmit}
                variant="header"
                products={products}
                categories={categories}
                brands={brands}
                onNavigate={onNavigate}
                onSelectProduct={(prod) => {
                  setActiveMegaMenu(null);
                  onNavigate(`produto/${prod.slug || prod.id}`);
                }}
              />

              {/* User Account / Login Button */}
              {currentUser ? (
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => {
                      if (currentUser.role === 'admin') {
                        onNavigate('admin');
                      } else {
                        onNavigate('minha-conta');
                      }
                      setActiveMegaMenu(null);
                    }}
                    className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-slate-800 bg-amber-50 border border-amber-300 rounded-xl hover:bg-amber-100 transition-colors shadow-xs shrink-0 cursor-pointer"
                    title={currentUser.role === 'admin' ? 'Acessar Painel Administrativo' : 'Acessar Minha Conta'}
                  >
                    <div className="w-5 h-5 rounded-lg bg-amber-600 text-white flex items-center justify-center text-[10px] font-black">
                      {currentUser.name ? currentUser.name.charAt(0).toUpperCase() : 'U'}
                    </div>
                    <span className="max-w-[90px] truncate">
                      {currentUser.name ? currentUser.name.split(' ')[0] : 'Conta'}
                    </span>
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => {
                    onNavigate('login');
                    setActiveMegaMenu(null);
                  }}
                  className="flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-700 bg-slate-100 border border-slate-200 rounded-xl hover:bg-slate-200 hover:text-slate-900 transition-colors shadow-xs shrink-0 cursor-pointer"
                  title="Entrar ou criar conta"
                >
                  <User className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                  <span>Entrar</span>
                </button>
              )}

              {/* Cart Drawer Trigger Button */}
              <button
                type="button"
                onClick={() => setIsCartOpen(true)}
                className="relative flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-extrabold text-slate-800 bg-amber-500/10 border border-amber-500/30 rounded-xl hover:bg-amber-500/20 transition-colors shadow-xs shrink-0 cursor-pointer"
                title="Abrir Carrinho de Compras"
              >
                <ShoppingCart className="w-4 h-4 text-amber-700" />
                {totalItemCount > 0 ? (
                  <span className="w-5 h-5 rounded-full bg-amber-500 text-slate-950 font-black text-[11px] flex items-center justify-center shadow-xs">
                    {totalItemCount}
                  </span>
                ) : (
                  <span className="hidden lg:inline text-xs font-bold text-slate-700">Carrinho</span>
                )}
              </button>
            </div>

            {/* Mobile Header: Search Input + Cart + Hamburger (Locked on Screen) */}
            <div className="flex md:hidden items-center gap-1.5 min-w-0 shrink">
              <SearchBar
                value={searchTerm}
                onChange={setSearchTerm}
                onSubmit={handleSearchSubmit}
                variant="header-mobile"
                products={products}
                categories={categories}
                brands={brands}
                onNavigate={onNavigate}
                onSelectProduct={(prod) => {
                  setActiveMegaMenu(null);
                  onNavigate(`produto/${prod.slug || prod.id}`);
                }}
              />

              {/* Mobile Cart Button */}
              <button
                type="button"
                onClick={() => setIsCartOpen(true)}
                className="relative p-1.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-900 shadow-xs shrink-0 cursor-pointer"
                title="Abrir Carrinho"
              >
                <ShoppingCart className="w-4 h-4 text-amber-700" />
                {totalItemCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-amber-500 text-slate-950 font-black text-[9px] flex items-center justify-center shadow-xs">
                    {totalItemCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setIsMobileDrawerOpen(true)}
                className={`p-1.5 rounded-xl shadow-xs shrink-0 cursor-pointer transition-all ${
                  activeTab === 'admin'
                    ? 'bg-amber-500 text-slate-950 hover:bg-amber-400 border border-amber-600 ring-2 ring-amber-400/40'
                    : 'bg-slate-100 text-slate-800 hover:bg-slate-200 border border-slate-200'
                }`}
                title={activeTab === 'admin' ? "Menu do Painel Admin" : "Abrir Menu"}
              >
                <Menu className="w-5 h-5" />
              </button>
            </div>

          </div>
        </div>

        {/* Mega Menu Dropdown */}
        {activeMegaMenu && (
          <MegaMenu
            type={activeMegaMenu}
            categories={categories}
            brands={brands}
            products={products}
            onNavigate={onNavigate}
            onClose={() => setActiveMegaMenu(null)}
          />
        )}
      </header>

      {/* Mobile Drawer */}
      <MobileDrawer
        isOpen={isMobileDrawerOpen}
        onClose={() => setIsMobileDrawerOpen(false)}
        activeTab={activeTab}
        activeAdminTab={activeAdminTab}
        onSelectAdminTab={onSelectAdminTab}
        onNavigate={onNavigate}
        categories={categories}
        brands={brands}
        departments={departments}
        products={products}
        currentUser={currentUser}
        onLogout={onLogout}
      />
    </>
  );
}
