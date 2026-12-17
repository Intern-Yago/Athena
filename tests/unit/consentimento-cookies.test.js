// Consentimento de cookies (LGPD, dez/2026):
// - chave nova athena_cookie_consent_v2 (a v1 é ignorada);
// - Meta/TikTok/CAPI só com aceite de Marketing; antes da escolha o evento espera na fila;
// - ao aceitar, a fila sai uma vez só, no navegador e na CAPI com o mesmo eventID;
// - recusar descarta a fila; retirar o aceite para os envios e apaga _fbp, _fbc e _ttp;
// - gclid/fbclid/ttclid só vão para o armazenamento depois do aceite;
// - o servidor recusa eventos sem a confirmação de Marketing.
import test from 'node:test';
import assert from 'node:assert/strict';

let caseId = 0;

function fakeBrowser({ search = '' } = {}) {
  const local = new Map();
  const session = new Map();
  const mkStore = (m) => ({
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k)
  });
  const listeners = {};
  const capiBodies = [];
  const fbqCalls = [];
  const ttqCalls = [];
  const gtagCalls = [];
  const cookieWrites = [];
  const win = {
    location: { pathname: '/', search, href: `https://www.athenaconsultoria.com.br/${search}`, hostname: 'www.athenaconsultoria.com.br', origin: 'https://www.athenaconsultoria.com.br' },
    localStorage: mkStore(local),
    sessionStorage: mkStore(session),
    dataLayer: [],
    navigator: { userAgent: 'node-test', sendBeacon: () => true },
    fetch: async (url, opts) => { capiBodies.push(JSON.parse(opts.body)); return { ok: true, json: async () => ({}) }; },
    addEventListener: (name, fn) => { (listeners[name] = listeners[name] || []).push(fn); },
    removeEventListener: () => {},
    dispatchEvent: (ev) => { (listeners[ev.type] || []).forEach((fn) => fn(ev)); return true; },
    gtag: (...args) => gtagCalls.push(args)
  };
  // Simula o index.html: carrega os pixels só com aceite e esvazia a fila
  win.__ATHENA_APPLY_CONSENT__ = () => {
    let c = null;
    try { c = JSON.parse(local.get('athena_cookie_consent_v2') || 'null'); } catch (_) {}
    if (!c || c.marketing !== true) return;
    if (!win.__ATHENA_MARKETING_LOADED__) {
      win.fbq = (...args) => fbqCalls.push(args);
      win.ttq = { page: () => ttqCalls.push(['page']), track: (...a) => ttqCalls.push(['track', ...a]), revokeConsent: () => ttqCalls.push(['revoke']) };
      win.__ATHENA_MARKETING_LOADED__ = true;
    }
    if (typeof win.__ATHENA_FLUSH_MARKETING__ === 'function') win.__ATHENA_FLUSH_MARKETING__();
  };
  globalThis.window = win;
  globalThis.CustomEvent = class { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } };
  globalThis.document = {
    title: 'Athena',
    referrer: '',
    get cookie() { return '_fbp=fb.1.1.123; _fbc=fb.1.1.abc; _ttp=xyz'; },
    set cookie(v) { cookieWrites.push(v); },
    addEventListener: () => {},
    getElementsByTagName: () => [],
    createElement: () => ({})
  };
  globalThis.localStorage = win.localStorage;
  globalThis.fetch = win.fetch;
  return { win, local, session, capiBodies, fbqCalls, ttqCalls, gtagCalls, cookieWrites };
}

async function load() {
  caseId += 1;
  const consent = await import(`../../src/utils/cookieConsent.js?c=${caseId}`);
  const pixel = await import(`../../src/utils/metaPixel.js?c=${caseId}`);
  return { consent, pixel };
}

test('sem escolha: nada sai para Meta, TikTok ou CAPI; o evento espera na fila', async () => {
  const b = fakeBrowser();
  const { pixel } = await load();
  pixel.trackMetaEvent('PageView', { descricao: 'Home' });
  assert.equal(b.capiBodies.length, 0);
  assert.equal(b.fbqCalls.length, 0);
  assert.equal(b.win.__ATHENA_FBQ_PENDING__.length, 1);
});

test('a escolha antiga (v1) é ignorada: continua sem escolha', async () => {
  const b = fakeBrowser();
  b.local.set('athena_cookie_consent_v1', JSON.stringify({ necessary: true, analytics: true, marketing: true }));
  const { consent, pixel } = await load();
  assert.equal(consent.hasMadeChoice(), false);
  pixel.trackMetaEvent('PageView', {});
  assert.equal(b.capiBodies.length, 0);
});

test('aceitar Marketing: a fila sai uma vez só, no navegador e na CAPI com o mesmo eventID, e o TikTok vê a página', async () => {
  const b = fakeBrowser();
  const { consent, pixel } = await load();
  pixel.trackMetaEvent('PageView', { descricao: 'Home' });
  pixel.trackMetaEvent('ViewContent', { content_name: 'Scanner' });

  consent.acceptAll();

  assert.equal(b.fbqCalls.length, 2);
  assert.equal(b.capiBodies.length, 2);
  assert.deepEqual(b.fbqCalls.map((c) => c[1]), ['PageView', 'ViewContent']);
  b.fbqCalls.forEach((call, i) => assert.equal(call[3].eventID, b.capiBodies[i].eventId));
  b.capiBodies.forEach((body) => assert.deepEqual(body.consent, { marketing: true }));
  assert.deepEqual(b.ttqCalls[0], ['page']);
  assert.equal(b.win.__ATHENA_FBQ_PENDING__.length, 0);

  // Esvaziar de novo não reenvia nada
  pixel.flushMarketingQueue();
  b.win.__ATHENA_APPLY_CONSENT__();
  assert.equal(b.capiBodies.length, 2);

  // Depois do aceite, o evento vai direto
  pixel.trackMetaEvent('Contact', { origem_clique: 'teste' });
  assert.equal(b.capiBodies.length, 3);
  assert.equal(b.fbqCalls[2][3].eventID, b.capiBodies[2].eventId);

  // Consent Mode do Google atualizado
  const update = b.gtagCalls.find((c) => c[0] === 'consent' && c[1] === 'update');
  assert.deepEqual(update[2], { ad_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted', analytics_storage: 'granted' });
});

test('recusar: a fila é apagada e nada sai depois', async () => {
  const b = fakeBrowser();
  const { consent, pixel } = await load();
  pixel.trackMetaEvent('PageView', {});
  consent.refuseOptional();
  assert.equal(b.win.__ATHENA_FBQ_PENDING__.length, 0);
  pixel.trackMetaEvent('Contact', {});
  pixel.trackMetaCustom('LeadAssistenciaTecnica', {});
  assert.equal(b.capiBodies.length, 0);
  assert.equal(b.fbqCalls.length, 0);
  assert.equal(b.win.__ATHENA_FBQ_PENDING__.length, 0);
  const update = b.gtagCalls.find((c) => c[0] === 'consent' && c[1] === 'update');
  assert.equal(update[2].ad_storage, 'denied');
  assert.equal(update[2].analytics_storage, 'denied');
});

test('retirar o aceite: para os envios e apaga _fbp, _fbc e _ttp', async () => {
  const b = fakeBrowser();
  const { consent, pixel } = await load();
  consent.acceptAll();
  pixel.trackMetaEvent('PageView', {});
  assert.equal(b.capiBodies.length, 1);

  consent.saveConsent({ functionality: true, analytics: true, marketing: false });

  pixel.trackMetaEvent('Contact', {});
  assert.equal(b.capiBodies.length, 1);
  assert.ok(b.fbqCalls.some((c) => c[0] === 'consent' && c[1] === 'revoke'));
  assert.ok(b.ttqCalls.some((c) => c[0] === 'revoke'));
  for (const name of ['_fbp', '_fbc', '_ttp']) {
    assert.ok(b.cookieWrites.some((w) => w.startsWith(`${name}=;`) && w.includes('domain=.athenaconsultoria.com.br')), name);
  }
});

test('IDs de clique ficam só na memória até o aceite de Marketing', async () => {
  const b = fakeBrowser({ search: '?gclid=G123&fbclid=F456&utm_source=google' });
  const { consent } = await load();
  const utm = await import(`../../src/utils/utmTracker.js?c=${caseId}`);

  utm.captureAndStoreUtmParams('?gclid=G123&fbclid=F456&utm_source=google', '');
  const stored = JSON.parse(b.local.get('athena_utm_last_touch'));
  assert.equal(stored.gclid, null);
  assert.equal(stored.fbclid, null);
  assert.equal(stored.utm_source, 'google');
  assert.equal(JSON.parse(b.session.get('athena_utm_session')).gclid, null);
  // Ainda disponível nesta página
  assert.equal(utm.getClickIds().gclid, 'G123');
  assert.equal(utm.getStoredAttribution().gclid, 'G123');

  consent.acceptAll();
  assert.equal(JSON.parse(b.local.get('athena_utm_last_touch')).gclid, 'G123');
  assert.equal(JSON.parse(b.local.get('athena_utm_last_touch')).fbclid, 'F456');

  // Retirou: some do armazenamento
  consent.saveConsent({ analytics: true, marketing: false });
  assert.equal(JSON.parse(b.local.get('athena_utm_last_touch')).gclid, null);
  assert.equal(JSON.parse(b.local.get('athena_utm_first_touch')).fbclid, null);
});

test('servidor: recusa evento sem a confirmação de Marketing', async () => {
  const { default: router } = await import('../../backend/routes/capiRoutes.js');
  const layer = router.stack.find((l) => l.route && l.route.path === '/capi');
  const handler = layer.route.stack[layer.route.stack.length - 1].handle;
  const call = async (body) => {
    let status = 200; let payload;
    const res = { status(c) { status = c; return this; }, json(p) { payload = p; return this; } };
    await handler({ body, headers: {}, socket: {} }, res);
    return { status, payload };
  };
  assert.equal((await call({ eventName: 'PageView', eventId: 'x' })).status, 403);
  assert.equal((await call({ eventName: 'PageView', eventId: 'x', consent: { marketing: false } })).status, 403);
});
