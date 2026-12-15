import React, { useEffect, useState } from 'react';
import { Loader2, ArrowLeft, Ticket } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { VoucherCard, VoucherShareActions, VoucherStaffActions, VoucherHistory } from './VoucherDetail';
import { useCanCreateVouchers } from './VouchersPanel';

/**
 * Página do link do QR (/voucher/<código>).
 * - Qualquer pessoa: vê o voucher e se ainda vale. Nada de dados do cliente.
 * - Equipe logada: vê também para quem, o histórico e pode "Marcar como usado" ou cancelar.
 * Abrir a página nunca dá baixa.
 */
export default function VoucherPage({ code }) {
  const { user, API_BASE_URL, getAuthHeaders } = useAuth();
  const [voucher, setVoucher] = useState(null);
  const [isStaffView, setIsStaffView] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      setError('');
      try {
        if (user) {
          const r = await fetch(`${API_BASE_URL}/crm/vouchers/${encodeURIComponent(code)}`, { headers: getAuthHeaders() });
          const j = await r.json().catch(() => ({}));
          if (r.ok && j.success) { if (alive) { setVoucher(j.data); setIsStaffView(true); } return; }
          if (r.status === 404) throw new Error(j.error || 'Voucher não encontrado.');
        }
        const r = await fetch(`${API_BASE_URL}/crm/vouchers/public/${encodeURIComponent(code)}`);
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.success) throw new Error(j.error || 'Voucher não encontrado.');
        if (alive) { setVoucher(j.data); setIsStaffView(false); }
      } catch (e) {
        if (alive) setError(e.message);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [code, user?.id, API_BASE_URL]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (path, body, ok) => {
    setError(''); setNotice('');
    const r = await fetch(`${API_BASE_URL}/crm/vouchers/${encodeURIComponent(voucher.code)}/${path}`, { method: 'POST', headers: getAuthHeaders(), body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.success) { setError(j.error || 'Não foi possível concluir.'); return; }
    setVoucher((prev) => ({ ...j.data, qrDataUrl: prev?.qrDataUrl }));
    setNotice(ok);
  };

  return (
    <div className="min-h-screen h-screen overflow-y-auto bg-[#0a1433] text-slate-100">
      <div className="max-w-md mx-auto p-4 sm:p-6 space-y-4 pb-12">
        {user && (
          <a href="/produtos?aba=vouchers" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-amber-400">
            <ArrowLeft className="w-3.5 h-3.5" /> Vouchers no CRM
          </a>
        )}
        {loading && <div className="py-24 flex justify-center"><Loader2 className="w-7 h-7 animate-spin text-amber-500" /></div>}
        {!loading && !voucher && (
          <div className="py-16 text-center space-y-2">
            <Ticket className="w-10 h-10 mx-auto text-slate-600" />
            <p className="font-semibold">{error || 'Voucher não encontrado.'}</p>
            <p className="text-sm text-slate-400">Confira o código com a Athena Soluções Automotivas.</p>
          </div>
        )}
        {!loading && voucher && (
          <>
            <VoucherCard voucher={voucher} isDark />
            {!isStaffView && (
              <p className="text-center text-sm text-slate-400">
                {voucher.valid
                  ? 'Apresente este QR na loja ou use o código no site da Athena. Vale uma vez.'
                  : 'Este voucher não pode mais ser usado.'}
              </p>
            )}
            {isStaffView && (
              <div className="space-y-4">
                <VoucherShareActions voucher={voucher} isDark onError={setError} />
                {notice && <p className="text-sm text-emerald-400 font-medium" role="status">{notice}</p>}
                {error && <p className="text-sm text-red-400 font-medium" role="alert">{error}</p>}
                <StaffActions voucher={voucher} act={act} />
                <VoucherHistory voucher={voucher} isDark />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function StaffActions({ voucher, act }) {
  const canCreate = useCanCreateVouchers();
  return (
    <VoucherStaffActions
      voucher={voucher} isDark canCancel={canCreate}
      onRedeem={(orderRef) => act('redeem', { orderRef }, 'Voucher marcado como usado.')}
      onCancel={(reason) => act('cancel', { reason }, 'Voucher cancelado.')}
    />
  );
}
