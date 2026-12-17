/**
 * utmTracker.js
 *
 * Motor de Rastreamento Omnichannel & Atribuição de Tráfego — Athena Automotivo.
 * Captura parâmetros de campanha (UTMs, GCLID, FBCLID) e canais orgânicos,
 * preservando a rastreabilidade pelo funil de vendas (PDP -> Carrinho -> WhatsApp / Checkout Asaas).
 *
 * REGRA INVIOLÁVEL: Zero emojis nas saídas de texto e mensagens.
 */

export const UTM_SESSION_KEY = 'athena_utm_session';
export const UTM_FIRST_TOUCH_KEY = 'athena_utm_first_touch';
export const UTM_LAST_TOUCH_KEY = 'athena_utm_last_touch';
export const ATTRIBUTION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 dias de janela de atribuição

import { hasMarketingConsent, CONSENT_CHANGED_EVENT } from './cookieConsent.js';

// IDs de clique dos anúncios (LGPD): só vão para o sessionStorage/localStorage depois do aceite de
// Marketing. Até lá ficam só na memória desta página (memoryClickIds).
const CLICK_ID_FIELDS = ['gclid', 'fbclid', 'ttclid'];
let memoryClickIds = { gclid: null, fbclid: null, ttclid: null, capturedAt: null };

function withoutClickIds(attr) {
  if (!attr || typeof attr !== 'object') return attr;
  const copy = { ...attr };
  CLICK_ID_FIELDS.forEach((k) => { copy[k] = null; });
  return copy;
}

/** IDs de clique conhecidos nesta página (memória) ou já gravados com aceite. */
export function getClickIds() {
  const stored = hasMarketingConsent() ? (readStoredAttributionRaw() || {}) : {};
  return {
    gclid: memoryClickIds.gclid || stored.gclid || null,
    fbclid: memoryClickIds.fbclid || stored.fbclid || null,
    ttclid: memoryClickIds.ttclid || stored.ttclid || null,
    capturedAt: memoryClickIds.capturedAt || stored.captured_at || null
  };
}

function writeAttribution(attr) {
  const serialized = JSON.stringify(attr);
  window.sessionStorage?.setItem(UTM_SESSION_KEY, serialized);
  if (!window.localStorage?.getItem(UTM_FIRST_TOUCH_KEY)) {
    window.localStorage?.setItem(UTM_FIRST_TOUCH_KEY, serialized);
  }
  window.localStorage?.setItem(UTM_LAST_TOUCH_KEY, serialized);
}

/** Aceitou Marketing: grava os IDs que estavam só na memória. Retirou: apaga os IDs gravados. */
export function syncClickIdsWithConsent() {
  if (typeof window === 'undefined') return;
  try {
    const keys = [
      [window.sessionStorage, UTM_SESSION_KEY],
      [window.localStorage, UTM_FIRST_TOUCH_KEY],
      [window.localStorage, UTM_LAST_TOUCH_KEY]
    ];
    if (hasMarketingConsent()) {
      if (!CLICK_ID_FIELDS.some((k) => memoryClickIds[k])) return;
      keys.forEach(([store, key]) => {
        const raw = store?.getItem(key);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        CLICK_ID_FIELDS.forEach((k) => { if (memoryClickIds[k]) parsed[k] = memoryClickIds[k]; });
        store.setItem(key, JSON.stringify(parsed));
      });
    } else {
      keys.forEach(([store, key]) => {
        const raw = store?.getItem(key);
        if (!raw) return;
        store.setItem(key, JSON.stringify(withoutClickIds(JSON.parse(raw))));
      });
    }
  } catch (_) {}
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener(CONSENT_CHANGED_EVENT, syncClickIdsWithConsent);
}

function sanitizeParam(val, maxLength = 150) {
  if (!val || typeof val !== 'string') return null;
  const clean = val.trim().slice(0, maxLength).replace(/[<>'"]/g, '');
  return clean || null;
}

/**
 * Detecta a origem orgânica a partir do Referrer caso não haja UTMs na URL.
 */
export function detectOrganicSource(referrerStr = '') {
  if (!referrerStr || typeof referrerStr !== 'string') return null;
  const ref = referrerStr.toLowerCase();

  try {
    if (ref.includes('google.')) return { utm_source: 'google', utm_medium: 'organic', utm_campaign: 'seo' };
    if (ref.includes('instagram.') || ref.includes('l.instagram.com')) return { utm_source: 'instagram', utm_medium: 'organic_social', utm_campaign: 'bio_or_post' };
    if (ref.includes('facebook.') || ref.includes('fb.me') || ref.includes('l.facebook.com')) return { utm_source: 'facebook', utm_medium: 'organic_social', utm_campaign: 'post' };
    if (ref.includes('tiktok.')) return { utm_source: 'tiktok', utm_medium: 'organic_social', utm_campaign: 'profile' };
    if (ref.includes('whatsapp') || ref.includes('wa.me')) return { utm_source: 'whatsapp', utm_medium: 'chat', utm_campaign: 'direct_share' };
    if (ref.includes('youtube.') || ref.includes('youtu.be')) return { utm_source: 'youtube', utm_medium: 'video_referral', utm_campaign: 'organic' };
    if (ref.includes('bing.')) return { utm_source: 'bing', utm_medium: 'organic', utm_campaign: 'seo' };

    const parsed = new URL(referrerStr);
    const host = parsed.hostname.replace(/^www\./, '');
    if (host && !host.includes('athenaconsultoria.com.br') && !host.includes('localhost')) {
      return { utm_source: host, utm_medium: 'referral', utm_campaign: 'external_site' };
    }
  } catch (_) {
    // URL parse fallback
  }

  return null;
}

/**
 * Analisa os parâmetros de URL e Referrer e captura os dados de atribuição.
 * Salva na sessão atual e no histórico local.
 *
 * @param {string} [searchString] - window.location.search ou querystring simulada
 * @param {string} [referrerString] - document.referrer ou referrer simulado
 * @returns {object|null} Dados de atribuição capturados ou null se inexistente
 */
export function captureAndStoreUtmParams(searchString = '', referrerString = '') {
  const isBrowser = typeof window !== 'undefined';
  const rawSearch = searchString || (isBrowser ? window.location?.search : '') || '';
  const rawReferrer = referrerString || (isBrowser ? document?.referrer : '') || '';

  let captured = null;

  try {
    const params = new URLSearchParams(rawSearch);
    const utmSource = sanitizeParam(params.get('utm_source'), 100);
    const utmMedium = sanitizeParam(params.get('utm_medium'), 100);
    const utmCampaign = sanitizeParam(params.get('utm_campaign'), 150);
    const utmContent = sanitizeParam(params.get('utm_content'), 150);
    const utmTerm = sanitizeParam(params.get('utm_term'), 150);
    const gclid = sanitizeParam(params.get('gclid'), 150);
    const fbclid = sanitizeParam(params.get('fbclid'), 150);
    const ttclid = sanitizeParam(params.get('ttclid'), 150);

    const hasUtmOrAdId = Boolean(utmSource || utmCampaign || gclid || fbclid || ttclid);

    if (hasUtmOrAdId) {
      let resolvedSource = utmSource;
      let resolvedMedium = utmMedium;

      if (!resolvedSource) {
        if (gclid) {
          resolvedSource = 'google_ads';
          resolvedMedium = resolvedMedium || 'cpc';
        } else if (fbclid) {
          resolvedSource = 'meta_ads';
          resolvedMedium = resolvedMedium || 'cpc';
        } else if (ttclid) {
          resolvedSource = 'tiktok_ads';
          resolvedMedium = resolvedMedium || 'cpc';
        }
      }

      captured = {
        utm_source: resolvedSource || 'direct_or_unknown',
        utm_medium: resolvedMedium || 'none',
        utm_campaign: utmCampaign || (gclid ? 'google_cpc' : fbclid ? 'meta_cpc' : null),
        utm_content: utmContent || null,
        utm_term: utmTerm || null,
        gclid: gclid || null,
        fbclid: fbclid || null,
        ttclid: ttclid || null,
        landing_page: isBrowser ? window.location?.pathname : '/',
        captured_at: Date.now()
      };
    } else if (rawReferrer) {
      const organic = detectOrganicSource(rawReferrer);
      if (organic) {
        captured = {
          ...organic,
          utm_content: null,
          utm_term: null,
          gclid: null,
          fbclid: null,
          ttclid: null,
          landing_page: isBrowser ? window.location?.pathname : '/',
          captured_at: Date.now()
        };
      }
    }
  } catch (_) {
    // Silencia erros de parseamento de query
  }

  if (captured && isBrowser) {
    if (CLICK_ID_FIELDS.some((k) => captured[k])) {
      memoryClickIds = {
        gclid: captured.gclid || null,
        fbclid: captured.fbclid || null,
        ttclid: captured.ttclid || null,
        capturedAt: captured.captured_at
      };
    }
    try {
      writeAttribution(hasMarketingConsent() ? captured : withoutClickIds(captured));
    } catch (_) {
      // Falha de storage
    }
  }

  return captured;
}

/**
 * Recupera os dados de atribuição válidos da sessão ou histórico local.
 * Prioriza sessão ativa; se ausente, utiliza o último toque (se dentro da janela de 30 dias).
 *
 * @returns {object|null}
 */
function readStoredAttributionRaw() {
  if (typeof window === 'undefined') return null;

  try {
    const sessionRaw = window.sessionStorage?.getItem(UTM_SESSION_KEY);
    if (sessionRaw) {
      const parsed = JSON.parse(sessionRaw);
      if (parsed && parsed.utm_source) return parsed;
    }

    const lastTouchRaw = window.localStorage?.getItem(UTM_LAST_TOUCH_KEY);
    if (lastTouchRaw) {
      const parsed = JSON.parse(lastTouchRaw);
      if (parsed && parsed.captured_at) {
        const age = Date.now() - parsed.captured_at;
        if (age <= ATTRIBUTION_TTL_MS) {
          return parsed;
        }
      }
    }
  } catch (_) {
    // Storage read fail
  }

  return null;
}

export function getStoredAttribution() {
  const stored = readStoredAttributionRaw();
  if (!stored) return null;
  const ids = getClickIds();
  return {
    ...(hasMarketingConsent() ? stored : withoutClickIds(stored)),
    ...(ids.gclid ? { gclid: ids.gclid } : {}),
    ...(ids.fbclid ? { fbclid: ids.fbclid } : {}),
    ...(ids.ttclid ? { ttclid: ids.ttclid } : {})
  };
}

/**
 * Formata os dados de atribuição para inclusão no texto de WhatsApp (Cotação Consultiva ou Venda Direta).
 * REGRAS:
 * - Zero emojis
 * - Texto conciso entre colchetes ao final da mensagem
 *
 * Exemplo: "[Origem: google_ads / cpc | Campanha: blackfriday2026]"
 *
 * @param {object|null} [customAttribution]
 * @returns {string} String formatada ou string vazia
 */
export function formatAttributionForWhatsApp(customAttribution = null) {
  const attr = customAttribution || getStoredAttribution();
  if (!attr) return '';
  const src = attr.utm_source || attr.source;
  if (!src) return '';

  const med = attr.utm_medium || attr.medium;
  const camp = attr.utm_campaign || attr.campaign;
  const term = attr.utm_term || attr.term;

  const parts = [];
  const sourceMed = med && med !== 'none'
    ? `${src} / ${med}`
    : src;

  parts.push(`Origem: ${sourceMed}`);

  if (camp) {
    parts.push(`Campanha: ${camp}`);
  }

  if (term) {
    parts.push(`Termo: ${term}`);
  }

  return `\n\n[${parts.join(' | ')}]`;
}

/**
 * Retorna objeto limpo de atribuição para envio no payload de checkout Asaas e APIs do backend.
 *
 * @param {object|null} [customAttribution]
 * @returns {object|null}
 */
export function formatAttributionForApi(customAttribution = null) {
  const attr = customAttribution || getStoredAttribution();
  if (!attr) return null;
  const src = attr.utm_source || attr.source;
  if (!src) return null;

  return {
    source: src,
    medium: attr.utm_medium || attr.medium || null,
    campaign: attr.utm_campaign || attr.campaign || null,
    content: attr.utm_content || attr.content || null,
    term: attr.utm_term || attr.term || null,
    gclid: attr.gclid || null,
    fbclid: attr.fbclid || null,
    landingPage: attr.landing_page || attr.landingPage || null,
    capturedAt: attr.captured_at || attr.capturedAt || Date.now()
  };
}
