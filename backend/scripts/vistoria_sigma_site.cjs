/**
 * vistoria_sigma_site.cjs — SOMENTE LEITURA. Para cada produto Sigma do site da Athena, localiza a página
 * no site da Sigma (código SGT/MXT → SKU → nome), lê código/fotos/arquivos/vídeo e compara com o nosso cadastro.
 * Retomável: resultados em backend/data/vistoria/<data>/sigma_site.json (pula ids já lidos).
 * Uso: node backend/scripts/vistoria_sigma_site.cjs [--only=id1,id2]
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const fs = require('fs');
const path = require('path');
const { query } = require('../services/db');
const S = require('./sigma_site.cjs');

const DATA = path.resolve(__dirname, '../data');
const OUT = path.join(DATA, 'vistoria', new Date().toISOString().slice(0, 10));
fs.mkdirSync(OUT, { recursive: true });
const FILE = path.join(OUT, 'sigma_site.json');
const res = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE)) : {};
const DF = JSON.parse(fs.readFileSync(path.join(DATA, 'produtos_df_09_11_calculados.json')));
const dfBy = new Map(DF.map((d) => [S.nsku(d.codigo), d]));
const tabela = (code) => { const d = dfBy.get(S.nsku(code)); return d ? +(d.valor_venda_40 * 1.1).toFixed(2) : null; }; // (lista+IPI+ST)×1,10×1,40
const only = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);

(async () => {
  const { rows } = await query(`SELECT id,name,sku,omie_code,status,price,image,images,attachments,video_url FROM products WHERE brand_id='brand_sigmatools' ORDER BY status DESC, name`);
  const todo = rows.filter((p) => (only.length ? only.includes(p.id) : !res[p.id]));
  console.log('produtos Sigma:', rows.length, '| a ler:', todo.length);
  let i = 0, n = 0;
  const save = () => fs.writeFileSync(FILE, JSON.stringify(res, null, 1));
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (i < todo.length) {
      const p = todo[i++];
      const r = { id: p.id, status: p.status, nome: p.name, sku: p.sku, preco: +p.price, fotosAtuais: (p.images || []).length || (p.image ? 1 : 0), arquivosAtuais: (p.attachments || []).length, videoAtual: p.video_url || '' };
      try {
        const l = await S.locate(p);
        r.como = l.how; r.aviso = l.warn || '';
        if (l.hit) {
          const pg = await S.readPage(l.hit.url);
          r.sigmaUrl = l.hit.url; r.sigmaNome = l.hit.name;
          r.sigmaCodigo = (pg && pg.code) || l.hit.sku;
          if (pg) {
            r.ean = pg.ean; r.fotosSigma = pg.images; r.arquivosSigma = pg.files; r.videosSigma = pg.videos;
            const models = S.ownModels(p.name);
            r.arquivosDeOutroModelo = pg.files.filter((f) => { const ms = S.ownModels(decodeURIComponent(f.url.split('/').pop())); return ms.length && models.length && !ms.some((m) => models.includes(m) || models.some((mm) => m.startsWith(mm) || mm.startsWith(m))); }).map((f) => f.url);
          }
          r.skuDiverge = S.nsku(r.sigmaCodigo) !== S.nsku(p.sku);
          r.precoTabela = tabela(r.sigmaCodigo);
          if (r.precoTabela && r.preco > 0 && (r.preco / r.precoTabela > 3 || r.precoTabela / r.preco > 3)) r.aviso += (r.aviso ? '; ' : '') + `preço atual ${r.preco} incompatível com tabela ${r.precoTabela} — nome/identidade pode estar errado`;
        }
      } catch (e) { r.erro = e.message; }
      res[p.id] = r;
      if (++n % 20 === 0) { save(); console.log(n, '/', todo.length); }
    }
  }));
  save();
  const all = Object.values(res);
  const c = {
    lidos: all.length,
    achadosNaSigma: all.filter((r) => r.sigmaUrl).length,
    naoAchados: all.filter((r) => !r.sigmaUrl).length,
    skuDiverge: all.filter((r) => r.skuDiverge).length,
    comArquivoNaSigma: all.filter((r) => (r.arquivosSigma || []).length).length,
    semArquivoNoSiteMasTemNaSigma: all.filter((r) => (r.arquivosSigma || []).length && !r.arquivosAtuais).length,
    comVideoNaSigma: all.filter((r) => (r.videosSigma || []).length).length,
    semVideoNoSiteMasTemNaSigma: all.filter((r) => (r.videosSigma || []).length && !r.videoAtual).length,
    precoIncompativel: all.filter((r) => /incompatível/.test(r.aviso || '')).length,
    arquivoDeOutroModelo: all.filter((r) => (r.arquivosDeOutroModelo || []).length).length,
  };
  console.log(c);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
