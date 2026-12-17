/**
 * cookieConsent.js
 *
 * Fonte única da escolha de cookies do visitante (LGPD).
 *
 * - Chave nova `athena_cookie_consent_v2`. A v1 é ignorada de propósito: parte daqueles aceites
 *   veio da rolagem da página nas LPs, o que não vale como consentimento. Todos escolhem de novo.
 * - Categorias: necessary (sempre), functionality, analytics (Clarity e Google Analytics) e
 *   marketing (Meta, TikTok e anúncios do Google).
 * - Ao salvar: atualiza o Consent Mode do Google, liga ou desliga o Clarity, carrega os pixels
 *   de marketing (index.html, `__ATHENA_APPLY_CONSENT__`) e avisa o resto do site pelo evento
 *   `athena:consent-changed` (metaPixel.js esvazia a fila; utmTracker.js grava ou apaga os IDs de clique).
 * - Ao retirar o aceite de marketing: apaga a fila de eventos e os cookies _fbp, _fbc e _ttp.
 *
 * Este módulo não importa nenhum outro módulo do site, para não criar dependência circular.
 */

export const CONSENT_KEY = 'athena_cookie_consent_v2';
export const CONSENT_CHANGED_EVENT = 'athena:consent-changed';
export const OPEN_PREFERENCES_EVENT = 'athena:open-cookie-preferences';
export const MARKETING_COOKIES = ['_fbp', '_fbc', '_ttp'];

export function readConsent() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage?.getItem(CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch (_) {
    return null;
  }
}

export const hasMadeChoice = () => readConsent() !== null;
export const hasMarketingConsent = () => readConsent()?.marketing === true;
export const hasAnalyticsConsent = () => readConsent()?.analytics === true;
/** A pessoa já escolheu e recusou marketing (diferente de "ainda não escolheu"). */
export const hasRefusedMarketing = () => hasMadeChoice() && !hasMarketingConsent();

export function googleConsentState(consent) {
  const ads = consent?.marketing === true ? 'granted' : 'denied';
  return {
    ad_storage: ads,
    ad_user_data: ads,
    ad_personalization: ads,
    analytics_storage: consent?.analytics === true ? 'granted' : 'denied'
  };
}

/** Apaga um cookie no domínio atual e no domínio raiz (.athenaconsultoria.com.br). */
export function deleteCookie(name) {
  if (typeof document === 'undefined') return;
  const host = (typeof window !== 'undefined' && window.location?.hostname) || '';
  const parts = host.split('.');
  const domains = ['', host];
  for (let i = 1; i < parts.length - 1; i += 1) {
    domains.push(`.${parts.slice(i).join('.')}`);
  }
  domains.forEach((domain) => {
    try {
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${domain ? `; domain=${domain}` : ''}`;
    } catch (_) {}
  });
}

/**
 * Aplica a escolha no navegador. `previous` é a escolha anterior (para saber se houve retirada).
 */
export function applyConsent(consent, previous = null) {
  if (typeof window === 'undefined') return;

  try {
    if (typeof window.gtag === 'function') {
      window.gtag('consent', 'update', googleConsentState(consent));
    }
  } catch (_) {}

  try {
    if (typeof window.clarity === 'function') {
      window.clarity('consent', consent?.analytics === true);
    }
  } catch (_) {}

  if (consent?.marketing !== true) {
    // Recusou ou retirou: nada fica esperando para ser enviado
    window.__ATHENA_FBQ_PENDING__ = [];
    if (previous?.marketing === true) {
      try { if (typeof window.fbq === 'function') window.fbq('consent', 'revoke'); } catch (_) {}
      try { if (window.ttq && typeof window.ttq.revokeConsent === 'function') window.ttq.revokeConsent(); } catch (_) {}
      MARKETING_COOKIES.forEach(deleteCookie);
    }
  }

  // Carrega Clarity / pixels de marketing conforme a escolha (definido no index.html)
  try {
    if (typeof window.__ATHENA_APPLY_CONSENT__ === 'function') window.__ATHENA_APPLY_CONSENT__();
  } catch (_) {}

  try {
    if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent(CONSENT_CHANGED_EVENT, { detail: { consent, previous } }));
    }
  } catch (_) {}
}

export function saveConsent(prefs = {}) {
  const previous = readConsent();
  const consent = {
    necessary: true,
    functionality: prefs.functionality === true,
    analytics: prefs.analytics === true,
    marketing: prefs.marketing === true,
    version: 2,
    timestamp: new Date().toISOString()
  };
  try {
    window.localStorage?.setItem(CONSENT_KEY, JSON.stringify(consent));
  } catch (_) {}
  applyConsent(consent, previous);
  return consent;
}

export const acceptAll = () => saveConsent({ functionality: true, analytics: true, marketing: true });
export const refuseOptional = () => saveConsent({ functionality: false, analytics: false, marketing: false });

export function openCookiePreferences() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(OPEN_PREFERENCES_EVENT));
}
