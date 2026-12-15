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

/** Hoje (Brasília) + n meses de calendário; dia 31 + 1 mês cai no último dia do mês seguinte. */
export function addMonthsISO(n) {
  const [y, m, d] = todaySP().split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + Number(n) + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + Number(n), Math.min(d, last))).toISOString().slice(0, 10);
}

/** Atalhos de validade do voucher. */
export const VALIDITY_PICKS = [
  { id: 'none', label: 'Sem validade' },
  { id: '1m', label: '1 mês', months: 1, days: 30 },
  { id: '3m', label: '3 meses', months: 3, days: 90 },
  { id: '6m', label: '6 meses', months: 6, days: 180 },
  { id: '1y', label: '1 ano', months: 12, days: 365 },
  { id: 'custom', label: 'Personalizado' },
];

/** Dias de um modelo → atalho equivalente (30 dias = 1 mês, 365 = 1 ano...), senão personalizado. */
export function pickFromDays(days) {
  const n = Number(days);
  if (!n) return 'none';
  if (n >= 28 && n <= 31) return '1m';
  if (n >= 89 && n <= 92) return '3m';
  if (n >= 180 && n <= 184) return '6m';
  if (n >= 365 && n <= 366) return '1y';
  return 'custom';
}

/** Data de validade para um atalho (ou para n dias, no personalizado). */
export function expiresForPick(pick, days) {
  const p = VALIDITY_PICKS.find((x) => x.id === pick);
  if (!p || pick === 'none') return '';
  if (p.months) return addMonthsISO(p.months);
  return days ? addDaysISO(days) : '';
}

/** Dias entre hoje e a data escolhida (para sugerir a validade ao criar o modelo). */
function daysUntil(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = todaySP().split('-').map(Number);
  const [y2, m2, d2] = dateStr.split('-').map(Number);
  const diff = Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y, m - 1, d)) / 86400000);
  return diff > 0 ? String(diff) : '';
}

/** Dias de validade de um voucher já gerado (da criação até o vencimento), para sugerir no modelo. */
export function voucherValidityDays(v) {
  if (!v?.expiresAt || !v?.createdAt) return '';
  const days = Math.round((new Date(v.expiresAt) - new Date(v.createdAt)) / 86400000);
  return days > 0 ? String(days) : '';
}

const NAMED_DAYS = { 30: '1 mês', 90: '3 meses', 180: '6 meses', 365: '1 ano' };
const validityText = (t) => {
  if (!t.validityDays) return 'sem validade';
  return `vale ${NAMED_DAYS[t.validityDays] || `${t.validityDays} dia${t.validityDays === 1 ? '' : 's'}`}`;
};

/** Formulário curto "Criar modelo": nome + validade padrão em dias. Usado no Gerar voucher e num voucher já gerado. */
export function CreateTemplateForm({ fields, defaultDays = '', isDark, inputClass, onSaved, onCancel }) {
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  const [name, setName] = useState(fields.title || '');
  const [days, setDays] = useState(defaultDays);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await fetch(`${API_BASE_URL}/crm/vouchers/templates`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          name,
          title: fields.title,
          discountType: fields.discountType,
          discountValue: String(fields.discountValue ?? '').replace(',', '.'),
          description: fields.description,
          validityDays: days === '' ? null : days,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.success) throw new Error(j.error || 'Não foi possível criar o modelo.');
      onSaved?.(j.data);
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  };
  // Enter aqui não pode enviar o formulário do voucher
  const onEnter = (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } };

  return (
    <div className={`rounded-xl border p-3 space-y-2 ${isDark ? 'border-slate-700 bg-slate-950/60' : 'border-slate-200 bg-slate-50'}`}>
      <p className={`text-xs ${muted}`}>O modelo guarda o título, o desconto, a descrição e a validade. Depois é só clicar nele em "Usar modelo".</p>
      <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2">
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={onEnter}
          placeholder="Nome do modelo (ex.: Natal 10%)" aria-label="Nome do modelo" maxLength={120} />
        <div className="flex items-center gap-2">
          <input className={`${inputClass} w-20`} inputMode="numeric" value={days} onKeyDown={onEnter}
            onChange={(e) => setDays(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="—" aria-label="Validade padrão em dias" />
          <span className={`text-xs whitespace-nowrap ${muted}`}>dias</span>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Validade padrão do modelo">
        {[['Sem validade', ''], ['1 mês', '30'], ['3 meses', '90'], ['6 meses', '180'], ['1 ano', '365']].map(([txt, val]) => (
          <button key={txt} type="button" aria-pressed={days === val} onClick={() => setDays(val)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
              days === val ? 'border-amber-500 bg-amber-500 text-slate-950' : isDark ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-600'
            }`}>
            {txt}
          </button>
        ))}
      </div>
      <p className={`text-[11px] ${muted}`}>Ou digite os dias. Em branco, o modelo não tem validade.</p>
      {error && <p className="text-xs font-medium text-red-400" role="alert">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${muted}`}>Não criar</button>
        <button type="button" onClick={save} disabled={busy}
          className="px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BookmarkPlus className="w-3.5 h-3.5" />} Criar modelo
        </button>
      </div>
    </div>
  );
}

/**
 * Modelos dentro do "Gerar voucher": "Usar modelo" (clicar preenche tudo e continua editável; só falta o cliente),
 * "Criar modelo" com o que está preenchido, e renomear/apagar modelos.
 */
export default function VoucherTemplatesBar({ isOpen, current, onApply, isDark, inputClass }) {
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState('');
  const [panel, setPanel] = useState(''); // '' | 'save' | 'manage'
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
      validityDays: t.validityDays,
      expiresOn: expiresForPick(pickFromDays(t.validityDays), t.validityDays),
    });
  };

  const onCreated = async (t) => {
    await load();
    setSelected(t.id);
    setPanel('');
    setMsg({ type: 'ok', text: `Modelo "${t.name}" criado. Da próxima vez é só clicar nele em "Usar modelo".` });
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
        <p className="block text-xs font-semibold mb-1.5" id="vch-template-label">Usar modelo</p>
        {loading ? (
          <p className={`text-xs ${muted} flex items-center gap-1.5`}><Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando modelos...</p>
        ) : templates.length === 0 ? (
          <p className={`text-xs ${muted}`}>Nenhum modelo ainda. Preencha o voucher abaixo e clique em "Criar modelo" para reaproveitar depois.</p>
        ) : (
          <div className="flex flex-wrap gap-2" role="group" aria-labelledby="vch-template-label">
            {templates.map((t) => {
              const on = selected === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => choose(t.id)}
                  title={`${t.title} · ${t.discountLabel} · ${validityText(t)}`}
                  className={`text-left px-3 py-2 rounded-xl border max-w-full cursor-pointer transition ${
                    on
                      ? 'border-amber-500 bg-amber-500/15'
                      : isDark ? 'border-slate-700 bg-slate-950 hover:border-amber-500/60' : 'border-slate-300 bg-white hover:border-amber-500/60'
                  }`}
                >
                  <span className="block text-sm font-semibold truncate">{t.name}</span>
                  <span className={`block text-[11px] truncate ${on ? 'text-amber-500' : muted}`}>
                    {t.discountLabel.replace(' de desconto', '')} · {validityText(t)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2">
          <button type="button" className={linkBtn} onClick={() => { setPanel(panel === 'save' ? '' : 'save'); setMsg({ type: '', text: '' }); }}>
            <BookmarkPlus className="w-3.5 h-3.5" /> Criar modelo
          </button>
          {templates.length > 0 && (
            <button type="button" className={linkBtn} onClick={() => { setPanel(panel === 'manage' ? '' : 'manage'); setMsg({ type: '', text: '' }); }}>
              <Settings2 className="w-3.5 h-3.5" /> Gerenciar modelos
            </button>
          )}
        </div>
      </div>

      {panel === 'save' && (
        <CreateTemplateForm
          fields={current}
          defaultDays={daysUntil(current.expiresOn)}
          isDark={isDark}
          inputClass={inputClass}
          onSaved={onCreated}
          onCancel={() => setPanel('')}
        />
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
