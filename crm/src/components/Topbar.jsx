import React, { useState, useRef, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { 
  Menu, 
  ShieldCheck, 
  ChevronLeft,
  Settings,
  Bell,
  X
} from 'lucide-react';

export default function Topbar({ 
  onOpenMenu, 
  currentRoute = '/', 
  onBack,
  pageTitle = '',
  onOpenAccountSettings,
  notifications = [],
  onNavigate,
  onDismissNotification
}) {
  const { user } = useAuth();
  const { isDark } = useTheme();
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef(null);

  useEffect(() => {
    const onDocClick = (e) => {
      if (notifRef.current && !notifRef.current.contains(e.target)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  return (
    <header className={`h-16 px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0 z-30 select-none border-b transition-colors ${
      isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200 shadow-2xs'
    }`}>
      {/* Left: Hamburguer Menu Button + Brand */}
      <div className="flex items-center gap-3 sm:gap-4 min-w-0">
        <button
          type="button"
          onClick={onOpenMenu}
          aria-label="Abrir menu"
          className={`lg:hidden min-w-11 min-h-11 rounded-xl transition cursor-pointer border flex items-center justify-center ${
            isDark 
              ? 'bg-slate-950 text-slate-300 hover:text-white border-slate-800 hover:bg-slate-800' 
              : 'bg-slate-100 text-slate-700 hover:text-slate-900 border-slate-200 hover:bg-slate-200'
          }`}
          title="Abrir menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        {onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Voltar"
            className={`min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 p-2 rounded-xl transition cursor-pointer text-xs font-bold flex items-center justify-center gap-1 border ${
              isDark 
                ? 'bg-slate-950 text-slate-300 hover:text-amber-400 border-slate-800' 
                : 'bg-slate-100 text-slate-700 hover:text-amber-700 border-slate-200'
            }`}
            title="Voltar"
          >
            <ChevronLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Voltar</span>
          </button>
        )}

        <div className="flex items-center gap-2.5 min-w-0">
          <div className="hidden sm:flex lg:hidden w-8 h-8 rounded-xl bg-slate-900 border border-amber-500/30 items-center justify-center shrink-0 overflow-hidden">
            <img src="/logo.jpg" alt="Athena Logo" className="w-full h-full object-cover" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className={`font-black text-sm tracking-tight truncate ${isDark ? 'text-white' : 'text-slate-900'}`}>
                {pageTitle || 'Athena Interno'}
              </span>
              <span className="px-1.5 py-0.2 rounded-md bg-amber-500 text-slate-950 font-black text-[9px] uppercase tracking-wider shrink-0">
                CRM
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Right: Notifications + Theme Toggle + User Info */}
      <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={() => setNotifOpen((v) => !v)}
            aria-label={`Alertas de visitas técnicas${notifications.length ? ` (${notifications.length})` : ''}`}
            className={`relative min-w-11 min-h-11 lg:min-w-9 lg:min-h-9 rounded-xl transition cursor-pointer border flex items-center justify-center ${
              isDark
                ? 'bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800'
                : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
            }`}
            title="Avisos"
          >
            <Bell className={`w-4 h-4 ${notifications.length > 0 ? 'text-amber-400' : ''}`} />
            {notifications.length > 0 && (
              <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-amber-500 text-slate-950 font-black text-[9px] flex items-center justify-center">
                {notifications.length > 9 ? '9+' : notifications.length}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className={`absolute right-0 mt-2 w-[min(24rem,calc(100vw-2rem))] rounded-2xl border shadow-2xl z-50 overflow-hidden ${
              isDark ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
            }`}>
              <div className={`px-4 py-3 border-b flex items-center justify-between ${isDark ? 'border-slate-800' : 'border-slate-100'}`}>
                <span className="text-xs font-black uppercase tracking-wider flex items-center gap-1.5">
                  <Bell className="w-3.5 h-3.5 text-amber-400" />
                  Avisos ({notifications.length})
                </span>
                <button type="button" onClick={() => setNotifOpen(false)} className="text-slate-400 hover:text-white cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="max-h-80 overflow-y-auto divide-y divide-slate-800/40">
                {notifications.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    Nenhum aviso pendente.
                  </div>
                ) : (
                  notifications.map((n) => (
                    <div key={n.id} className="p-3 text-xs flex items-start justify-between gap-2 hover:bg-amber-500/5">
                      <div
                        className="flex-1 cursor-pointer"
                        onClick={() => {
                          setNotifOpen(false);
                          if (n.route && onNavigate) {
                            onNavigate(n.route);
                            onDismissNotification?.(n.id);
                          } else if (n.subscription_id && onNavigate) onNavigate(`/assinaturas/${n.subscription_id}`);
                        }}
                      >
                        <div className={`font-bold ${n.alert_level === 'overdue' ? 'text-red-400' : 'text-amber-400'}`}>
                          {n.title}
                        </div>
                        <div className="text-[11px] opacity-80 mt-0.5">{n.message}</div>
                      </div>
                      {onDismissNotification && (
                        <button
                          type="button"
                          onClick={() => onDismissNotification(n.id)}
                          className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
                          title="Marcar como lido"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenAccountSettings}
            aria-label="Minha conta e senha"
            className={`flex items-center justify-center gap-2 min-w-11 min-h-11 lg:min-h-9 sm:px-2.5 rounded-xl border transition cursor-pointer text-left ${
              isDark 
                ? 'bg-slate-950 hover:bg-slate-800 border-slate-800 text-slate-200' 
                : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-800'
            }`}
            title="Minha conta e senha"
          >
            <div className="w-6 h-6 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center font-black text-[10px] shrink-0 border border-amber-500/30">
              {(user?.name || 'A')[0].toUpperCase()}
            </div>
            <div className="hidden sm:block min-w-0">
              <div className={`text-xs font-bold truncate max-w-[120px] ${isDark ? 'text-white' : 'text-slate-900'}`}>
                {user?.name || 'Membro da Equipe'}
              </div>
              <div className="text-[10px] text-slate-500 font-medium leading-tight">
                Conta e senha
              </div>
            </div>
          </button>

        </div>
      </div>
    </header>
  );
}
