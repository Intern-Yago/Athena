/**
 * Envia o lead ao backend (Telegram + e-mail) sem nunca bloquear a abertura do WhatsApp.
 * Usa sendBeacon/keepalive para sobreviver à navegação imediata.
 */
function resolveApiUrl() {
  if (typeof window === 'undefined') return '';
  const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  return (
    (isLocal ? 'http://localhost:3001/api' : import.meta.env?.VITE_API_URL) ||
    'https://athena-backend-hu1m.onrender.com/api'
  );
}

export function submitLead(payload = {}) {
  try {
    const body = JSON.stringify({
      ...payload,
      page: typeof window !== 'undefined' ? window.location.pathname + window.location.search : ''
    });
    fetch(`${resolveApiUrl()}/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true
    }).catch(() => {});
  } catch (_) {
    /* nunca bloquear o cliente */
  }
}
