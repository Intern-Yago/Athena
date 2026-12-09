import React, { useState, useEffect, useRef } from 'react';
import { Search, X, User, CheckCircle2, Layers, ArrowRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

const QUICK_ROUTES = [
  { path: '/tarefas', label: 'Central de Tarefas & Pós-Venda', icon: CheckCircle2 },
  { path: '/clientes', label: 'Base de Clientes & Oficinas', icon: User },
  { path: '/funis', label: 'Funis de Vendas', icon: Layers },
];

export default function GlobalSearchModal({ isOpen, onClose, onNavigate, onSelectCustomer }) {
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  const { isDark } = useTheme();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setResults([]);
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(
          `${API_BASE_URL}/crm/customers?search=${encodeURIComponent(q)}&limit=8`,
          { headers: getAuthHeaders() }
        );
        const json = await res.json();
        setResults(json.data || json.customers || []);
      } catch (_) {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [query, isOpen, API_BASE_URL, getAuthHeaders]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-start justify-center pt-[12vh] px-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-xl rounded-2xl border shadow-2xl overflow-hidden ${
          isDark ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div className={`flex items-center gap-3 px-4 py-3 border-b ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
          <Search className="w-4 h-4 text-amber-500 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && onClose()}
            placeholder="Buscar cliente por nome, telefone ou CNPJ... (ESC para fechar)"
            className="w-full bg-transparent text-sm outline-none placeholder:text-slate-500"
          />
          <button type="button" onClick={onClose} className="p-1 rounded-lg hover:bg-slate-800/60 cursor-pointer">
            <X className="w-4 h-4 text-slate-400" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-2 space-y-1">
          {query.trim().length < 2 ? (
            <div className="p-2 space-y-1">
              <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">Atalhos Rápidos</p>
              {QUICK_ROUTES.map((r) => {
                const Icon = r.icon;
                return (
                  <button
                    key={r.path}
                    type="button"
                    onClick={() => { onNavigate(r.path); onClose(); }}
                    className={`w-full px-3 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between cursor-pointer ${
                      isDark ? 'hover:bg-slate-800 text-slate-200' : 'hover:bg-slate-100 text-slate-800'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4 text-amber-500" />
                      {r.label}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-500" />
                  </button>
                );
              })}
            </div>
          ) : loading ? (
            <p className="p-4 text-xs text-slate-400 text-center">Buscando clientes...</p>
          ) : results.length === 0 ? (
            <p className="p-4 text-xs text-slate-400 text-center">Nenhum cliente encontrado para "{query}".</p>
          ) : (
            results.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  if (onSelectCustomer) onSelectCustomer(c);
                  onClose();
                }}
                className={`w-full px-3 py-2.5 rounded-xl text-left flex items-center justify-between gap-3 cursor-pointer ${
                  isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">{c.name}</p>
                  <p className="text-[11px] text-slate-400 truncate">
                    {c.phone || 'Sem telefone'} {c.city ? `· ${c.city}/${c.state || ''}` : ''} {c.cnpj || c.cpf ? `· ${c.cnpj || c.cpf}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {c.abc_class && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-black bg-amber-500/20 text-amber-400">
                      {c.abc_class}
                    </span>
                  )}
                  {c.priority_band && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-500/20 text-rose-400">
                      {c.priority_band}
                    </span>
                  )}
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
