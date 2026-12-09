/**
 * sigma_site.cjs — localiza um produto no site da Sigma (por SKU / código SGT / nome) e lê a página:
 * código do produto, EAN, fotos, arquivos (botões Informativo/Manual/Vista Explodida/...) e vídeos.
 */
const UA = { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130 Safari/537.36' };
const API = 'https://www.sigmatools.com.br/site/wp-json/wc/store/products';

const dec = (s) => String(s || '').replace(/&#8211;|&ndash;/g, '–').replace(/&#8212;/g, '—').replace(/&#8243;|&#8221;|&#8220;|&quot;|&Prime;/g, '"')
  .replace(/&#8242;|&#8217;|&#8216;|&#0?39;/g, "'").replace(/&#215;/g, '×').replace(/&amp;/g, '&').replace(/&nbsp;| /g, ' ');
const nsku = (s) => String(s || '').trim().toUpperCase().replace(/^0+/, '');
const STOP = new Set(['sigma', 'tools', 'sgt', 'de', 'da', 'do', 'para', 'com', 'e', 'em', 'a', 'o', 'pecas', 'peca', 'chemicals', 'by', 'tipo', 'p', 'c', 'un']);
const toks = (s) => dec(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/(\d),(\d)/g, '$1.$2')
  .replace(/(\d)\s+(mm|cm|kg|l|ml|v|w|nm|hp|t)\b/g, '$1$2').replace(/[^a-z0-9./]+/g, ' ').split(' ').filter((t) => t && !STOP.has(t) && !/^\d{8,}$/.test(t));
const jac = (a, b) => { const A = new Set(toks(a)), B = new Set(toks(b)); const i = [...A].filter((t) => B.has(t)).length; return i / Math.max(1, new Set([...A, ...B]).size); };
const nums = (s) => [...new Set(toks(s).filter((t) => /\d/.test(t)))].sort().join(',');

const MODEL_RE = /\b((?:SGT|MXT|PWR)-?[A-Z0-9]{2,}(?:-[A-Z0-9]+)*)\b/gi;
const normModel = (m) => m.toUpperCase().replace(/^(SGT|MXT|PWR)-?/, '$1-');
function ownModels(name) {
  const s = dec(name); const out = [];
  for (const m of s.matchAll(MODEL_RE)) {
    const before = s.slice(Math.max(0, m.index - 14), m.index).toLowerCase();
    if (/(para|p\/|linha|serie|série|compat[ií]vel|mod\.?:?)\s*(a\s+)?(linha\s+)?$/.test(before)) continue;
    const mm = normModel(m[1]);
    if (!/\d/.test(mm)) continue; // SGT-TOOLS, SGT-CLEAN... não são modelo numérico
    out.push(mm.replace(/-(110|127|220|380)V$/, ''));
  }
  return [...new Set(out)];
}
const hasModel = (text, model) => new RegExp(`(^|[^A-Z0-9])${model.replace(/-/g, '-?')}($|[^A-Z0-9])`, 'i').test(dec(text));

async function get(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(45000) });
      if (r.status === 429 || r.status >= 500) { await new Promise((s) => setTimeout(s, 3000 * (i + 1))); continue; }
      return r;
    } catch (_) { await new Promise((s) => setTimeout(s, 2000 * (i + 1))); }
  }
  return null;
}
async function apiJson(qs) { const r = await get(`${API}?${qs}`); if (!r || !r.ok) return []; try { return await r.json(); } catch (_) { return []; } }
const slim = (x) => ({ sku: x.sku, name: dec(x.name), url: x.permalink });

/** Localiza a página certa. p = {name, sku, omie_code}. Retorna {hit, how, warn}. */
async function locate(p) {
  const models = ownModels(p.name);
  const codes = [...new Set([p.sku, p.omie_code, ...(dec(p.name).match(/\b\d{9,11}\b/g) || [])].filter((c) => /^\d{6,11}$/.test(String(c || '').trim())))];
  const verify = (x) => models.length ? models.some((m) => hasModel(x.name, m)) : jac(p.name, x.name) >= 0.45 && nums(p.name.replace(/\b\d{8,}\b/g, '')) === nums(x.name);
  let warn = null;
  // 1) código SGT/MXT do modelo (fonte principal: o nome diz o que o produto é)
  for (const m of models) {
    const res = (await apiJson(`per_page=20&search=${encodeURIComponent(m)}`)).filter((x) => hasModel(x.name, m));
    const exact = res.filter((x) => models.every((mm) => hasModel(x.name, mm)));
    const pick = exact.length === 1 ? exact[0] : res.length === 1 ? res[0] : null;
    if (pick) return { hit: slim(pick), how: `modelo ${m}` };
    if (res.length > 1) {
      const bySku = res.find((x) => codes.some((c) => nsku(c) === nsku(x.sku)));
      if (bySku) return { hit: slim(bySku), how: `modelo ${m} + sku` };
      const best = res.map((x) => ({ x, s: jac(p.name, x.name) })).sort((a, b) => b.s - a.s);
      if (best[0].s >= 0.7 && (!best[1] || best[0].s - best[1].s >= 0.1)) return { hit: slim(best[0].x), how: `modelo ${m} + nome` };
      warn = `modelo ${m} ambíguo: ${res.map((x) => x.sku).join(', ')}`;
    }
  }
  // 2) SKU / código numérico
  for (const c of codes) {
    for (const q of [String(c).padStart(10, '0'), String(c)]) {
      const res = await apiJson(`sku=${encodeURIComponent(q)}`);
      if (res.length) {
        if (verify(res[0])) return { hit: slim(res[0]), how: `sku ${q}` };
        warn = (warn ? warn + '; ' : '') + `sku ${q} é "${dec(res[0].name)}" na Sigma`;
        break;
      }
    }
  }
  // 3) nome
  const clean = dec(p.name).replace(/\s*[–-]\s*(SGT TOOLS|Sigma Tools|SGT Chemicals).*$/i, '').replace(/\s*[–-]\s*\d{8,}\s*$/, '');
  const t = toks(clean).filter((x) => x.length > 2 && !/^\d/.test(x));
  for (const q of [t.slice(0, 3).join(' '), t.slice(0, 2).join(' ')]) {
    if (!q) continue;
    const res = await apiJson(`per_page=50&search=${encodeURIComponent(q)}`);
    const sc = res.map((x) => ({ x, s: jac(clean, x.name) })).filter((o) => nums(clean) === nums(o.x.name)).sort((a, b) => b.s - a.s);
    if (sc[0] && sc[0].s >= 0.75 && (!sc[1] || sc[0].s - sc[1].s >= 0.1)) return { hit: slim(sc[0].x), how: `nome ${sc[0].s.toFixed(2)}`, warn };
  }
  return { hit: null, how: null, warn };
}

const FILE_TITLE = { informativo: 'Informativo Técnico', manual: 'Manual de Instruções', 'vista explodida': 'Vista Explodida' };
/** Lê a página do produto. */
async function readPage(url) {
  const r = await get(url);
  if (!r || !r.ok) return null;
  const h = await r.text();
  const txt = (re) => { const m = h.match(re); return m ? dec(m[1]).replace(/<[^>]+>/g, '').trim() : null; };
  const code = txt(/C(?:ó|&oacute;|\\u00f3)digo do produto:\s*(?:<[^>]+>\s*)*([0-9A-Z-]{6,14})/i);
  const ean = txt(/C(?:ó|&oacute;|\\u00f3)digo de barras:\s*(?:<[^>]+>\s*)*(\d{8,14})/i);
  const title = txt(/<h1[^>]*product_title[^>]*>([\s\S]*?)<\/h1>/i);
  const images = [...new Set([...h.matchAll(/data-large_image="([^"]+)"/g)].map((m) => m[1]))];
  const files = [...h.matchAll(/<a class="qbutton sgt-btn" href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((m) => {
    const label = dec(m[2]).trim();
    return { label, title: FILE_TITLE[label.toLowerCase()] || label, url: m[1].replace(/\?v=[^"]*$/, '').replace(/^http:/, 'https:') };
  });
  const videos = [...new Set([...h.matchAll(/(?:youtube\.com\/(?:embed\/|watch\?v=|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/g)].map((m) => m[1]))];
  return { url, title, code, ean, images, files: [...new Map(files.map((f) => [f.url, f])).values()], videos };
}

module.exports = { locate, readPage, ownModels, hasModel, dec, nsku, jac, toks };
