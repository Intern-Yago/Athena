/**
 * searchTracking.js
 *
 * Decide quando a busca do catálogo vira um evento Search (Meta) / search (GA4).
 *
 * Antes, cada pausa de 0,9 s na digitação gerava um evento: "scan", depois "scanner",
 * depois "scanner auto" contavam como 3 buscas. Agora:
 * - o termo fica pendente enquanto a pessoa ainda está digitando;
 * - se o termo novo continua o anterior ("scan" -> "scanner"), ele substitui o pendente;
 * - se a pessoa apaga letra por letra ("balanceadora" -> "bal"), fica o termo mais longo;
 * - o pendente é enviado quando a digitação para por `idleMs`, quando começa um termo diferente,
 *   quando o campo é limpo, ou quando `flush()` é chamado (troca de página, aba escondida);
 * - um termo já enviado nesta visita, ou um trecho dele, não é enviado de novo.
 */

export const SEARCH_MIN_LENGTH = 3;
export const SEARCH_IDLE_MS = 2500;

export function normalizeSearchTerm(term) {
  return String(term || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function isSameTyping(a, b) {
  return a.startsWith(b) || b.startsWith(a);
}

/**
 * @param {Object} opts
 * @param {(term: string) => void} opts.send - recebe o termo original (sem normalizar caixa) e envia o evento
 * @param {number} [opts.idleMs]
 * @param {Function} [opts.setTimer] / [opts.clearTimer] - injetáveis para teste
 */
export function createSearchTracker({
  send,
  idleMs = SEARCH_IDLE_MS,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id)
}) {
  const sent = new Set();
  let pending = null; // { raw, norm }
  let timer = null;

  const alreadySent = (norm) => {
    for (const s of sent) {
      if (s === norm || s.startsWith(norm)) return true;
    }
    return false;
  };

  function flush() {
    if (timer != null) {
      clearTimer(timer);
      timer = null;
    }
    if (!pending) return;
    const { raw, norm } = pending;
    pending = null;
    if (alreadySent(norm)) return;
    sent.add(norm);
    send(raw);
  }

  function update(term) {
    const raw = String(term || '').trim();
    const norm = normalizeSearchTerm(raw);

    if (norm.length < SEARCH_MIN_LENGTH) {
      // Campo limpo ou curto demais: a busca anterior terminou
      flush();
      return;
    }

    if (pending && !isSameTyping(pending.norm, norm)) {
      flush();
    }

    // Apagando letra por letra ("balanceadora" -> "bal"): vale o termo mais longo daquela digitação
    const isShortening = pending && pending.norm.startsWith(norm) && pending.norm !== norm;
    if (!isShortening) {
      pending = { raw, norm };
    }
    if (timer != null) clearTimer(timer);
    timer = setTimer(flush, idleMs);
  }

  return { update, flush };
}
