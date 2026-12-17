// Correções de eventos do Meta Pixel (dez/2026):
// - Search: só o termo final de cada digitação, sem repetir termos;
// - PageView: o primeiro evento, disparado antes do pixel carregar, fica na fila e sai no navegador
//   com o mesmo eventID enviado à CAPI (com aceite de Marketing; ver consentimento-cookies.test.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSearchTracker } from '../../src/utils/searchTracking.js';

function fakeTimers() {
  let next = 1;
  const timers = new Map();
  return {
    setTimer: (fn, ms) => { const id = next++; timers.set(id, fn); return id; },
    clearTimer: (id) => timers.delete(id),
    runAll: () => { const fns = [...timers.values()]; timers.clear(); fns.forEach((fn) => fn()); }
  };
}

function tracker() {
  const sent = [];
  const t = fakeTimers();
  const tr = createSearchTracker({ send: (term) => sent.push(term), setTimer: t.setTimer, clearTimer: t.clearTimer });
  return { tr, sent, t };
}

test('Search: pausas durante a mesma digitação geram um único evento, com o termo final', () => {
  const { tr, sent, t } = tracker();
  tr.update('sca');
  tr.update('scann');
  tr.update('scanner');
  t.runAll();
  assert.deepEqual(sent, ['scanner']);
});

test('Search: termo menor que 3 letras não conta', () => {
  const { tr, sent, t } = tracker();
  tr.update('sc');
  t.runAll();
  tr.flush();
  assert.deepEqual(sent, []);
});

test('Search: o mesmo termo (ou um trecho dele) não é enviado de novo', () => {
  const { tr, sent, t } = tracker();
  tr.update('Scanner');
  t.runAll();
  tr.update('');
  tr.update('scanner');
  t.runAll();
  tr.update('scan'); // apagou parte do termo já enviado
  t.runAll();
  assert.deepEqual(sent, ['Scanner']);
});

test('Search: começar um termo diferente envia o anterior e segura o novo', () => {
  const { tr, sent, t } = tracker();
  tr.update('scanner');
  tr.update('elevador');
  assert.deepEqual(sent, ['scanner']);
  t.runAll();
  assert.deepEqual(sent, ['scanner', 'elevador']);
});

test('Search: limpar o campo ou trocar de página envia o termo pendente', () => {
  const { tr, sent } = tracker();
  tr.update('balanceadora');
  tr.update('');
  assert.deepEqual(sent, ['balanceadora']);
  tr.update('desmontadora');
  tr.flush();
  assert.deepEqual(sent, ['balanceadora', 'desmontadora']);
});

test('Search: apagar letra por letra envia o termo mais longo, não o resto', () => {
  const { tr, sent, t } = tracker();
  tr.update('balanceadora');
  tr.update('balancead');
  tr.update('bala');
  tr.update('bal');
  tr.update('ba'); // menos de 3 letras: a digitação terminou
  assert.deepEqual(sent, ['balanceadora']);
  t.runAll();
  assert.deepEqual(sent, ['balanceadora']);
});

test('Search: apagar parte e completar diferente conta as duas buscas', () => {
  const { tr, sent, t } = tracker();
  tr.update('balanceadora');
  tr.update('bal');
  tr.update('balde');
  t.runAll();
  assert.deepEqual(sent, ['balanceadora', 'balde']);
});

function fakeBrowser() {
  const store = new Map();
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  };
  const capiBodies = [];
  const win = {
    location: { pathname: '/', search: '', href: 'https://www.athenaconsultoria.com.br/', hostname: 'www.athenaconsultoria.com.br', origin: 'https://www.athenaconsultoria.com.br' },
    localStorage,
    sessionStorage: localStorage,
    dataLayer: [],
    navigator: { userAgent: 'node-test', sendBeacon: () => true },
    fetch: async (url, opts) => { capiBodies.push(JSON.parse(opts.body)); return { ok: true, json: async () => ({}) }; }
  };
  globalThis.window = win;
  globalThis.document = { title: 'Athena', referrer: '', cookie: '', addEventListener: () => {}, getElementsByTagName: () => [], createElement: () => ({}) };
  globalThis.localStorage = localStorage;
  globalThis.fetch = win.fetch;
  return { win, capiBodies };
}

const MARKETING_OK = JSON.stringify({ necessary: true, analytics: true, marketing: true, version: 2 });

test('PageView antes do pixel carregar fica na fila e sai no navegador com o eventID da CAPI', async () => {
  const { win, capiBodies } = fakeBrowser();
  win.localStorage.setItem('athena_cookie_consent_v2', MARKETING_OK);
  const { trackMetaEvent } = await import(`../../src/utils/metaPixel.js?case=queue`);

  trackMetaEvent('PageView', { descricao: 'Home' });
  assert.equal(win.__ATHENA_FBQ_PENDING__.length, 1);
  assert.equal(capiBodies.length, 0);

  // Simula o index.html: carrega o pixel e esvazia a fila
  const fbqCalls = [];
  win.fbq = (...args) => fbqCalls.push(args);
  win.__ATHENA_MARKETING_LOADED__ = true;
  win.__ATHENA_FLUSH_MARKETING__();

  assert.equal(fbqCalls.length, 1);
  const [method, name, , opts] = fbqCalls[0];
  assert.equal(method, 'track');
  assert.equal(name, 'PageView');
  assert.equal(capiBodies[0].eventName, 'PageView');
  assert.equal(opts.eventID, capiBodies[0].eventId);
});

test('com aceite e o pixel já carregado, o evento vai direto, sem fila', async () => {
  const { win } = fakeBrowser();
  win.localStorage.setItem('athena_cookie_consent_v2', MARKETING_OK);
  const fbqCalls = [];
  win.fbq = (...args) => fbqCalls.push(args);
  win.__ATHENA_MARKETING_LOADED__ = true;
  const { trackMetaEvent } = await import(`../../src/utils/metaPixel.js?case=direct`);
  trackMetaEvent('ViewContent', { content_name: 'Scanner' });
  assert.equal(fbqCalls.length, 1);
  assert.equal(win.__ATHENA_FBQ_PENDING__, undefined);
});
