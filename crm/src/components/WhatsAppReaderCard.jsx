import React, { useCallback, useEffect, useState } from 'react';
import { MessageCircle, RefreshCw, Unplug, QrCode } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const STATE_LABEL = {
  desligado: { text: 'Desligado', cls: 'bg-slate-500/15 text-slate-400 border-slate-500/30' },
  conectando: { text: 'Conectando…', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30' },
  aguardando_qr: { text: 'Aguardando leitura do QR', cls: 'bg-amber-500/15 text-amber-400 border-amber-500/30' },
  conectado: { text: 'Conectado', cls: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' },
  erro: { text: 'Erro', cls: 'bg-rose-500/15 text-rose-400 border-rose-500/30' },
};

const fmt = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');

/**
 * Leitor de WhatsApp (só admin): conecta o número comercial como "aparelho conectado" para o CRM
 * guardar as mensagens e a IA voltar a analisar as conversas. Não envia nada.
 */
export default function WhatsAppReaderCard({ cardBg, muted }) {
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const call = useCallback(async (path, method = 'GET') => {
    const res = await fetch(`${API_BASE_URL}/crm/whatsapp-reader/${path}`, { method, headers: getAuthHeaders() });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.success) throw new Error(j.error || `Erro ${res.status}`);
    return j.data;
  }, [API_BASE_URL, getAuthHeaders]);

  const refresh = useCallback(async () => {
    try { setSt(await call('status')); setError(''); } catch (e) { setError(e.message); }
  }, [call]);

  useEffect(() => { refresh(); }, [refresh]);
  // Enquanto conecta ou espera o QR, atualiza a cada 3 s (o QR do WhatsApp troca a cada ~20 s)
  useEffect(() => {
    if (!st || !['conectando', 'aguardando_qr'].includes(st.state)) return undefined;
    const t = setInterval(refresh, 3000);
    return () => clearInterval(t);
  }, [st, refresh]);

  const act = async (path) => {
    if (path === 'disconnect' && !window.confirm('Desconectar o leitor? O CRM para de receber as mensagens até conectar de novo com um QR novo.')) return;
    setBusy(true); setError('');
    try { setSt(await call(path, 'POST')); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  const label = STATE_LABEL[st?.state] || STATE_LABEL.desligado;
  const stats = st?.stats || {};

  return (
    <section className={`p-5 rounded-2xl border space-y-4 ${cardBg}`}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h2 className="text-sm font-black flex items-center gap-2"><MessageCircle className="w-4 h-4 text-emerald-500" /> Leitor de WhatsApp</h2>
          <p className={`text-xs mt-1 ${muted}`}>
            Conecta o número comercial como aparelho conectado para a IA voltar a ler as conversas (o Kommo Base bloqueou isso em 11/12).
            Só lê: não envia mensagem, não marca como lida e não aparece online.
          </p>
        </div>
        <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full border whitespace-nowrap ${label.cls}`}>{label.text}</span>
      </div>

      {st?.state === 'aguardando_qr' && st.qr && (
        <div className="flex flex-col sm:flex-row gap-4 items-center">
          <img src={st.qr} alt="QR para conectar o WhatsApp" className="w-56 h-56 rounded-xl bg-white p-2 shrink-0" />
          <ol className={`text-xs space-y-1.5 list-decimal pl-4 ${muted}`}>
            <li>No celular do número comercial, abra o WhatsApp Business.</li>
            <li>Toque em <b>⋮</b> (ou Configurações) → <b>Aparelhos conectados</b> → <b>Conectar aparelho</b>.</li>
            <li>Aponte a câmera para este QR. Ele se renova sozinho.</li>
          </ol>
        </div>
      )}

      {st?.state === 'conectado' && (
        <div className={`text-xs ${muted}`}>
          Conectado{st.me?.id ? <> como <b>+{st.me.id}</b></> : null}{st.me?.name ? ` (${st.me.name})` : ''} desde {fmt(st.connectedAt)}.
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
        {[['Mensagens guardadas', stats.total ?? 0], ['Hoje', stats.hoje ?? 0], ['Conversas', stats.conversas ?? 0], ['Última mensagem', fmt(stats.ultima)]].map(([k, v]) => (
          <div key={k} className="rounded-xl border border-white/10 px-2 py-2">
            <div className="text-sm font-black">{v}</div>
            <div className={`text-[10px] uppercase tracking-wide ${muted}`}>{k}</div>
          </div>
        ))}
      </div>

      {(error || st?.lastError) && <p role="status" className="text-xs text-rose-400">{error || st.lastError}</p>}

      <div className="flex flex-wrap gap-2">
        {(!st || ['desligado', 'erro'].includes(st.state)) && (
          <button type="button" disabled={busy} onClick={() => act('connect')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50">
            <QrCode className="w-4 h-4" /> Gerar QR e conectar
          </button>
        )}
        {st && st.state !== 'desligado' && (
          <button type="button" disabled={busy} onClick={() => act('disconnect')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-rose-500/40 text-rose-400 hover:bg-rose-500/10 disabled:opacity-50">
            <Unplug className="w-4 h-4" /> Desconectar
          </button>
        )}
        <button type="button" onClick={refresh} className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-white/10 ${muted}`}>
          <RefreshCw className="w-4 h-4" /> Atualizar
        </button>
      </div>
      <p className={`text-[11px] ${muted}`}>As mensagens ficam guardadas por {st?.retentionDays ?? 180} dias e depois são apagadas. Só admin vê esta seção.</p>
    </section>
  );
}
