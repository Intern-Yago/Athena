// SEO do catálogo (dez/2026): paginação de categorias e marcas com URL própria (?pagina=N),
// canonical da própria página e ordem "destaque" estável entre visitas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readPageParam, pageHref, seedFromString } from '../../src/utils/listingPage.js';
import { normalizeCanonicalPath } from '../../src/utils/seoManager.js';
import { isPlainLeftClick, routeHref } from '../../src/utils/links.js';

test('pagina: lê ?pagina=N e trata valores inválidos como página 1', () => {
  assert.equal(readPageParam('?pagina=3'), 3);
  assert.equal(readPageParam('?pagina=1'), 1);
  assert.equal(readPageParam('?pagina=0'), 1);
  assert.equal(readPageParam('?pagina=abc'), 1);
  assert.equal(readPageParam(''), 1);
  assert.equal(readPageParam('?utm_source=x&pagina=2'), 2);
});

test('pagina: a página 1 não leva parâmetro; as outras levam ?pagina=N', () => {
  assert.equal(pageHref('/categoria/elevadores', 1), '/categoria/elevadores');
  assert.equal(pageHref('/categoria/elevadores', 4), '/categoria/elevadores?pagina=4');
});

test('canonical: mantém só o ?pagina=N (N > 1) e descarta o resto da query', () => {
  assert.equal(normalizeCanonicalPath('/categoria/elevadores?pagina=2'), '/categoria/elevadores?pagina=2');
  assert.equal(normalizeCanonicalPath('/marca/mahovi?utm_source=x&pagina=3#topo'), '/marca/mahovi?pagina=3');
  assert.equal(normalizeCanonicalPath('/categoria/elevadores?pagina=1'), '/categoria/elevadores');
  assert.equal(normalizeCanonicalPath('/produto/x?gclid=abc'), '/produto/x');
  assert.equal(normalizeCanonicalPath('/categoria/elevadores/'), '/categoria/elevadores');
});

test('ordem destaque: a mesma categoria gera sempre a mesma semente; categorias diferentes, sementes diferentes', () => {
  assert.equal(seedFromString('elevadores'), seedFromString('elevadores'));
  assert.notEqual(seedFromString('elevadores'), seedFromString('scanners'));
  assert.ok(seedFromString('x') >= 0 && seedFromString('x') < 1000000);
});

test('links: clique comum fica na SPA; Ctrl, Cmd, Shift ou botão do meio abrem pelo navegador', () => {
  const base = { defaultPrevented: false, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false };
  assert.equal(isPlainLeftClick(base), true);
  assert.equal(isPlainLeftClick({ ...base, ctrlKey: true }), false);
  assert.equal(isPlainLeftClick({ ...base, metaKey: true }), false);
  assert.equal(isPlainLeftClick({ ...base, shiftKey: true }), false);
  assert.equal(isPlainLeftClick({ ...base, button: 1 }), false);
  assert.equal(routeHref('produto/abc'), '/produto/abc');
  assert.equal(routeHref('/categoria/x'), '/categoria/x');
});

test('links: spaNavigate avisa o App pelo evento athena:navigate, sem barra inicial', async () => {
  const { spaNavigate, SPA_NAVIGATE_EVENT } = await import('../../src/utils/links.js');
  const got = [];
  globalThis.CustomEvent = globalThis.CustomEvent || class { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } };
  globalThis.window = { dispatchEvent: (ev) => { got.push(ev); return true; } };
  spaNavigate('/categoria/elevadores');
  assert.equal(got[0].type, SPA_NAVIGATE_EVENT);
  assert.equal(got[0].detail, 'categoria/elevadores');
  delete globalThis.window;
});
