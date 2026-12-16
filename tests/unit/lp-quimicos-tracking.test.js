// LP /quimicos-df: o clique no WhatsApp (evento Contact) precisa disparar a conversão do Google Ads,
// e o bloqueio de equipe (IP da empresa) precisa continuar impedindo o disparo.
import test from 'node:test';
import assert from 'node:assert/strict';

function fakeBrowser({ blocked = false } = {}) {
  const store = new Map();
  if (blocked) store.set('athena_analytics_blocked_ip', '1');
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  };
  const win = {
    location: { pathname: '/quimicos-df', search: '?gclid=TESTE&utm_source=google', href: 'https://www.athenaconsultoria.com.br/quimicos-df?gclid=TESTE', hostname: 'www.athenaconsultoria.com.br', origin: 'https://www.athenaconsultoria.com.br' },
    localStorage,
    sessionStorage: localStorage,
    dataLayer: [],
    navigator: { userAgent: 'node-test', sendBeacon: () => true },
    fetch: async () => ({ ok: true, json: async () => ({}) })
  };
  globalThis.window = win;
  globalThis.document = { title: 'Químicos Automotivos SGT no DF | Athena', referrer: '', cookie: '', addEventListener: () => {}, getElementsByTagName: () => [], createElement: () => ({}) };
  globalThis.localStorage = localStorage;
  globalThis.fetch = win.fetch;
  return win;
}

const conversions = (win) =>
  win.dataLayer.filter((x) => x && x[0] === 'event' && x[1] === 'conversion' && x[2]?.send_to === 'AW-18529036413/etVPCIqb4b4dEP3QqoNF');

test('clique no WhatsApp da LP de químicos dispara a conversão do Google Ads', async () => {
  const win = fakeBrowser();
  const { trackMetaEvent } = await import(`../../src/utils/metaPixel.js?case=ok`);
  trackMetaEvent('Contact', { content_name: 'WhatsApp LP Quimicos DF - Hero CTA', secao: 'LP Quimicos DF' });
  assert.equal(conversions(win).length, 1);
});

test('navegador da equipe (IP bloqueado) não dispara conversão', async () => {
  const win = fakeBrowser({ blocked: true });
  const { trackMetaEvent } = await import(`../../src/utils/metaPixel.js?case=blocked`);
  trackMetaEvent('Contact', { content_name: 'WhatsApp LP Quimicos DF - Hero CTA', secao: 'LP Quimicos DF' });
  assert.equal(conversions(win).length, 0);
});
