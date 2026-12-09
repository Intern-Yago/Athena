/**
 * vistoria_catalogo.cjs — Vistoria SOMENTE LEITURA do catálogo do site.
 * Gera backend/data/vistoria/<data>/*.csv + resumo.json:
 *   duplicados por nome, imagem compartilhada, foto com código de outro produto,
 *   sem imagem / imagem inexistente no R2, motivos dos rascunhos, Sigma/Omie faltando no site.
 * Uso: node backend/scripts/vistoria_catalogo.cjs
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const fs = require('fs');
const path = require('path');
const { S3Client, HeadObjectCommand } = require('@aws-sdk/client-s3');
const { query } = require('../services/db');

const DATA = path.resolve(__dirname, '../data');
const OUT = path.join(DATA, 'vistoria', new Date().toISOString().slice(0, 10));
fs.mkdirSync(OUT, { recursive: true });

const s3 = new S3Client({
  region: 'auto',
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY },
});
const BUCKET = process.env.R2_BUCKET_NAME || 'athena-catalogo';

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/\b(sigma tools|sgt tools|sigma|sgt)\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const nsku = (s) => String(s || '').trim().toUpperCase().replace(/^0+/, '');
// URL exata (o hash do R2 diferencia uploads; nomes base como sigma-1 ou sigma-principal se repetem entre arquivos distintos)
const imgKey = (u) => String(u || '').split('?')[0].replace(/^https?:\/\/[^/]+\//, '');
const csv = (name, header, rows) => fs.writeFileSync(path.join(OUT, name),
  '﻿' + [header, ...rows].map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')).join('\n'));

(async () => {
  const { rows: P } = await query(`SELECT id,name,sku,omie_code,status,image,images,price,price_source,description,brand_id,created_at FROM products`);
  const R = { geradoEm: new Date().toISOString(), total: P.length, porStatus: {} };
  for (const p of P) R.porStatus[p.status] = (R.porStatus[p.status] || 0) + 1;

  const bySku = new Map();
  for (const p of P) for (const k of new Set([nsku(p.sku), nsku(p.omie_code)].filter(Boolean))) (bySku.get(k) || bySku.set(k, []).get(k)).push(p);

  // Duplicados por nome (SKUs diferentes)
  const byName = new Map();
  for (const p of P) { const k = norm(p.name.replace(/[–-]\s*[\w.-]*\d{4,}[\w-]*\s*$/, '')); (byName.get(k) || byName.set(k, []).get(k)).push(p); }
  const dupName = [...byName.values()].filter((a) => a.length > 1 && new Set(a.map((x) => nsku(x.sku))).size > 1);
  csv('1_duplicados_por_nome.csv', ['grupo', 'id', 'nome', 'sku', 'status'], dupName.flatMap((g, i) => g.map((x) => [i + 1, x.id, x.name, x.sku, x.status])));

  // Mesma capa em SKUs diferentes
  const byImg = new Map();
  for (const p of P) if (p.image) { const k = imgKey(p.image); (byImg.get(k) || byImg.set(k, []).get(k)).push(p); }
  const shared = [...byImg.values()].filter((a) => a.length > 1 && new Set(a.map((x) => nsku(x.sku))).size > 1).sort((a, b) => b.length - a.length);
  csv('2_imagem_compartilhada.csv', ['grupo', 'imagem', 'id', 'nome', 'sku', 'status'], shared.flatMap((g, i) => g.map((x) => [i + 1, g[0].image, x.id, x.name, x.sku, x.status])));

  const mismatch = P.filter((p) => { const m = String(p.image || '').match(/sigma-(\d{9,10})-/); return m && /^\d+$/.test(String(p.sku || '').trim()) && nsku(m[1]) !== nsku(p.sku) && nsku(m[1]) !== nsku(p.omie_code); });
  csv('3_foto_de_outro_codigo.csv', ['id', 'nome', 'sku', 'status', 'imagem'], mismatch.map((x) => [x.id, x.name, x.sku, x.status, x.image]));

  // Sem imagem / capa inexistente no R2 (via API do R2, sem limite do r2.dev)
  const broken = [];
  const withImg = P.filter((p) => p.image);
  let i = 0;
  await Promise.all(Array.from({ length: 16 }, async () => {
    while (i < withImg.length) {
      const p = withImg[i++];
      if (!p.image.includes('r2.dev/')) { const r = await fetch(p.image, { method: 'HEAD' }).catch(() => null); if (!r || !r.ok) broken.push(p); continue; }
      try { await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: decodeURIComponent(p.image.split('r2.dev/')[1].split('?')[0]) })); } catch (_) { broken.push(p); }
    }
  }));
  const noImg = P.filter((p) => !p.image);
  csv('4_sem_imagem_ou_quebrada.csv', ['problema', 'id', 'nome', 'status', 'imagem'], [...noImg.map((x) => ['sem imagem', x.id, x.name, x.status, '']), ...broken.map((x) => ['não existe no R2', x.id, x.name, x.status, x.image])]);

  // Rascunhos
  const D = P.filter((p) => p.status === 'draft');
  const grp = (f) => D.reduce((a, p) => { const k = f(p) || '(vazio)'; a[k] = (a[k] || 0) + 1; return a; }, {});
  R.rascunhos = {
    total: D.length,
    nomeCruDoOmie: D.filter((p) => /\s[–-]\s[\w.-]*\d{5,}[\w-]*$/.test(p.name)).length,
    semImagem: D.filter((p) => !p.image).length,
    semPreco: D.filter((p) => !(+p.price > 0)).length,
    porMarca: grp((p) => p.brand_id),
    porMesCriacao: grp((p) => p.created_at && p.created_at.toISOString().slice(0, 7)),
  };

  // Faltando no site
  const have = new Set(P.flatMap((p) => [nsku(p.sku), nsku(p.omie_code)]).filter(Boolean));
  const df = JSON.parse(fs.readFileSync(path.join(DATA, 'produtos_df_09_11_calculados.json')));
  const faltaSigma = df.filter((d) => !have.has(nsku(d.codigo)));
  csv('5_sigma_df_09_11_fora_do_site.csv', ['codigo', 'descricao_lista', 'preco_tabela_x1_40'], faltaSigma.map((d) => [d.codigo, d.descricao_pdf, String(d.valor_venda_40).replace('.', ',')]));
  const omie = JSON.parse(fs.readFileSync(path.join(DATA, 'omie_live_products.json')));
  const faltaOmie = omie.filter((o) => o.inativo !== 'S' && o.bloqueado !== 'S' && !have.has(nsku(o.codigo)));
  csv('6_omie_ativos_fora_do_site.csv', ['codigo', 'descricao'], faltaOmie.map((o) => [o.codigo, o.descricao]));

  Object.assign(R, {
    duplicadosPorNome: { grupos: dupName.length, produtos: dupName.reduce((a, g) => a + g.length, 0) },
    imagemCompartilhada: { grupos: shared.length, produtos: shared.reduce((a, g) => a + g.length, 0), publicados: shared.reduce((a, g) => a + g.filter((x) => x.status === 'published').length, 0) },
    fotoDeOutroCodigo: mismatch.length,
    semImagem: noImg.length,
    capaInexistenteNoR2: broken.length,
    sigmaForaDoSite: faltaSigma.length,
    omieAtivosForaDoSite: faltaOmie.length,
    dataArquivoOmie: fs.statSync(path.join(DATA, 'omie_live_products.json')).mtime,
  });
  fs.writeFileSync(path.join(OUT, 'resumo.json'), JSON.stringify(R, null, 1));
  console.log(JSON.stringify(R, null, 1));
  console.log('\nArquivos em', OUT);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
