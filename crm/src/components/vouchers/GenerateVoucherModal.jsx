import React, { useEffect, useRef, useState } from 'react';
import { X, Ticket, Search, Loader2, UserPlus, Users } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import VoucherTemplatesBar, { VALIDITY_PICKS, pickFromDays, expiresForPick } from './VoucherTemplatesBar';

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

/**
 * Gerar voucher: título, desconto (% ou R$), descrição, validade e para quem.
 * presetCustomer: { id, name, phone } quando aberto da ficha do cliente.
 */
export default function GenerateVoucherModal({ isOpen, onClose, onCreated, presetCustomer = null }) {
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  const { isDark } = useTheme();
  const [title, setTitle] = useState('');
  const [discountType, setDiscountType] = useState('percentage');
  const [discountValue, setDiscountValue] = useState('');
  const [description, setDescription] = useState('');
  const [expiresOn, setExpiresOn] = useState('');
  const [validityPick, setValidityPick] = useState('none'); // atalho: sem validade, 1 mês, 3 meses, 6 meses, 1 ano, personalizado
  const [mode, setMode] = useState('crm'); // 'crm' | 'livre'
  const [customer, setCustomer] = useState(null);
  const [search, setSearch] = useState('');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [freeName, setFreeName] = useState('');
  const [freePhone, setFreePhone] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const whoRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    setTitle(''); setDiscountType('percentage'); setDiscountValue(''); setDescription(''); setExpiresOn(''); setValidityPick('none');
    setMode('crm'); setCustomer(presetCustomer || null); setSearch(''); setResults([]);
    setFreeName(''); setFreePhone(''); setError(''); setSaving(false);
  }, [isOpen, presetCustomer?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isOpen || mode !== 'crm' || customer || search.trim().length < 2) { setResults([]); return undefined; }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const r = await fetch(`${API_BASE_URL}/crm/customers?search=${encodeURIComponent(search.trim())}&limit=8`, { headers: getAuthHeaders() });
        const j = await r.json();
        setResults(j.customers || j.data || []);
      } catch (_) {
        setResults([]);
      }
      setSearching(false);
    }, 250);
    return () => clearTimeout(timer);
  }, [search, mode, customer, isOpen, API_BASE_URL]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!isOpen) return null;

  const input = `w-full px-3 py-2 rounded-xl text-sm border outline-none focus:border-amber-500 ${
    isDark ? 'bg-slate-950 border-slate-700 text-white placeholder:text-slate-500' : 'bg-white border-slate-300 text-slate-900'
  }`;
  const label = 'block text-xs font-semibold mb-1';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!title.trim()) return setError('Informe o título do voucher.');
    if (!(Number(String(discountValue).replace(',', '.')) > 0)) return setError('Informe o desconto.');
    if (validityPick === 'custom' && !expiresOn) return setError('Escolha a data de validade (ou outro atalho de validade).');
    if (mode === 'crm' && !customer) return setError('Escolha o cliente do CRM ou digite um nome em "Outra pessoa".');
    if (mode === 'livre' && !freeName.trim()) return setError('Informe o nome de quem vai receber o voucher.');
    setSaving(true);
    try {
      const body = {
        title, description, discountType, discountValue: String(discountValue).replace(',', '.'), expiresOn: expiresOn || null,
        ...(mode === 'crm' ? { customerId: customer.id } : { customerName: freeName, customerPhone: freePhone }),
      };
      const r = await fetch(`${API_BASE_URL}/crm/vouchers`, { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.success) throw new Error(j.error || 'Não foi possível gerar o voucher.');
      onCreated?.(j.data);
    } catch (err) {
      setError(err.message);
    }
    setSaving(false);
  };

  const tab = (key, Icon, text) => (
    <button
      type="button"
      onClick={() => { setMode(key); setError(''); }}
      className={`flex-1 px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
        mode === key ? 'bg-amber-500 text-slate-950' : muted
      }`}
    >
      <Icon className="w-3.5 h-3.5" /> {text}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-start sm:items-center justify-center p-3 overflow-y-auto">
      <form
        onSubmit={submit}
        className={`w-full max-w-lg my-4 rounded-2xl border shadow-2xl ${isDark ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'}`}
      >
        <div className={`flex items-center justify-between px-5 py-4 border-b ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
          <h2 className="text-base font-bold flex items-center gap-2"><Ticket className="w-5 h-5 text-amber-500" /> Gerar voucher</h2>
          <button type="button" data-modal-close aria-label="Fechar" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-800/60 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <VoucherTemplatesBar
            isOpen={isOpen}
            isDark={isDark}
            inputClass={input}
            current={{ title, discountType, discountValue, description, expiresOn }}
            onApply={(t) => {
              setTitle(t.title); setDiscountType(t.discountType); setDiscountValue(t.discountValue);
              setDescription(t.description || ''); setExpiresOn(t.expiresOn || ''); setValidityPick(pickFromDays(t.validityDays)); setError('');
              // Modelo preenche o voucher: só falta dizer para quem. Leva até lá e põe o cursor no campo.
              setTimeout(() => {
                const box = whoRef.current;
                if (!box) return;
                box.scrollIntoView({ behavior: 'smooth', block: 'center' });
                box.querySelector('input')?.focus({ preventScroll: true });
              }, 50);
            }}
          />
          <div className={`border-t ${isDark ? 'border-slate-800' : 'border-slate-200'}`} />
          <div>
            <label htmlFor="vch-title" className={label}>Título</label>
            <input id="vch-title" className={input} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} placeholder="Ex.: Desconto de Natal" />
          </div>

          <div>
            <label htmlFor="vch-discount" className={label}>Desconto</label>
            <div className="flex gap-2">
              <input
                id="vch-discount" className={input} inputMode="decimal" value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value.replace(/[^\d.,]/g, ''))}
                placeholder={discountType === 'percentage' ? 'Ex.: 10' : 'Ex.: 50,00'}
              />
              <div className={`inline-flex p-1 rounded-xl border shrink-0 ${isDark ? 'border-slate-700 bg-slate-950' : 'border-slate-300 bg-slate-50'}`} role="group" aria-label="Tipo de desconto">
                {[['percentage', '%'], ['fixed', 'R$']].map(([k, t]) => (
                  <button key={k} type="button" aria-pressed={discountType === k} onClick={() => setDiscountType(k)}
                    className={`px-3 py-1 rounded-lg text-sm font-bold cursor-pointer ${discountType === k ? 'bg-amber-500 text-slate-950' : muted}`}>
                    {t}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="vch-desc" className={label}>Descrição</label>
            <textarea id="vch-desc" className={`${input} min-h-[72px]`} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000}
              placeholder="Ex.: Vale na próxima compra de ferramentas Sigma." />
          </div>

          <div>
            <span className={label} id="vch-exp-label">Validade</span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby="vch-exp-label">
              {VALIDITY_PICKS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={validityPick === p.id}
                  onClick={() => {
                    setValidityPick(p.id);
                    if (p.id === 'custom') setExpiresOn(expiresOn || '');
                    else setExpiresOn(expiresForPick(p.id));
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                    validityPick === p.id
                      ? 'border-amber-500 bg-amber-500 text-slate-950'
                      : isDark ? 'border-slate-700 bg-slate-950 text-slate-300 hover:border-amber-500/60' : 'border-slate-300 bg-white text-slate-600 hover:border-amber-500/60'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            {validityPick === 'custom' ? (
              <input id="vch-exp" type="date" min={today()} aria-label="Data de validade" className={`${input} mt-2`} value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
            ) : (
              <p className={`text-xs mt-1.5 ${muted}`}>
                {expiresOn ? `Vale até ${expiresOn.split('-').reverse().join('/')}.` : 'O voucher não vence.'}
              </p>
            )}
          </div>

          <div ref={whoRef}>
            <span className={label}>Para quem</span>
            <div className={`flex p-1 rounded-xl border mb-2 ${isDark ? 'border-slate-700 bg-slate-950' : 'border-slate-300 bg-slate-50'}`}>
              {tab('crm', Users, 'Cliente do CRM')}
              {tab('livre', UserPlus, 'Outra pessoa')}
            </div>
            {mode === 'crm' ? (
              customer ? (
                <div className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 ${isDark ? 'border-amber-500/40 bg-amber-500/5' : 'border-amber-300 bg-amber-50'}`}>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{customer.name}</p>
                    {customer.phone && <p className={`text-xs ${muted}`}>{customer.phone}</p>}
                  </div>
                  {!presetCustomer && (
                    <button type="button" onClick={() => setCustomer(null)} className="text-xs font-semibold text-amber-500 hover:text-amber-400 cursor-pointer">Trocar</button>
                  )}
                </div>
              ) : (
                <div className="relative">
                  <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                  <input className={`${input} pl-9`} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar cliente por nome, CNPJ ou telefone" aria-label="Buscar cliente" />
                  {searching && <Loader2 className="w-4 h-4 absolute right-3 top-2.5 animate-spin text-slate-400" />}
                  {results.length > 0 && (
                    <ul className={`mt-1 rounded-xl border max-h-56 overflow-y-auto ${isDark ? 'border-slate-700 bg-slate-950' : 'border-slate-200 bg-white'}`}>
                      {results.map((c) => (
                        <li key={c.id}>
                          <button type="button" onClick={() => { setCustomer({ id: c.id, name: c.fantasy_name || c.name, phone: c.phone }); setResults([]); }}
                            className={`w-full text-left px-3 py-2 text-sm cursor-pointer ${isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-50'}`}>
                            <span className="font-medium">{c.fantasy_name || c.name}</span>
                            {c.phone && <span className={`ml-2 text-xs ${muted}`}>{c.phone}</span>}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {!searching && search.trim().length >= 2 && results.length === 0 && (
                    <p className={`text-xs mt-1 ${muted}`}>Nenhum cliente encontrado. Use "Outra pessoa" para digitar o nome.</p>
                  )}
                </div>
              )
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input className={input} value={freeName} onChange={(e) => setFreeName(e.target.value)} placeholder="Nome" aria-label="Nome" maxLength={180} />
                <input className={input} value={freePhone} onChange={(e) => setFreePhone(e.target.value)} placeholder="Telefone (opcional)" aria-label="Telefone" inputMode="tel" maxLength={40} />
              </div>
            )}
          </div>

          <p className={`text-xs ${muted}`}>Uso único. O mesmo código vale no checkout do site.</p>
          {error && <p className="text-sm text-red-400 font-medium" role="alert">{error}</p>}
        </div>

        <div className={`flex justify-end gap-2 px-5 py-4 border-t ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
          <button type="button" onClick={onClose} className={`px-4 py-2 rounded-xl text-sm font-semibold cursor-pointer ${muted}`}>Cancelar</button>
          <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl text-sm font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Ticket className="w-4 h-4" />} Gerar voucher
          </button>
        </div>
      </form>
    </div>
  );
}
