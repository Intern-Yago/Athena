import { useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';

/** Chamada à API do estoque do CRM (/api/crm/stock). Lança Error com a mensagem do servidor. */
export function useStockApi() {
  const { API_BASE_URL, getAuthHeaders } = useAuth();
  return useCallback(
    async (path, { method = 'GET', body } = {}) => {
      const r = await fetch(`${API_BASE_URL}/crm/stock${path}`, {
        method,
        headers: getAuthHeaders(),
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.success === false) {
        const err = new Error(j.error || `Erro ${r.status}`);
        err.status = r.status;
        err.itemId = j.itemId;
        throw err;
      }
      return j;
    },
    [API_BASE_URL, getAuthHeaders]
  );
}

export const KIND_LABEL = {
  entrada: 'Entrada',
  saida: 'Saída',
  ajuste: 'Ajuste',
  contagem: 'Contagem',
  venda: 'Venda',
  estorno: 'Estorno',
  desfazer: 'Desfeito',
};

export const fmtQty = (n) => Number(n || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
export const fmtDelta = (n) => `${Number(n) > 0 ? '+' : ''}${fmtQty(n)}`;
export const fmtDateTime = (d) =>
  d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';

let audioCtx = null;
/** Bipe curto (ok = agudo, erro = grave duplo) + vibração no celular. */
export function beep(ok = true) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const play = (freq, at) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.frequency.value = freq;
      g.gain.value = 0.08;
      o.connect(g).connect(audioCtx.destination);
      o.start(audioCtx.currentTime + at);
      o.stop(audioCtx.currentTime + at + 0.09);
    };
    if (ok) play(1800, 0);
    else { play(320, 0); play(320, 0.14); }
  } catch (_) { /* sem áudio */ }
  try { navigator.vibrate && navigator.vibrate(ok ? 60 : [80, 60, 80]); } catch (_) { /* sem vibração */ }
}
