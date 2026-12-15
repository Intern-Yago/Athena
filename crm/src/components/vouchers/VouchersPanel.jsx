import React, { useCallback, useEffect, useState } from 'react';
import { Ticket, ScanLine, Search, Loader2, X, Plus, BookmarkPlus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import GenerateVoucherModal from './GenerateVoucherModal';
import QrScannerModal from './QrScannerModal';
import { VoucherCard, VoucherShareActions, VoucherStaffActions, VoucherHistory } from './VoucherDetail';
import { statusClass, STATUS_STYLE, fmtDate } from './voucherUtils';
import { CreateTemplateForm, voucherValidityDays } from './VoucherTemplatesBar';

/** Permissão de gerar/cancelar (padrão por cargo, ajustável em Equipe). */
export function useCanCreateVouchers() {
  const { API_BASE_URL, getAuthHeaders, user } = useAuth();
  const [can, setCan] = useState(() => ['admin', 'staff', 'operacoes', 'comercial', 'vendedor', 'gestor'].includes(String(user?.role || '').toLowerCase()));
  useEffect(() => {
    let alive = true;
    fetch(`${API_BASE_URL}/crm/my-permissions`, { headers: getAuthHeaders() })
      .then((r) => r.json())
      .then((j) => { if (alive && typeof j?.data?.canCreateVouchers === 'boolean') setCan(j.data.canCreateVouchers); })
      .catch(() => {});
    return () => { alive = false; };
  }, [API_BASE_URL]); // eslint-disable-line react-hooks/exhaustive-deps
  return can;
}

/** Voucher aberto: imagem, enviar, dar baixa, cancelar e histórico. */
export function VoucherDetailModal({ code, onClose, onChanged }) {
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  const { isDark } = useTheme();
  const canCreate = useCanCreateVouchers();
  const [voucher, setVoucher] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [creatingTemplate, setCreatingTemplate] = useState(false);

  useEffect(() => {
    if (!code) return;
    setVoucher(null); setError(''); setNotice(''); setCreatingTemplate(false);
    fetch(`${API_BASE_URL}/crm/vouchers/${encodeURIComponent(code)}`, { headers: getAuthHeaders() })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok || !j.success) throw new Error(j.error || 'Voucher não encontrado.'); setVoucher(j.data); })
      .catch((e) => setError(e.message));
  }, [code, API_BASE_URL]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (path, body, ok) => {
    setError(''); setNotice('');
    const r = await fetch(`${API_BASE_URL}/crm/vouchers/${encodeURIComponent(voucher.code)}/${path}`, { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.success) { setError(j.error || 'Não foi possível concluir.'); return; }
    setVoucher((prev) => ({ ...j.data, qrDataUrl: prev?.qrDataUrl }));
    setNotice(ok);
    onChanged?.();
  };

  if (!code) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-start sm:items-center justify-center p-3 overflow-y-auto">
      <div className={`w-full max-w-3xl my-4 rounded-2xl border shadow-2xl ${isDark ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'}`}>
        <div className={`flex items-center justify-between px-5 py-4 border-b ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
          <h2 className="text-base font-bold flex items-center gap-2"><Ticket className="w-5 h-5 text-amber-500" /> Voucher {voucher?.code || code}</h2>
          <button type="button" data-modal-close aria-label="Fechar" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-800/60 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5">
          {!voucher && !error && <div className="py-10 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-amber-500" /></div>}
          {!voucher && error && <p className="text-sm text-red-400" role="alert">{error}</p>}
          {voucher && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <VoucherCard voucher={voucher} isDark={isDark} />
              <div className="space-y-4 min-w-0">
                <VoucherShareActions voucher={voucher} isDark={isDark} onError={setError} />
                {notice && <p className="text-sm text-emerald-400 font-medium" role="status">{notice}</p>}
                {error && <p className="text-sm text-red-400 font-medium" role="alert">{error}</p>}
                <VoucherStaffActions
                  voucher={voucher} isDark={isDark} canCancel={canCreate}
                  onRedeem={(orderRef) => act('redeem', { orderRef }, 'Voucher marcado como usado.')}
                  onCancel={(reason) => act('cancel', { reason }, 'Voucher cancelado.')}
                />
                {canCreate && (creatingTemplate ? (
                  <CreateTemplateForm
                    fields={voucher}
                    defaultDays={voucherValidityDays(voucher)}
                    isDark={isDark}
                    inputClass={`w-full px-3 py-2 rounded-xl text-sm border outline-none focus:border-amber-500 ${isDark ? 'bg-slate-950 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'}`}
                    onSaved={(t) => { setCreatingTemplate(false); setNotice(`Modelo "${t.name}" criado. Ele aparece em "Usar modelo" no Gerar voucher.`); }}
                    onCancel={() => setCreatingTemplate(false)}
                  />
                ) : (
                  <button type="button" onClick={() => { setCreatingTemplate(true); setNotice(''); }}
                    className="text-xs font-semibold text-amber-500 hover:text-amber-400 flex items-center gap-1 cursor-pointer">
                    <BookmarkPlus className="w-3.5 h-3.5" /> Criar modelo a partir deste voucher
                  </button>
                ))}
                <VoucherHistory voucher={voucher} isDark={isDark} />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const FILTERS = [
  { id: '', label: 'Todos' },
  { id: 'ativo', label: 'Ativos' },
  { id: 'usado', label: 'Usados' },
  { id: 'vencido', label: 'Vencidos' },
  { id: 'cancelado', label: 'Cancelados' },
];

/**
 * Lista de vouchers com filtros + Gerar voucher + Ler QR.
 * customer: { id, name, phone } para mostrar só os vouchers de um cliente (ficha do cliente).
 */
export default function VouchersPanel({ customer = null, openGenerateRequest = false, onGenerateRequestHandled, hideGenerateButton = false }) {
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  const { isDark } = useTheme();
  const canCreate = useCanCreateVouchers();
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [generateOpen, setGenerateOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [openCode, setOpenCode] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (status) qs.set('status', status);
      if (search.trim()) qs.set('search', search.trim());
      if (customer?.id) qs.set('customerId', customer.id);
      const r = await fetch(`${API_BASE_URL}/crm/vouchers?${qs}`, { headers: getAuthHeaders() });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.success) throw new Error(j.error || 'Não foi possível carregar os vouchers.');
      setRows(j.data || []);
    } catch (e) {
      setError(e.message);
    }
    setLoading(false);
  }, [status, search, customer?.id, API_BASE_URL]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
  // "Gerar voucher" do topo da tela pede para abrir o formulário uma única vez; o pedido é consumido
  // aqui. Abrir a aba Vouchers depois mostra só a lista (antes o formulário reabria toda vez).
  useEffect(() => {
    if (!openGenerateRequest) return;
    setGenerateOpen(true);
    onGenerateRequestHandled?.();
  }, [openGenerateRequest]); // eslint-disable-line react-hooks/exhaustive-deps

  const surface = isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200';
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';

  return (
    <div className="space-y-3">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
        <div className={`inline-flex flex-wrap p-1 rounded-xl border ${surface}`} role="group" aria-label="Filtrar vouchers">
          {FILTERS.map((f) => (
            <button key={f.id || 'todos'} type="button" aria-pressed={status === f.id} onClick={() => setStatus(f.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${status === f.id ? 'bg-amber-500 text-slate-950' : muted}`}>
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {!customer && (
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Código, título, cliente ou pedido" aria-label="Buscar voucher"
                className={`w-60 pl-9 pr-3 py-2 rounded-xl text-xs border outline-none ${isDark ? 'bg-slate-950 border-slate-800 text-white' : 'bg-white border-slate-300'}`} />
            </div>
          )}
          <button type="button" onClick={() => setScanOpen(true)}
            className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${surface}`}>
            <ScanLine className="w-4 h-4" /> Ler QR
          </button>
          {canCreate && !hideGenerateButton && (
            <button type="button" onClick={() => setGenerateOpen(true)}
              className="px-3 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center gap-1.5 cursor-pointer">
              <Plus className="w-4 h-4" /> Gerar voucher
            </button>
          )}
        </div>
      </div>

      {error && <p className="text-sm text-red-400" role="alert">{error}</p>}

      <div className={`rounded-xl border overflow-x-auto ${surface}`}>
        <table className="w-full text-left text-xs border-collapse">
          <thead className={`border-b ${isDark ? 'bg-slate-950 border-slate-800 text-slate-400' : 'bg-slate-50 border-slate-200 text-slate-600'}`}>
            <tr>
              <th className="p-3 font-semibold">Código</th>
              <th className="p-3 font-semibold">Título</th>
              <th className="p-3 font-semibold">Desconto</th>
              {!customer && <th className="p-3 font-semibold">Para quem</th>}
              <th className="p-3 font-semibold">Validade</th>
              <th className="p-3 font-semibold">Situação</th>
              <th className="p-3 font-semibold">Gerado por</th>
            </tr>
          </thead>
          <tbody className={`divide-y ${isDark ? 'divide-slate-800/60' : 'divide-slate-200'}`}>
            {loading && rows.length === 0 ? (
              <tr><td colSpan={7} className="p-8 text-center text-slate-400">Carregando...</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={7} className="p-8 text-center text-slate-400">
                {status || search ? 'Nenhum voucher com esse filtro.' : 'Nenhum voucher gerado ainda.'}
              </td></tr>
            ) : rows.map((v) => (
              <tr key={v.id} onClick={() => setOpenCode(v.code)} className={`cursor-pointer ${isDark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'}`}>
                <td className="p-3 font-mono font-semibold whitespace-nowrap">
                  <button type="button" onClick={(e) => { e.stopPropagation(); setOpenCode(v.code); }} className="hover:text-amber-500 cursor-pointer">{v.code}</button>
                </td>
                <td className="p-3 font-medium max-w-[220px] truncate">{v.title}</td>
                <td className="p-3 whitespace-nowrap">{v.discountLabel.replace(' de desconto', '')}</td>
                {!customer && <td className="p-3 max-w-[200px] truncate">{v.customer?.name || '—'}</td>}
                <td className="p-3 tabular-nums whitespace-nowrap">{v.expiresAt ? fmtDate(v.expiresAt) : '—'}</td>
                <td className="p-3">
                  <span className={`inline-block px-2 py-0.5 rounded-full border text-[11px] font-bold ${statusClass(v.status, isDark)}`}>
                    {STATUS_STYLE[v.status]?.label || v.statusLabel}
                  </span>
                  {v.status === 'usado' && v.orderRef && <span className={`block text-[11px] mt-0.5 ${muted}`}>pedido {v.orderRef}</span>}
                </td>
                <td className={`p-3 whitespace-nowrap ${muted}`}>{v.createdBy?.name || '—'} · {fmtDate(v.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <GenerateVoucherModal
        isOpen={generateOpen}
        presetCustomer={customer}
        onClose={() => setGenerateOpen(false)}
        onCreated={(v) => { setGenerateOpen(false); setOpenCode(v.code); load(); }}
      />
      <QrScannerModal isOpen={scanOpen} onClose={() => setScanOpen(false)} onCode={(c) => { setScanOpen(false); setOpenCode(c); }} />
      <VoucherDetailModal code={openCode} onClose={() => setOpenCode('')} onChanged={load} />
    </div>
  );
}
