import React, { useEffect, useState } from 'react';
import { Download, FileText, Share2, MessageCircle, CheckCircle2, Ban, Loader2, Copy, Check, User, Clock } from 'lucide-react';
import {
  statusClass, STATUS_STYLE, fmtDate, fmtDateTime, downloadVoucherPng, printVoucherPdf, renderVoucherCanvas,
  shareVoucherImage, canShareFiles, whatsappLink, HISTORY_LABEL,
} from './voucherUtils';

/** O voucher como o cliente vê: a mesma arte da imagem enviada no WhatsApp. */
export function VoucherCard({ voucher: v }) {
  const [src, setSrc] = useState('');
  const [failed, setFailed] = useState(false);
  const key = `${v.code}|${v.status}|${v.title}|${v.qrDataUrl ? 1 : 0}|${v.customer?.name || ''}`;
  useEffect(() => {
    let alive = true;
    setFailed(false);
    renderVoucherCanvas(v)
      .then((c) => { if (alive) setSrc(c.toDataURL('image/png')); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const alt = [
    `Voucher Athena: ${v.title}`, v.discountLabel, v.description,
    `Código ${v.code}`, v.expiresAt ? `válido até ${fmtDate(v.expiresAt)}` : 'sem data de validade',
    STATUS_STYLE[v.status]?.label,
  ].filter(Boolean).join('. ');

  return (
    <div className="space-y-2">
      <div className="relative w-full aspect-[4/5] rounded-2xl overflow-hidden bg-[#132148] shadow-xl">
        {src ? (
          <img src={src} alt={alt} className="w-full h-full object-contain" />
        ) : failed ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-white">
            <p className="text-lg font-bold">{v.title}</p>
            <p className="text-2xl font-black text-orange-400">{v.discountLabel}</p>
            <p className="font-mono text-xl font-bold">{v.code}</p>
          </div>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center">
            <Loader2 className="w-7 h-7 animate-spin text-orange-400" />
          </div>
        )}
      </div>
      <div className="flex justify-center">
        <span className={`inline-block px-3 py-1 rounded-full border text-xs font-bold ${statusClass(v.status, true)}`}>
          {STATUS_STYLE[v.status]?.label || v.statusLabel}
        </span>
      </div>
    </div>
  );
}

/** Botões de baixar/compartilhar a imagem do voucher. */
export function VoucherShareActions({ voucher: v, isDark, onError }) {
  const [busy, setBusy] = useState('');
  const [copied, setCopied] = useState(false);
  const btn = `px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
    isDark ? 'border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200' : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
  }`;
  const run = (key, fn) => async () => {
    setBusy(key);
    try { await fn(); } catch (err) { if (err?.name !== 'AbortError') onError?.(err.message || 'Falha ao gerar a imagem.'); }
    setBusy('');
  };
  const wa = whatsappLink(v);
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className={btn} disabled={!!busy} onClick={run('png', () => downloadVoucherPng(v))}>
        {busy === 'png' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />} Baixar imagem
      </button>
      <button type="button" className={btn} disabled={!!busy} onClick={run('pdf', () => printVoucherPdf(v))}>
        <FileText className="w-3.5 h-3.5" /> PDF / imprimir
      </button>
      {canShareFiles() && (
        <button type="button" className={btn} disabled={!!busy} onClick={run('share', () => shareVoucherImage(v))}>
          <Share2 className="w-3.5 h-3.5" /> Compartilhar
        </button>
      )}
      {wa && (
        <a href={wa} target="_blank" rel="noreferrer" className={btn}>
          <MessageCircle className="w-3.5 h-3.5" /> WhatsApp do cliente
        </a>
      )}
      <button
        type="button"
        className={btn}
        onClick={async () => {
          try { await navigator.clipboard.writeText(v.url); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch (_) { /* sem permissão */ }
        }}
      >
        {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />} {copied ? 'Copiado' : 'Copiar link'}
      </button>
    </div>
  );
}

/** Baixa e cancelamento (só equipe logada). */
export function VoucherStaffActions({ voucher: v, isDark, canCancel, onRedeem, onCancel }) {
  const [orderRef, setOrderRef] = useState('');
  const [reason, setReason] = useState('');
  const [mode, setMode] = useState(''); // '' | 'cancel'
  const [busy, setBusy] = useState(false);
  const input = `w-full px-3 py-2 rounded-xl text-sm border outline-none focus:border-amber-500 ${
    isDark ? 'bg-slate-950 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
  }`;
  if (v.status === 'usado' || v.status === 'cancelado') return null;

  const go = (fn) => async () => { setBusy(true); try { await fn(); } finally { setBusy(false); } };

  if (mode === 'cancel') {
    return (
      <div className={`rounded-xl border p-3 space-y-2 ${isDark ? 'border-red-500/30 bg-red-500/5' : 'border-red-200 bg-red-50'}`}>
        <label className="block text-xs font-semibold">Motivo do cancelamento (opcional)</label>
        <input className={input} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: gerado com valor errado" maxLength={500} />
        <div className="flex gap-2 justify-end">
          <button type="button" onClick={() => setMode('')} className="px-3 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-slate-200 cursor-pointer">Voltar</button>
          <button type="button" disabled={busy} onClick={go(() => onCancel(reason))}
            className="px-3 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-500 text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Ban className="w-3.5 h-3.5" />} Confirmar cancelamento
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {v.status === 'ativo' && (
        <div className={`rounded-xl border p-3 space-y-2 ${isDark ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-emerald-200 bg-emerald-50'}`}>
          <label htmlFor="voucher-order-ref" className="block text-xs font-semibold">Nº do pedido / venda (opcional)</label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input id="voucher-order-ref" className={input} value={orderRef} onChange={(e) => setOrderRef(e.target.value)} placeholder="Ex.: pedido Omie 12345" maxLength={80} />
            <button type="button" disabled={busy} onClick={go(() => onRedeem(orderRef))}
              className="shrink-0 px-4 py-2 rounded-xl text-sm font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Marcar como usado
            </button>
          </div>
        </div>
      )}
      {canCancel && (
        <button type="button" onClick={() => setMode('cancel')} className="text-xs font-semibold text-red-400 hover:text-red-300 flex items-center gap-1 cursor-pointer">
          <Ban className="w-3.5 h-3.5" /> Cancelar voucher
        </button>
      )}
    </div>
  );
}

/** Quem gerou, para quem, uso e cancelamento + linha do tempo. */
export function VoucherHistory({ voucher: v, isDark }) {
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  const row = (label, value) => value ? (
    <div className="flex justify-between gap-3 text-xs py-1">
      <span className={muted}>{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  ) : null;
  return (
    <div className="space-y-3">
      <div className={`rounded-xl border p-3 divide-y ${isDark ? 'border-slate-800 divide-slate-800' : 'border-slate-200 divide-slate-100'}`}>
        {row('Para quem', [v.customer?.name, v.customer?.phone].filter(Boolean).join(' · '))}
        {row('Gerado por', `${v.createdBy?.name || '—'} em ${fmtDateTime(v.createdAt)}`)}
        {v.usedAt && row('Usado em', fmtDateTime(v.usedAt))}
        {v.usedBy && row('Baixa por', v.usedBy.name)}
        {v.orderRef && row('Pedido / venda', v.orderRef)}
        {v.cancelledAt && row('Cancelado', `${v.cancelledBy?.name || '—'} em ${fmtDateTime(v.cancelledAt)}`)}
        {v.cancelReason && row('Motivo', v.cancelReason)}
      </div>
      {v.usedOnSite && (
        <p className={`text-xs ${muted}`}>Este código foi usado no checkout do site.</p>
      )}
      {v.history?.length > 0 && (
        <ol className="space-y-2">
          {v.history.map((h, i) => (
            <li key={`${h.at}-${i}`} className="flex gap-2 text-xs">
              <Clock className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${muted}`} />
              <div>
                <span className="font-semibold">{HISTORY_LABEL[h.action] || h.action}</span>
                <span className={muted}> · {fmtDateTime(h.at)} · </span>
                <span className="inline-flex items-center gap-1"><User className="w-3 h-3" />{h.by?.name || '—'}</span>
                {h.orderRef && <span className={muted}> · pedido {h.orderRef}</span>}
                {h.reason && <span className={muted}> · {h.reason}</span>}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
