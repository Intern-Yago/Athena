import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import {
  ClipboardCheck,
  X,
  Home,
  Layers,
  MapPin,
  ShoppingBag,
  Sun,
  Moon,
  LogOut,
  ExternalLink,
  ChevronRight,
  ChevronDown,
  Users,
  Calendar,
  Package,
  Wrench,
  UserCheck,
  Bot,
  Crown,
  ListChecks,
} from 'lucide-react';

/**
 * Menu lateral do CRM — uma única definição de itens e de visual para os dois formatos:
 * - variant="rail": barra fixa (recolhível) a partir de telas largas (lg)
 * - variant="drawer": gaveta por cima da tela no celular/tablet
 */
function useNavItems(crmPermissions, taskSummary) {
  const { user } = useAuth();
  const r = String(user?.role || '').toLowerCase();
  const isAdmin = r === 'admin';
  const isTech = r === 'tecnico';
  const isAdminFin = r === 'administrativo' || r === 'financeiro';
  const canSeeAI = typeof crmPermissions?.canAccessAI === 'boolean' ? crmPermissions.canAccessAI : isAdmin;
  const canSeeAssinaturas = Boolean(
    (crmPermissions?.canAccessFinancial ?? !isTech) ||
    (crmPermissions?.canAccessTechnical ?? !isAdminFin) ||
    (crmPermissions?.canManageContracts ?? !isTech)
  );
  const canSeeAgenda = typeof crmPermissions?.canScheduleVisits === 'boolean' ? crmPermissions.canScheduleVisits : !isAdminFin;

  return [
    { route: '/', label: 'Início', icon: Home, show: true },
    { route: '/tarefas', label: 'Central de Tarefas', icon: ListChecks, show: true, badge: taskSummary?.pendentes || 0, critical: (taskSummary?.p0Abertas || 0) > 0 },
    { route: '/tarefas-equipe', label: 'Tarefas da equipe', icon: ClipboardCheck, show: isAdmin || r === 'gestor' },
    { route: '/clientes', label: 'Clientes', icon: Users, show: true },
    { route: '/produtos', label: 'Produtos e vendas', icon: Package, show: !isTech },
    { route: '/equipamentos', label: 'Equipamentos e valores', icon: Wrench, show: !isTech },
    { route: '/funis', label: 'Funis', icon: Layers, show: !isTech, funnels: true },
    { route: '/assinaturas', label: 'Assinaturas', icon: Crown, show: canSeeAssinaturas },
    { route: '/agenda', label: 'Agenda', icon: Calendar, show: canSeeAgenda },
    { route: '/radar', label: 'Radar DF', icon: MapPin, show: !isTech },
    { route: '/agentes', label: 'Agentes IA', icon: Bot, show: canSeeAI },
    { route: '/equipe', label: 'Equipe', icon: UserCheck, show: isAdmin },
  ].filter((it) => it.show);
}

const ROLE_LABEL = { admin: 'Administrador', administrativo: 'Administrativo', financeiro: 'Financeiro', comercial: 'Comercial', tecnico: 'Técnico' };

function isRouteActive(route, currentRoute) {
  if (route === '/') return currentRoute === '/';
  if (route === '/funis') return currentRoute.startsWith('/funil') || currentRoute.startsWith('/funis');
  return currentRoute === route || currentRoute.startsWith(route + '/');
}

export default function SidebarDrawer({
  isOpen,
  onClose,
  currentRoute = '/',
  onNavigate,
  onOpenAccountSettings,
  crmPermissions = {},
  taskSummary = {},
  funnels = [],
  variant = 'drawer',
  collapsed = false,
  onToggleCollapse,
}) {
  const { user, logout } = useAuth();
  const { toggleTheme, isDark } = useTheme();
  const navItems = useNavItems(crmPermissions, taskSummary);
  // No celular a lista de funis começa fechada (abre se você já está num funil) para não empurrar o resto do menu
  const [funnelsOpen, setFunnelsOpen] = useState(() => variant !== 'drawer' || String(currentRoute).startsWith('/funil'));
  const activeFunnels = (funnels || []).filter((f) => !f.is_archived);

  const isDrawer = variant === 'drawer';
  const compact = !isDrawer && collapsed; // só o trilho recolhe para ícones

  // Gaveta: fecha com Esc e trava a rolagem da página por trás
  useEffect(() => {
    if (!isDrawer || !isOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape' && onClose) onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [isDrawer, isOpen, onClose]);

  if (isDrawer && !isOpen) return null;

  const handleNav = (route) => {
    onNavigate(route);
    if (isDrawer && onClose) onClose();
  };
  const openAccount = () => {
    if (onOpenAccountSettings) onOpenAccountSettings();
    if (isDrawer && onClose) onClose();
  };

  // Altura mínima de 44px no toque (gaveta); trilho mantém a densidade de desktop
  const rowH = isDrawer ? 'min-h-11 py-2.5 text-sm' : 'py-2 text-xs';
  const itemClass = (active) => `w-full px-2.5 ${rowH} rounded-xl font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 ${
    active
      ? 'bg-amber-500/15 text-amber-500 border-amber-500/30'
      : isDark
        ? 'text-slate-400 hover:text-slate-100 hover:bg-slate-900 border-transparent'
        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 border-transparent'
  }`;
  const iconBtn = `p-2 rounded-xl text-slate-400 hover:text-amber-500 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 ${isDark ? 'hover:bg-slate-900' : 'hover:bg-slate-100'} ${isDrawer ? 'min-w-11 min-h-11 flex items-center justify-center' : ''}`;
  const divider = isDark ? 'border-slate-800/80' : 'border-slate-200';

  const header = (
    <div className={`h-16 px-3 flex items-center justify-between border-b shrink-0 ${divider}`}>
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-xl bg-slate-900 border border-amber-500/30 flex items-center justify-center shrink-0 overflow-hidden">
          <img src="/logo.jpg" alt="Athena" className="w-full h-full object-cover" />
        </div>
        {!compact && (
          <div className="min-w-0">
            <p className={`text-xs font-black tracking-tight truncate ${isDark ? 'text-white' : 'text-slate-900'}`}>Athena CRM</p>
            <p className="text-[10px] text-slate-500 truncate">Gestão Comercial</p>
          </div>
        )}
      </div>
      {isDrawer ? (
        <button type="button" onClick={onClose} title="Fechar menu" aria-label="Fechar menu" className={iconBtn}>
          <X className="w-4 h-4" />
        </button>
      ) : onToggleCollapse && (
        <button
          type="button"
          onClick={onToggleCollapse}
          title={collapsed ? 'Expandir menu' : 'Recolher menu'}
          aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}
          className={iconBtn}
        >
          <ChevronRight className={`w-4 h-4 transition-transform ${collapsed ? '' : 'rotate-180'}`} />
        </button>
      )}
    </div>
  );

  const nav = (
    <nav className="flex-1 overflow-y-auto p-2 space-y-1" aria-label="Menu principal">
      {navItems.map((item) => {
        const Icon = item.icon;
        const active = isRouteActive(item.route, currentRoute);

        if (item.funnels && !compact) {
          return (
            <div key={item.route} className="space-y-0.5">
              <button
                type="button"
                onClick={() => setFunnelsOpen((v) => !v)}
                aria-expanded={funnelsOpen}
                className={itemClass(active)}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">Funis ({activeFunnels.length})</span>
                </span>
                <ChevronDown className={`w-3.5 h-3.5 opacity-70 transition-transform ${funnelsOpen ? 'rotate-180' : ''}`} />
              </button>
              {funnelsOpen && (
                <div className="pl-3 space-y-0.5 pt-0.5">
                  {activeFunnels.map((f) => {
                    const fActive = typeof window !== 'undefined' && currentRoute.startsWith('/funil') && window.location.search.includes(`id=${f.id}`);
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => handleNav(`/funil?id=${encodeURIComponent(f.id)}`)}
                        aria-current={fActive ? 'page' : undefined}
                        className={`w-full px-2.5 ${isDrawer ? 'min-h-11 py-2 text-[13px]' : 'py-1.5 text-[11px]'} rounded-lg font-medium flex items-center gap-2 transition-colors cursor-pointer text-left ${
                          fActive
                            ? isDark ? 'bg-slate-800 text-white font-semibold' : 'bg-slate-200 text-slate-900 font-semibold'
                            : isDark ? 'text-slate-400 hover:text-slate-200 hover:bg-slate-900' : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: f.color || '#f59e0b' }} />
                        <span className="truncate">{f.name}</span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => handleNav('/funil')}
                    className={`w-full px-2.5 ${isDrawer ? 'min-h-11 py-2 text-[13px]' : 'py-1.5 text-[11px]'} rounded-lg font-semibold text-amber-500 text-left cursor-pointer ${isDark ? 'hover:bg-slate-900' : 'hover:bg-amber-50'}`}
                  >
                    Ver todos os funis
                  </button>
                </div>
              )}
            </div>
          );
        }

        return (
          <button
            key={item.route}
            type="button"
            onClick={() => handleNav(item.route === '/funis' ? '/funil' : item.route)}
            title={compact ? item.label : undefined}
            aria-label={compact ? item.label : undefined}
            aria-current={active ? 'page' : undefined}
            className={`${itemClass(active)} ${compact ? 'relative justify-center' : ''}`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Icon className="w-4 h-4 shrink-0" />
              {!compact && <span className="truncate">{item.label}</span>}
            </span>
            {item.badge > 0 && (compact ? (
              <span className={`absolute top-1 right-1 w-2 h-2 rounded-full ${item.critical ? 'bg-rose-500' : 'bg-amber-500'}`} />
            ) : (
              <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-black tabular-nums ${
                item.critical ? 'bg-rose-500/20 text-rose-400' : 'bg-amber-500/20 text-amber-500'
              }`}>
                {item.badge}
              </span>
            ))}
          </button>
        );
      })}
    </nav>
  );

  const footer = (
    <div className={`p-2 border-t shrink-0 space-y-1 ${divider}`}>
      {!compact && (
        <button type="button" onClick={openAccount} title="Minha conta e senha" className={`${itemClass(false)} text-left`}>
          <span className="min-w-0">
            <span className={`block truncate ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>{user?.name || user?.email || 'Minha conta'}</span>
            <span className="block text-[10px] font-medium text-slate-500 truncate">{ROLE_LABEL[String(user?.role || '').toLowerCase()] || 'Equipe'} · conta e senha</span>
          </span>
        </button>
      )}
      <div className={`flex items-center gap-1 ${compact ? 'flex-col' : 'justify-between'}`}>
        <button type="button" onClick={toggleTheme} title={isDark ? 'Tema claro' : 'Tema escuro'} aria-label={isDark ? 'Mudar para tema claro' : 'Mudar para tema escuro'} className={iconBtn}>
          {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
        <a
          href="https://www.athenaconsultoria.com.br"
          target="_blank"
          rel="noopener noreferrer"
          title="Abrir a loja online"
          aria-label="Abrir a loja online"
          className={`${iconBtn} inline-flex items-center gap-1.5`}
        >
          <ShoppingBag className="w-4 h-4" />
          {!compact && <span className="text-[11px] font-semibold">Loja</span>}
          {!compact && <ExternalLink className="w-3 h-3 opacity-60" />}
        </a>
        <button
          type="button"
          onClick={logout}
          title="Sair do sistema"
          aria-label="Sair do sistema"
          className={`${iconBtn} inline-flex items-center gap-1.5 hover:!text-rose-500`}
        >
          <LogOut className="w-4 h-4" />
          {!compact && <span className="text-[11px] font-semibold">Sair</span>}
        </button>
      </div>
    </div>
  );

  const surface = isDark ? 'bg-slate-950 text-slate-200' : 'bg-white text-slate-800';

  if (!isDrawer) {
    return (
      <aside className={`hidden lg:flex flex-col shrink-0 border-r select-none transition-[width] duration-200 ${
        collapsed ? 'w-[68px]' : 'w-60'
      } ${surface} ${divider}`}>
        {header}
        {nav}
        {footer}
      </aside>
    );
  }

  return (
    <div className="fixed inset-0 z-50 lg:hidden select-none" role="dialog" aria-modal="true" aria-label="Menu">
      <div className="absolute inset-0 bg-slate-950/60 animate-in fade-in duration-200" onClick={onClose} />
      <aside
        className={`absolute inset-y-0 left-0 w-[min(18rem,85vw)] flex flex-col border-r shadow-[8px_0_32px_rgba(0,0,0,0.35)] animate-in slide-in-from-left duration-200 ease-out ${surface} ${divider}`}
        style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        {header}
        {nav}
        {footer}
      </aside>
    </div>
  );
}
