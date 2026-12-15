import React, { useEffect, useState } from 'react';
import { BookmarkPlus, Settings2, Loader2, Pencil, Trash2, Check, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

const todaySP = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

/** Hoje (Brasília) + n dias, no formato do campo de data. */
export function addDaysISO(n) {
  const [y, m, d] = todaySP().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + Number(n)));
  return dt.toISOString().slice(0, 10);
}

/** Dias entre hoje e a data escolhida (para sugerir a validade ao salvar o modelo). */
function daysUntil(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = todaySP().split('-').map(Number);
  const [y2, m2, d2] = dateStr.split('-').map(Number);
  const diff = Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y, m - 1, d)) / 86400000);
  return diff > 0 ? String(diff) : '';
}

const validityText = (t) => (t.validityDays ? `vale ${t.validityDays} dia${t.validityDays === 1 ? '' : 's'}` : 'sem validade');

/**
 * Modelos de voucher dentro do "Gerar voucher": escolher um modelo preenche os campos (continuam editáveis),
 * salvar o que está preenchido como modelo, e renomear/apagar modelos.
 */
export default function VoucherTemplatesBar({ isOpen, current, onApply, isDark, inputClass }) {
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState('');
  const [panel, setPanel] = useState(''); // '' | 'save' | 'manage'
  const [saveName, setSaveName] = useState('');
  const [saveDays, setSaveDays] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState({ type: '', text: '' });
  const [editingId, setEditingId] = useState('');
  const [editName, setEditName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState('');

  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  const box = `rounded-xl border p-3 space-y-2 ${isDark ? 'border-slate-700 bg-slate-950/60' : 'border-slate-200 bg-slate-50'}`;
  const linkBtn = 'text-xs font-semibold text-amber-500 hover:text-amber-400 flex items-center gap-1 cursor-pointer disabled:opacity-50';

  const api = async (path, opts = {}) => {
    const r = await fetch(`${API_BASE_URL}/crm/vouchers/templates${path}`, { headers: getAuthHeaders(), ...opts });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.success) throw new Error(j.error || 'Não foi possível concluir.');
    return j.data;
  };

  const load = async () => {
    setLoading(true);
    try { setTemplates(await api('')); } catch (e) { setMsg({ type: 'error', text: e.message }); }
    setLoading(false);
  };

  useEffect(() => {
    if (!isOpen) return;
    setSelected(''); setPanel(''); setMsg({ type: '', text: '' }); setEditingId(''); setConfirmDelete('');
    load();
  }, [isOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (id) => {
    setSelected(id);
    const t = templates.find((x) => x.id === id);
    if (!t) return;
    onApply({
      title: t.title,
      discountType: t.discountType,
      discountValue: t.discountType === 'fixed' ? Number(t.discountValue).toFixed(2).replace('.', ',') : String(t.discountValue).replace('.', ','),
      description: t.description,
      expiresOn: t.validityDays ? addDaysISO(t.validityDays) : '',
    });
  };

  const openSave = () => {
    setPanel(panel === 'save' ? '' : 'save');
    setSaveName(current.title || '');
    setSaveDays(daysUntil(current.expiresOn));
    setMsg({ type: '', text: '' });
  };

  const save = async () => {
    setBusy(true);
    setMsg({ type: '', text: '' });
    try {
      const t = await api('', {
        method: 'POST',
        body: JSON.stringify({
          name: saveName,
          title: current.title,
          discountType: current.discountType,
          discountValue: String(current.discountValue || '').replace(',', '.'),
          description: current.description,
          validityDays: saveDays === '' ? null : saveDays,
        }),
      });
      await load();
      setSelected(t.id);
      setPanel('');
      setMsg({ type: 'ok', text: `Modelo "${t.name}" salvo.` });
    } catch (e) {
      setMsg({ type: 'error', text: e.message });
    }
    setBusy(false);
  };

  const rename = async (id) => {
    setBusy(true);
    try {
      await api(`/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ name: editName }) });
      setEditingId('');
      await load();
    } catch (e) {
      setMsg({ type: 'error', text: e.message });
    }
    setBusy(false);
  };

  const remove = async (id) => {
    setBusy(true);
    try {
      await api(`/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (selected === id) setSelected('');
      setConfirmDelete('');
      await load();
    } catch (e) {
      setMsg({ type: 'error', text: e.message });
    }
    setBusy(false);
  };

  // Enter num campo daqui não pode enviar o formulário do voucher
  const onEnter = (fn) => (e) => { if (e.key === 'Enter') { e.preventDefault(); fn(); } };

  return (
    <div className="space-y-2">
      <div>
        <label htmlFor="vch-template" className="block text-xs font-semibold mb-1">Modelo</label>
        <div className="flex gap-2">
          <select
            id="vch-template"
            className={inputClass}
            value={selected}
            onChange={(e) => choose(e.target.value)}
            disabled={loading}
          >
            <option value="">{loading ? 'Carregando modelos...' : templates.length ? 'Sem modelo (preencher do zero)' : 'Nenhum modelo salvo ainda'}</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>{t.name} — {t.discountLabel.replace(' de desconto', '')}, {validityText(t)}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1.5">
          <button type="button" className={linkBtn} onClick={openSave}>
            <BookmarkPlus className="w-3.5 h-3.5" /> Salvar como modelo
          </button>
          {templates.length > 0 && (
            <button type="button" className={linkBtn} onClick={() => { setPanel(panel === 'manage' ? '' : 'manage'); setMsg({ type: '', text: '' }); }}>
              <Settings2 className="w-3.5 h-3.5" /> Gerenciar modelos
            </button>
          )}
        </div>
      </div>

      {panel === 'save' && (
        <div className={box}>
          <p className={`text-xs ${muted}`}>Salva o título, o desconto, a descrição e a validade preenchidos abaixo.</p>
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2">
            <input className={inputClass} value={saveName} onChange={(e) => setSaveName(e.target.value)} onKeyDown={onEnter(save)}
              placeholder="Nome do modelo (ex.: Natal 10%)" aria-label="Nome do modelo" maxLength={120} />
            <div className="flex items-center gap-2">
              <input className={`${inputClass} w-20`} inputMode="numeric" value={saveDays} onKeyDown={onEnter(save)}
                onChange={(e) => setSaveDays(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="—" aria-label="Validade padrão em dias" />
              <span className={`text-xs whitespace-nowrap ${muted}`}>dias</span>
            </div>
          </div>
          <p className={`text-[11px] ${muted}`}>Deixe os dias em branco para o modelo não ter validade.</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPanel('')} className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${muted}`}>Não salvar</button>
            <button type="button" onClick={save} disabled={busy}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BookmarkPlus className="w-3.5 h-3.5" />} Salvar modelo
            </button>
          </div>
        </div>
      )}

      {panel === 'manage' && (
        <div className={box}>
          <ul className={`divide-y ${isDark ? 'divide-slate-800' : 'divide-slate-200'}`}>
            {templates.map((t) => (
              <li key={t.id} className="py-2 flex items-center gap-2">
                {editingId === t.id ? (
                  <>
                    <input className={inputClass} value={editName} onChange={(e) => setEditName(e.target.value)} onKeyDown={onEnter(() => rename(t.id))}
                      aria-label={`Novo nome para ${t.name}`} maxLength={120} autoFocus />
                    <button type="button" aria-label="Salvar nome" title="Salvar nome" disabled={busy} onClick={() => rename(t.id)}
                      className="p-2 rounded-lg text-emerald-400 hover:bg-emerald-500/10 cursor-pointer"><Check className="w-4 h-4" /></button>
                    <button type="button" aria-label="Desistir de renomear" title="Desistir" onClick={() => setEditingId('')}
                      className={`p-2 rounded-lg hover:bg-slate-500/10 cursor-pointer ${muted}`}><X className="w-4 h-4" /></button>
                  </>
                ) : (
                  <>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold truncate">{t.name}</p>
                      <p className={`text-[11px] truncate ${muted}`}>{t.title} · {t.discountLabel.replace(' de desconto', '')} · {validityText(t)}</p>
                    </div>
                    {confirmDelete === t.id ? (
                      <button type="button" disabled={busy} onClick={() => remove(t.id)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-red-600 hover:bg-red-500 text-white cursor-pointer">Apagar mesmo</button>
                    ) : (
                      <>
                        <button type="button" aria-label={`Renomear ${t.name}`} title="Renomear" onClick={() => { setEditingId(t.id); setEditName(t.name); setConfirmDelete(''); }}
                          className={`p-2 rounded-lg hover:bg-slate-500/10 cursor-pointer ${muted}`}><Pencil className="w-4 h-4" /></button>
                        <button type="button" aria-label={`Apagar ${t.name}`} title="Apagar" onClick={() => { setConfirmDelete(t.id); setEditingId(''); }}
                          className="p-2 rounded-lg text-red-400 hover:bg-red-500/10 cursor-pointer"><Trash2 className="w-4 h-4" /></button>
                      </>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {msg.text && (
        <p className={`text-xs font-medium ${msg.type === 'error' ? 'text-red-400' : 'text-emerald-400'}`} role={msg.type === 'error' ? 'alert' : 'status'}>{msg.text}</p>
      )}
    </div>
  );
}
