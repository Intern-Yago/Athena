/**
 * metaPixel.js
 *
 * Central Unificada de Telemetria Comercial & Conversão (Meta Pixel + Google Analytics 4 / GTM).
 *
 * Funcionalidades:
 * 1. Filtro Automático de Equipe (Staff Block):
 *    - Bloqueia o envio de métricas quando o usuário logado faz parte da equipe interna
 *      (roles: 'admin', 'vendedor', 'editor', 'staff', 'gerente', 'operador', 'logistica')
 *      ou quando está navegando dentro de '/admin'.
 *    - Mantém o rastreamento 100% ATIVO para Clientes logados (role: 'cliente' / 'customer')
 *      e visitantes anônimos.
 * 2. Enriquecimento Descritivo Automático (Rich Context):
 *    - Anexa automaticamente em TODOS os eventos os campos `descricao`, `diretorio`, `secao`,
 *      `url_completa`, `pagina_anterior` e `titulo_pagina` para facilitar a leitura humana no
 *      Gerenciador de Eventos da Meta e no Google Analytics 4.
 * 3. Disparo Sincronizado (Navegador + CAPI):
 *    - Envia eventos padrão e personalizados para o Dataset do Meta Pixel (`fbq`),
 *      para a API de Conversões Server-Side (`/api/analytics/capi` com desduplicação `eventID`)
 *      e para a camada de dados do Google Tag Manager / GA4 (`window.dataLayer`).
 */

import { hasMarketingConsent, hasRefusedMarketing, CONSENT_CHANGED_EVENT } from './cookieConsent.js';
import { getClickIds } from './utmTracker.js';

export const META_PIXEL_ID = '2181846082544846';
export const META_PIXEL_IDS = ['2181846082544846'];
export const TIKTOK_PIXEL_ID = 'DBCEG2JC77UASCMGEM1G';
export const GA4_MEASUREMENT_ID = 'G-8LBCQ5SBNR';
export const GOOGLE_ADS_ID = 'AW-18529036413';
export const GOOGLE_ADS_CONVERSION_SEND_TO = 'AW-18529036413/etVPCIqb4b4dEP3QqoNF';

let lastCommercialTrackAt = 0;
let lastGoogleAdsConversionAt = 0;

/**
 * Dispara a conversão oficial do Google Ads (`AW-18529036413/etVPCIqb4b4dEP3QqoNF`)
 * garantindo o carregamento imediato do `gtag.js`, uso de `transport_type: 'beacon'`
 * (para sobreviver à navegação imediata pro WhatsApp) e desduplicação de 2 segundos
 * (evitando contagem dupla quando um mesmo clique dispara Lead + Contact).
 */
export function trackGoogleAdsConversion(extraParams = {}) {
  if (isStaffAnalyticsBlocked()) return;
  if (typeof window === 'undefined') return;

  const now = Date.now();
  if (now - lastGoogleAdsConversionAt < 2000) return;
  lastGoogleAdsConversionAt = now;

  try {
    if (typeof window.__ATHENA_LOAD_GTAG__ === 'function') {
      window.__ATHENA_LOAD_GTAG__();
    }
    window.dataLayer = window.dataLayer || [];
    if (typeof window.gtag !== 'function') {
      window.gtag = function () { window.dataLayer.push(arguments); };
      window.gtag('js', new Date());
      window.gtag('config', GOOGLE_ADS_ID);
    }

    window.gtag('event', 'conversion', {
      send_to: GOOGLE_ADS_CONVERSION_SEND_TO,
      transport_type: 'beacon',
      ...extraParams
    });
  } catch (err) {
    console.warn('[Google Ads Conversion Warning]:', err.message);
  }
}

const STAFF_ROLES = new Set([
  'admin',
  'administrador',
  'vendedor',
  'editor',
  'staff',
  'gerente',
  'operador',
  'logistica'
]);

export const DEFAULT_IGNORED_IPS = ['189.6.7.14'];

/**
 * Verifica se a sessão atual pertence a um membro da equipe interna (Admin / Funcionário)
 * ou a um endereço IP bloqueado nas análises (ex: 189.6.7.14).
 * Clientes logados ('cliente' / 'customer') de IPs externos retornam `false` e continuam sendo rastreados normalmente.
 *
 * @returns {boolean} `true` se o rastreamento deve ser bloqueado (Staff ou IP ignorado), `false` caso contrário.
 */
export function isStaffAnalyticsBlocked() {
  if (typeof window === 'undefined') return true;

  try {
    if (window.location?.pathname?.startsWith('/admin')) {
      return true;
    }

    if (window.localStorage?.getItem('athena_analytics_blocked_ip') === '1') {
      return true;
    }

    const clientIp = (window.localStorage?.getItem('athena_client_ip') || '').trim();
    if (clientIp) {
      if (DEFAULT_IGNORED_IPS.includes(clientIp)) {
        return true;
      }
      const rawCustomIps = window.localStorage?.getItem('athena_ignored_ips_list');
      if (rawCustomIps) {
        try {
          const parsedIps = JSON.parse(rawCustomIps);
          if (Array.isArray(parsedIps) && parsedIps.includes(clientIp)) {
            return true;
          }
        } catch (_) {}
      }
    }

    const raw = window.localStorage?.getItem('athena_user');
    if (!raw) return false;

    const user = JSON.parse(raw);
    if (!user || !user.role) return false;

    const role = String(user.role).toLowerCase().trim();
    // Clientes reais da loja nunca são bloqueados (exceto se o IP estiver na lista de ignorados acima)
    if (role === 'cliente' || role === 'customer' || role === 'user') {
      return false;
    }

    return STAFF_ROLES.has(role);
  } catch (_) {
    return false;
  }
}

/**
 * Identifica a seção amigável e o diretório exato da URL atual.
 */
export function getCurrentPageContext() {
  if (typeof window === 'undefined') {
    return {
      diretorio: '/catalogo',
      secao: 'Catálogo Principal',
      url_completa: 'https://www.athenaconsultoria.com.br/',
      titulo_pagina: 'Athena Soluções Automotivas'
    };
  }

  const rawPath = window.location?.pathname || '/';
  const search = window.location?.search || '';
  const hash = window.location?.hash ? window.location.hash.replace(/^#\/?/, '') : '';
  const cleanRoute = (rawPath && rawPath !== '/' ? rawPath.replace(/^\//, '') : hash) || 'catalogo';
  const diretorio = `/${cleanRoute}${search}`;

  let secao = 'Catálogo Principal';
  if (cleanRoute.startsWith('produto/') || cleanRoute.startsWith('product:')) {
    secao = 'Página de Produto';
  } else if (cleanRoute.startsWith('categoria/') || cleanRoute.startsWith('category:')) {
    secao = 'Página de Categoria';
  } else if (cleanRoute.startsWith('marca/') || cleanRoute.startsWith('brand:')) {
    secao = 'Página de Marca';
  } else if (cleanRoute === 'categorias' || cleanRoute === 'categories') {
    secao = 'Índice de Categorias';
  } else if (cleanRoute === 'marcas' || cleanRoute === 'brands') {
    secao = 'Índice de Marcas';
  } else if (cleanRoute === 'sobre' || cleanRoute === 'about' || cleanRoute === 'quem-somos') {
    secao = 'Institucional / Sobre a Athena';
  } else if (cleanRoute === 'minha-conta' || cleanRoute === 'account' || cleanRoute === 'pedidos') {
    secao = 'Área do Cliente';
  } else if (cleanRoute === 'login' || cleanRoute === 'cadastro') {
    secao = 'Autenticação de Cliente';
  }

  return {
    diretorio,
    secao,
    url_completa: window.location?.href || `https://www.athenaconsultoria.com.br${diretorio}`,
    titulo_pagina: (typeof document !== 'undefined' && document.title) ? document.title : 'Athena Soluções Automotivas'
  };
}

/**
 * Constrói automaticamente uma descrição humana clara em português para qualquer evento,
 * caso uma descrição customizada não tenha sido fornecida.
 */
function buildDefaultEventDescription(eventName, params = {}, pageCtx) {
  if (params.descricao) return params.descricao;

  const contentIds = Array.isArray(params.content_ids) ? params.content_ids : [];
  const code = contentIds[0] || params.sku || params.product_id || '';
  const name = params.content_name || params.product_name || params.category_name || params.brand_name || '';
  const brand = params.brand_name ? ` | Marca: ${params.brand_name}` : '';
  const category = params.content_category ? ` | Cat: ${params.content_category}` : '';
  const cepInfo = params.shipping_cep
    ? ` | CEP: ${params.shipping_cep}${params.shipping_location ? ` (${params.shipping_location})` : ''}`
    : '';
  const carrierInfo = params.shipping_carrier ? ` | Frete: ${params.shipping_carrier}` : '';

  switch (eventName) {
    case 'PageView':
      return `Navegou para ${pageCtx.secao}${name ? `: ${name}` : ''} (${pageCtx.diretorio})`;
    case 'ViewContent':
      return `Abriu ficha do equipamento: ${name}${code ? ` [${code}]` : ''}${brand}${category} (${pageCtx.diretorio})`;
    case 'AddToCart':
      return `Adicionou à lista/carrinho (${params.quantity || 1} un): ${name}${code ? ` [${code}]` : ''}${brand}${category}`;
    case 'Search':
      return `Pesquisou no catálogo por "${params.search_string || ''}"${params.results_count != null ? ` (${params.results_count} resultados)` : ''}`;
    case 'ViewCategory':
      return `Explorou a categoria: ${params.category_name || code}${params.products_count != null ? ` (${params.products_count} equipamentos)` : ''} (${pageCtx.diretorio})`;
    case 'ViewBrand':
      return `Explorou a marca: ${params.brand_name || code}${params.products_count != null ? ` (${params.products_count} equipamentos)` : ''} (${pageCtx.diretorio})`;
    case 'CalculateShipping':
    case 'FindLocation':
      return `Calculou frete p/ CEP ${params.shipping_cep || params.postal_code || ''}${params.shipping_location ? ` (${params.shipping_location})` : ''} no item: ${name || 'Carrinho'}${carrierInfo}`;
    case 'InitiateCheckout':
      return `Iniciou fechamento/cotação do carrinho (${params.num_items || 1} itens)${cepInfo}${carrierInfo}`;
    case 'Lead':
      return `Gerou Lead de Orçamento (${params.lead_source || 'WhatsApp'}): ${name}${code ? ` [${code}]` : ''}${cepInfo}${carrierInfo}`;
    case 'Contact':
      return `Clicou para atendimento no WhatsApp: ${name}${code ? ` [${code}]` : ''}${cepInfo}${carrierInfo}`;
    case 'CompareProduct':
      return `Adicionou equipamento ao comparador técnico: ${name}${code ? ` [${code}]` : ''}`;
    default:
      return `${eventName}${name ? `: ${name}` : ''} (${pageCtx.diretorio})`;
  }
}

/**
 * Enriquece os parâmetros do evento com descrição legível, diretório, seção e URL completa.
 */
export function enrichEventParams(eventName, params = {}) {
  const pageCtx = getCurrentPageContext();
  const descricao = buildDefaultEventDescription(eventName, params, pageCtx);

  return {
    descricao,
    diretorio: params.diretorio || params.page_path || pageCtx.diretorio,
    secao: params.secao || params.page_section || pageCtx.secao,
    url_completa: params.url_completa || params.page_url || pageCtx.url_completa,
    ...params
  };
}

/**
 * Envia um evento estruturado para o Google Tag Manager / GA4 (`window.dataLayer`).
 *
 * @param {string} gaEventName - Nome do evento GA4 (snake_case)
 * @param {Object} params - Parâmetros do evento
 */
export function pushGtmEvent(gaEventName, params = {}) {
  if (isStaffAnalyticsBlocked()) return;

  try {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({
      event: gaEventName,
      ...params
    });

    const gtagFn = typeof window.gtag === 'function'
      ? window.gtag
      : function () { window.dataLayer.push(arguments); };

    gtagFn('event', gaEventName, {
      send_to: GA4_MEASUREMENT_ID,
      ...params
    });
  } catch (err) {
    console.warn('[GA4/GTM Warning]:', err.message);
  }
}

/**
 * Converte parâmetros do Meta Pixel para o formato padrão E-Commerce do GA4.
 */
function mapMetaToGa4Event(eventName, params = {}) {
  const contentIds = Array.isArray(params.content_ids) ? params.content_ids : [];
  const primaryId = contentIds[0] || params.product_id || '';
  const itemName = params.content_name || params.product_name || '';
  const itemCategory = params.content_category || '';
  const value = Number(params.value || 0);
  const currency = params.currency || 'BRL';

  const items = Array.isArray(params.contents) && params.contents.length > 0
    ? params.contents.map(c => ({
        item_id: String(c.id || primaryId),
        item_name: c.name || itemName,
        price: Number(c.item_price || value || 0),
        quantity: Number(c.quantity || 1)
      }))
    : (primaryId || itemName
        ? [{
            item_id: String(primaryId),
            item_name: String(itemName),
            item_category: String(itemCategory),
            item_brand: String(params.brand_name || ''),
            price: value,
            quantity: Number(params.quantity || params.num_items || 1)
          }]
        : []);

  const commonContext = {
    descricao: params.descricao || '',
    diretorio: params.diretorio || '',
    secao: params.secao || '',
    pagina_anterior: params.pagina_anterior || '',
    url_completa: params.url_completa || ''
  };

  switch (eventName) {
    case 'ViewContent':
      return {
        gaName: 'view_item',
        gaParams: {
          ...commonContext,
          currency,
          value,
          content_name: itemName,
          content_id: primaryId,
          content_category: itemCategory,
          brand_name: params.brand_name || '',
          modalidade_venda: params.modalidade_venda || '',
          items
        }
      };
    case 'AddToCart':
      return {
        gaName: 'add_to_cart',
        gaParams: {
          ...commonContext,
          currency,
          value,
          content_name: itemName,
          content_id: primaryId,
          content_category: itemCategory,
          brand_name: params.brand_name || '',
          variant_name: params.variant_name || '',
          modalidade_venda: params.modalidade_venda || '',
          quantity: Number(params.quantity || 1),
          items
        }
      };
    case 'InitiateCheckout':
      return {
        gaName: 'begin_checkout',
        gaParams: {
          ...commonContext,
          currency,
          value,
          num_items: params.num_items || items.length,
          itens_orcamento: params.itens_orcamento || '',
          shipping_cep: params.shipping_cep || '',
          shipping_location: params.shipping_location || '',
          shipping_carrier: params.shipping_carrier || '',
          items
        }
      };
    case 'Search':
      return {
        gaName: 'search',
        gaParams: {
          ...commonContext,
          search_term: params.search_string || params.search_term || '',
          results_count: params.results_count ?? null,
          sample_results: params.sample_results || ''
        }
      };
    case 'Lead':
      return {
        gaName: 'generate_lead',
        gaParams: {
          ...commonContext,
          currency,
          value,
          lead_source: params.lead_source || 'whatsapp_quote',
          content_name: itemName,
          content_id: primaryId,
          brand_name: params.brand_name || '',
          shipping_cep: params.shipping_cep || '',
          shipping_location: params.shipping_location || '',
          shipping_carrier: params.shipping_carrier || '',
          shipping_price: params.shipping_price ?? null,
          items
        }
      };
    case 'Contact':
      return {
        gaName: 'whatsapp_contact',
        gaParams: {
          ...commonContext,
          content_name: itemName,
          content_id: primaryId,
          content_category: itemCategory,
          brand_name: params.brand_name || '',
          origem_clique: params.origem_clique || '',
          value,
          currency,
          shipping_cep: params.shipping_cep || '',
          shipping_location: params.shipping_location || '',
          shipping_carrier: params.shipping_carrier || ''
        }
      };
    case 'FindLocation':
      return {
        gaName: 'find_location',
        gaParams: {
          ...commonContext,
          content_name: itemName,
          content_id: primaryId,
          shipping_cep: params.shipping_cep || params.postal_code || '',
          shipping_location: params.shipping_location || '',
          shipping_carrier: params.shipping_carrier || '',
          shipping_price: params.shipping_price ?? null
        }
      };
    default:
      return null;
  }
}

/**
 * Lê um cookie específico do navegador (usado para _fbp e _fbc da Meta CAPI).
 */
function getCookieValue(cookieName) {
  if (typeof document === 'undefined' || !document.cookie) return '';
  const match = document.cookie.match(new RegExp(`(^| )${cookieName}=([^;]+)`));
  return match ? decodeURIComponent(match[2]) : '';
}

/**
 * Envia o evento em segundo plano para a API de Conversões (CAPI) no servidor Node.js,
 * utilizando o mesmo `eventId` para desduplicação automática na Meta.
 */
function sendServerCapiEvent(eventName, eventId, params = {}) {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;

  try {
    let customerData = {};
    const rawUser = window.localStorage?.getItem('athena_user');
    if (rawUser) {
      const parsed = JSON.parse(rawUser);
      if (parsed && (parsed.role === 'cliente' || parsed.role === 'customer')) {
        customerData = {
          email: parsed.email || undefined,
          phone: parsed.phone || undefined,
          userId: parsed.id || undefined
        };
      }
    }

    const apiBase = (window.location && window.location.origin)
      ? `${window.location.origin}/api`
      : 'https://athena-backend-hu1m.onrender.com/api';

    const urlParams = new URLSearchParams(window.location?.search || '');
    const clickIds = getClickIds();
    const ttclid = urlParams.get('ttclid') || clickIds.ttclid || getCookieValue('ttclid') || '';
    // _fbc só existe se o pixel viu o fbclid na URL; numa SPA a pessoa pode já ter mudado de página
    const fbc = getCookieValue('_fbc') || (clickIds.fbclid ? `fb.1.${clickIds.capturedAt || Date.now()}.${clickIds.fbclid}` : '');

    fetch(`${apiBase}/analytics/capi`, {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventName,
        eventId,
        eventSourceUrl: params.url_completa || window.location?.href || 'https://www.athenaconsultoria.com.br/',
        customData: params,
        userData: customerData,
        fbp: getCookieValue('_fbp'),
        fbc,
        ttp: getCookieValue('_ttp'),
        ttclid,
        // O servidor recusa eventos sem esta confirmação (LGPD: marketing só com aceite)
        consent: { marketing: true }
      })
    }).catch(() => {});
  } catch (_) {}
}

/**
 * Dispara o evento correspondente no TikTok Pixel (`window.ttq` — ID: DBCEG2JC77UASCMGEM1G), caso esteja ativo.
 */
function dispatchTikTokEvent(eventName, enriched = {}, eventId = '') {
  if (typeof window === 'undefined' || !window.ttq) return;

  try {
    // E-mail e telefone de cliente logado vão só pelo servidor (capiRoutes.js), já com hash SHA-256.

    if (eventName === 'PageView') {
      if (typeof window.ttq.page === 'function') {
        window.ttq.page();
      }
      return;
    }

    if (typeof window.ttq.track !== 'function') return;

    const contentIds = Array.isArray(enriched.content_ids) ? enriched.content_ids : [];
    const primaryId = String(contentIds[0] || enriched.product_id || enriched.sku || enriched.category_id || enriched.brand_id || 'athena_catalog');
    const primaryName = String(enriched.content_name || enriched.product_name || enriched.category_name || enriched.brand_name || 'Catálogo Athena');
    let ttqEventName = eventName;
    if (eventName === 'Lead') {
      ttqEventName = 'SubmitForm';
    } else if (eventName === 'Purchase') {
      ttqEventName = 'CompletePayment';
    }
    const itemValue = Number(enriched.value || enriched.shipping_price || 1.00);
    const qty = Number(enriched.quantity || enriched.num_items || 1);

    const ttqPayload = {
      ...enriched,
      content_id: primaryId,
      content_name: primaryName,
      content_type: enriched.content_type || 'product',
      currency: enriched.currency || 'BRL',
      value: itemValue,
      description: enriched.descricao || primaryName,
      ...(eventName === 'Search' ? { query: enriched.search_string || '' } : {}),
      contents: [
        {
          content_id: primaryId,
          content_type: enriched.content_type || 'product',
          content_name: primaryName,
          content_category: enriched.content_category || enriched.secao || 'Equipamentos Automotivos',
          brand: enriched.brand_name || 'Athena',
          price: itemValue,
          quantity: qty
        }
      ]
    };

    window.ttq.track(ttqEventName, ttqPayload, eventId ? { event_id: eventId } : undefined);
  } catch (err) {
    console.warn('[TikTok Pixel Warning]:', err.message);
  }
}

const MARKETING_QUEUE_LIMIT = 50;

function marketingScriptsReady() {
  return typeof window !== 'undefined' && window.__ATHENA_MARKETING_LOADED__ === true && typeof window.fbq === 'function';
}

/** Envia um evento já montado para Meta (navegador + CAPI) e TikTok. */
function sendMarketingEvent({ method, eventName, params, eventId }) {
  try {
    window.fbq(method, eventName, params, { eventID: eventId });
  } catch (err) {
    console.warn('[Meta Pixel Warning]:', err.message);
  }
  dispatchTikTokEvent(eventName, params, eventId);
  sendServerCapiEvent(eventName, eventId, params);
}

/**
 * Meta e TikTok só recebem eventos com o aceite de Marketing (cookieConsent.js).
 * - Sem escolha ainda, ou com aceite mas pixels ainda carregando: o evento espera na fila
 *   `window.__ATHENA_FBQ_PENDING__` e sai depois, uma vez só, pelo navegador e pela CAPI com o mesmo eventID.
 * - Se a pessoa recusou: o evento é descartado.
 */
function dispatchMarketing(record) {
  if (typeof window === 'undefined') return;
  if (hasRefusedMarketing()) return;
  if (hasMarketingConsent() && marketingScriptsReady()) {
    sendMarketingEvent(record);
    return;
  }
  window.__ATHENA_FBQ_PENDING__ = window.__ATHENA_FBQ_PENDING__ || [];
  if (window.__ATHENA_FBQ_PENDING__.length < MARKETING_QUEUE_LIMIT) {
    window.__ATHENA_FBQ_PENDING__.push(record);
  }
}

/** Esvazia a fila: envia tudo se houver aceite e os pixels já carregaram; apaga se a pessoa recusou. */
export function flushMarketingQueue() {
  if (typeof window === 'undefined') return;
  if (!hasMarketingConsent()) {
    if (hasRefusedMarketing()) window.__ATHENA_FBQ_PENDING__ = [];
    return;
  }
  if (!marketingScriptsReady()) return;
  const pending = Array.isArray(window.__ATHENA_FBQ_PENDING__) ? window.__ATHENA_FBQ_PENDING__ : [];
  window.__ATHENA_FBQ_PENDING__ = [];
  pending.forEach(sendMarketingEvent);
}

if (typeof window !== 'undefined') {
  // O index.html chama isto logo depois de carregar os pixels
  window.__ATHENA_FLUSH_MARKETING__ = flushMarketingQueue;
  if (typeof window.addEventListener === 'function') {
    window.addEventListener(CONSENT_CHANGED_EVENT, flushMarketingQueue);
  }
}

/**
 * Dispara um Evento Padrão (Standard Event) no Conjunto de Dados do Meta Pixel
 * (via Browser + CAPI Server-Side com desduplicação), no TikTok Pixel e espelha automaticamente no GA4/GTM.
 * Ignora automaticamente caso o usuário logado seja Staff/Admin.
 *
 * @param {string} eventName - Ex: 'PageView', 'ViewContent', 'AddToCart', 'Search', 'InitiateCheckout', 'Lead', 'Contact', 'FindLocation'
 * @param {Object} params - Parâmetros de contexto (content_ids, content_name, value, currency, etc.)
 */
export function trackMetaEvent(eventName, params = {}) {
  if (isStaffAnalyticsBlocked()) return;

  const enriched = enrichEventParams(eventName, params);
  const eventId = `evt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  // Meta (navegador + CAPI, mesmo eventID) e TikTok: só com aceite de Marketing
  dispatchMarketing({ method: 'track', eventName, params: enriched, eventId });

  // Para PageView, o App.jsx já gerencia o push dedicado de virtual_page_view com path/title
  if (eventName !== 'PageView') {
    const mapped = mapMetaToGa4Event(eventName, enriched);
    if (mapped) {
      pushGtmEvent(mapped.gaName, mapped.gaParams);
    }
  }

  // Google Ads Conversion tracking para eventos comerciais (Lead / Contact / WhatsApp)
  if (eventName === 'Contact' || eventName === 'Lead' || eventName === 'WhatsApp') {
    lastCommercialTrackAt = Date.now();
    trackGoogleAdsConversion({
      ...(Number(enriched.value) > 0 ? { value: Number(enriched.value), currency: enriched.currency || 'BRL' } : {})
    });
  }
}

/**
 * Dispara um Evento Personalizado (Custom Event) no Conjunto de Dados do Meta Pixel
 * (`fbq('trackCustom', ...)` + CAPI Server-Side), no TikTok Pixel e espelha no Google Tag Manager / GA4 (`window.dataLayer`).
 * Ignora automaticamente caso o usuário logado seja Staff/Admin.
 *
 * @param {string} eventName - Ex: 'CalculateShipping', 'ViewCategory', 'ViewBrand', 'CompareProduct'
 * @param {Object} params - Dados ricos da ação
 */
export function trackMetaCustom(eventName, params = {}) {
  if (isStaffAnalyticsBlocked()) return;

  const enriched = enrichEventParams(eventName, params);
  const eventId = `evt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  // Meta (navegador + CAPI, mesmo eventID) e TikTok: só com aceite de Marketing
  dispatchMarketing({ method: 'trackCustom', eventName, params: enriched, eventId });

  const gaSnakeName = String(eventName)
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase();

  pushGtmEvent(gaSnakeName, enriched);
}

/**
 * Listener global delegado de segurança para qualquer link `wa.me` / `api.whatsapp.com`
 * no site (ex: páginas institucionais, FAQ, blog, modais) que não tenha `onClick` explícito.
 * Executa na fase de bubble e respeita a janela de 1,5s para não duplicar eventos já disparados.
 */
function installGlobalWhatsAppTracking() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__ATHENA_WA_LISTENER_INSTALLED__) return;
  window.__ATHENA_WA_LISTENER_INSTALLED__ = true;

  document.addEventListener('click', (event) => {
    try {
      if (isStaffAnalyticsBlocked()) return;
      const target = event.target;
      if (!target || typeof target.closest !== 'function') return;

      const anchor = target.closest('a[href]');
      if (!anchor) return;

      const href = String(anchor.getAttribute('href') || '');
      if (!/(wa\.me|api\.whatsapp\.com)\//i.test(href)) return;

      // Se um handler específico do componente já rastreou este clique, evita duplicidade
      if (Date.now() - lastCommercialTrackAt < 1500) return;

      const label = (anchor.getAttribute('aria-label') || anchor.textContent || 'WhatsApp Direto')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80);

      trackMetaEvent('Contact', {
        content_name: label || 'WhatsApp Direto',
        origem_clique: anchor.getAttribute('data-wa-origin') || 'Link WhatsApp Global'
      });
    } catch (_) {}
  }, false);
}

installGlobalWhatsAppTracking();
