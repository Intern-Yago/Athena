// Corrige no Omie o Jogo de Ferramentas CR-V 178 peças Maxx Tools (Sigma 0699940006) para o preço da tabela
// DF 09_11 × 1,10 × 1,40 (ordem do Yago em 22/12/2026). O produto não está no site. Simula sem --apply; faz backup.
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const axios = require('axios');

const APPLY = process.argv.includes('--apply');
const OMIE_ID = 11946179405;
const CODIGO = '0699940006';
const df = require('../data/produtos_df_09_11_calculados.json').find((r) => String(r.codigo).replace(/^0+/, '') === '699940006');
const PRECO = Math.round(df.valor_venda_40 * 1.10 * 100) / 100;
const DIR = path.join(__dirname, '..', 'data', 'vistoria', '2026-12-22');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function omie(call, param) {
  const { data } = await axios.post('https://app.omie.com.br/api/v1/geral/produtos/',
    { call, app_key: process.env.OMIE_APP_KEY, app_secret: process.env.OMIE_APP_SECRET, param: [param] }, { timeout: 60000 });
  if (data && data.faultstring) throw new Error(data.faultstring);
  return data;
}

(async () => {
  const o = await omie('ConsultarProduto', { codigo_produto: OMIE_ID });
  console.log(JSON.stringify({ tabela: { codigo: df.codigo, lista: df.preco_lista, ipi: df.ipi_val, st: df.st_val, preco: PRECO },
    omie: { codigo: o.codigo, descricao: o.descricao, inativo: o.inativo, valor_unitario: o.valor_unitario } }, null, 1));
  if (o.codigo !== CODIGO || o.inativo === 'S') throw new Error('Item do Omie não confere ou está inativo.');
  if (Number(o.valor_unitario) >= PRECO) { console.log('Omie já está igual ou acima da tabela; nada a fazer.'); return; }
  if (!APPLY) { console.log('Simulação: nada gravado.'); return; }
  fs.mkdirSync(DIR, { recursive: true });
  const bfile = path.join(DIR, `backup_omie_preco_${CODIGO}_${Date.now()}.json`);
  fs.writeFileSync(bfile, JSON.stringify(o, null, 1));
  console.log('Backup:', bfile);
  const r = await omie('AlterarProduto', { codigo_produto: OMIE_ID, valor_unitario: PRECO });
  if (String(r.codigo_status) !== '0') throw new Error('Omie recusou: ' + r.descricao_status);
  console.log('Omie:', r.descricao_status);
  await sleep(50000); // o Omie barra consulta repetida logo em seguida
  const depois = await omie('ConsultarProduto', { codigo_produto: OMIE_ID });
  console.log('DEPOIS omie:', depois.valor_unitario);
})().then(() => process.exit(0)).catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
