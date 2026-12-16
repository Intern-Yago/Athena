import React, { useEffect, useRef, useState } from 'react';
import { ShoppingBag, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

/**
 * "O que o cliente quer comprar": vários produtos, cada um vira uma etiqueta (Enter, vírgula ou sugestão do catálogo).
 * Guarda como texto separado por vírgula (mesmo formato que o Omie e o Kommo já gravam no card).
 */
const split = (text) => String(text || '').split(/\s*[,;\n]\s*/).map((t) => t.trim()).filter(Boolean);

export default function DesiredProductsInput({ id, value, onChange, isDark }) {
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  const items = split(value);
  const [draft, setDraft] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const boxRef = useRef(null);

  const save = (list) => onChange([...new Set(list)].join(', '));
  const add = (name) => {
    const clean = String(name || '').trim();
    if (!clean) return;
    if (!items.some((i) => i.toLowerCase() === clean.toLowerCase())) save([...items, clean]);
    setDraft('');
    setSuggestions([]);
    setOpen(false);
    setActive(-1);
  };
  const remove = (idx) => save(items.filter((_, i) => i !== idx));

  // Sugestões do catálogo do site (a partir de 2 letras)
  useEffect(() => {
    const q = draft.trim();
    if (q.length < 2) { setSuggestions([]); return undefined; }
    const timer = setTimeout(() => {
      fetch(`${API_BASE_URL}/crm/catalog/products?search=${encodeURIComponent(q)}&page=1&limit=6`, { headers: getAuthHeaders() })
        .then((r) => r.json())
        .then((j) => { setSuggestions(j.success ? (j.data || []).map((p) => p.name).filter(Boolean) : []); setOpen(true); setActive(-1); })
        .catch(() => setSuggestions([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [draft, API_BASE_URL, getAuthHeaders]);

  useEffect(() => {
    const onDoc = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const onKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ',' || e.key === ';') {
      e.preventDefault();
      add(open && active >= 0 ? suggestions[active] : draft);
    } else if (e.key === 'Backspace' && !draft && items.length) {
      remove(items.length - 1);
    } else if (e.key === 'ArrowDown' && suggestions.length) {
      e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, suggestions.length - 1));
    } else if (e.key === 'ArrowUp' && suggestions.length) {
      e.preventDefault(); setActive((a) => Math.max(a - 1, -1));
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  const field = isDark ? 'bg-slate-950 border-slate-800 focus-within:border-amber-400' : 'bg-slate-50 border-slate-200 focus-within:border-amber-500';
  const chip = isDark ? 'bg-amber-500/15 text-amber-300 border-amber-500/30' : 'bg-amber-50 text-amber-800 border-amber-200';
  const menu = isDark ? 'bg-slate-900 border-slate-700 text-slate-200' : 'bg-white border-slate-200 text-slate-800';

  return (
    <div ref={boxRef} className="relative">
      <div className={`w-full rounded-xl border pl-9 pr-2 py-1.5 flex flex-wrap items-center gap-1.5 transition-colors ${field}`}>
        <ShoppingBag className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-[13px]" aria-hidden="true" />
        {items.map((it, idx) => (
          <span key={`${it}-${idx}`} className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold ${chip}`}>
            {it}
            <button type="button" onClick={() => remove(idx)} className="cursor-pointer opacity-70 hover:opacity-100" aria-label={`Tirar ${it}`}>
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}
        <input
          id={id}
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => { if (draft.trim() && !open) add(draft); }}
          onFocus={() => suggestions.length && setOpen(true)}
          placeholder={items.length ? 'Adicionar outro produto...' : 'Ex.: elevador 4 toneladas, scanner... (Enter para adicionar)'}
          role="combobox"
          aria-expanded={open && suggestions.length > 0}
          aria-autocomplete="list"
          className={`flex-1 min-w-[140px] bg-transparent py-0.5 text-xs focus:outline-none ${isDark ? 'text-white placeholder-slate-600' : 'text-slate-900 placeholder-slate-400'}`}
        />
      </div>
      {open && suggestions.length > 0 && (
        <ul role="listbox" className={`absolute z-30 mt-1 w-full rounded-xl border shadow-lg overflow-hidden text-xs ${menu}`}>
          {suggestions.map((s, i) => (
            <li
              key={s}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => { e.preventDefault(); add(s); }}
              className={`px-3 py-2 cursor-pointer truncate ${i === active ? 'bg-amber-500/15' : ''} hover:bg-amber-500/10`}
            >
              {s}
            </li>
          ))}
          {draft.trim() && !suggestions.some((s) => s.toLowerCase() === draft.trim().toLowerCase()) && (
            <li role="option" aria-selected={false} onMouseDown={(e) => { e.preventDefault(); add(draft); }} className="px-3 py-2 cursor-pointer text-slate-400 hover:bg-amber-500/10">
              Adicionar "{draft.trim()}"
            </li>
          )}
        </ul>
      )}
      {items.length > 1 && <p className="mt-1 text-[10px] text-slate-500">{items.length} produtos</p>}
    </div>
  );
}
