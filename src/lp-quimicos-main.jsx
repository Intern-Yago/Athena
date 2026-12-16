// Entrada própria da LP /quimicos-df (quimicos-df.html). Não carrega o app do catálogo:
// sem chamadas de categorias/banners/marcas, sem Turnstile e sem Google Fonts.
// Mantém o que o App fazia para esta rota: captura gclid/utm, PageView e aviso de cookies.
import React from 'react';
import { hydrateRoot, createRoot } from 'react-dom/client';
import QuimicosLpPage from './pages/QuimicosLpPage';
import CookieConsentBanner from './components/CookieConsentBanner';
import { captureAndStoreUtmParams } from './utils/utmTracker';
import { trackMetaEvent, pushGtmEvent } from './utils/metaPixel';
import './lp-quimicos.css';

captureAndStoreUtmParams();

const pageViewPayload = {
  descricao: 'Acessou LP Químicos SGT DF (/quimicos-df)',
  diretorio: '/quimicos-df',
  secao: 'LP Quimicos DF',
  content_name: 'LP Químicos SGT DF',
  pagina_anterior: 'Acesso Direto / Externo',
  url_completa: window.location.href,
  titulo_pagina: document.title
};
trackMetaEvent('PageView', pageViewPayload);
pushGtmEvent('virtual_page_view', { ...pageViewPayload, page_path: '/quimicos-df', page_title: document.title });

const root = document.getElementById('root');
const page = (
  <React.StrictMode>
    <QuimicosLpPage />
  </React.StrictMode>
);
// A build pré-renderiza a página no HTML (scripts/prerender-quimicos-lp.mjs): hidrata se houver marcação
if (root.firstElementChild) hydrateRoot(root, page);
else createRoot(root).render(page);

const goTo = (path) => { window.location.href = `/${path}`; };
createRoot(document.getElementById('lp-cookies')).render(
  <CookieConsentBanner onNavigate={goTo} isLp compact />
);
