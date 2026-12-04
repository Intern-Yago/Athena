const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { Pool } = require('../node_modules/pg');

// Carrega .env
const envPath = path.join(__dirname, '../.env');
const env = {};
fs.readFileSync(envPath, 'utf8').split('\n').forEach((line) => {
  const i = line.indexOf('=');
  if (i > 0) env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, '');
});

const OMIE_APP_KEY = env.OMIE_APP_KEY;
const OMIE_APP_SECRET = env.OMIE_APP_SECRET;
const DATABASE_URL = env.DATABASE_URL;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function normCode(s) {
  return String(s || '').trim().toUpperCase().replace(/\s+/g, '');
}

function normText(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

async function omiePost(url, call, paramObj) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          call,
          app_key: OMIE_APP_KEY,
          app_secret: OMIE_APP_SECRET,
          param: [paramObj]
        })
      });
      const data = await resp.json();
      if (data && data.faultstring && /requisi|consum|limite|redun/i.test(data.faultstring)) {
        await sleep(1500 * attempt);
        continue;
      }
      return data;
    } catch (err) {
      if (attempt === 4) throw err;
      await sleep(1000 * attempt);
    }
  }
  return {};
}

async function fetchAllOmieProducts() {
  console.log('1/4 Baixando TODOS os produtos do Omie ao vivo (ListarProdutos)...');
  let pagina = 1;
  let totalPaginas = 1;
  const list = [];
  while (pagina <= totalPaginas) {
    const data = await omiePost('https://app.omie.com.br/api/v1/geral/produtos/', 'ListarProdutos', {
      pagina,
      registros_por_pagina: 500,
      apenas_importado_api: 'N',
      filtrar_apenas_omiepdv: 'N'
    });
    if (!data || !data.produto_servico_cadastro) break;
    totalPaginas = data.total_de_paginas || 1;
    list.push(...data.produto_servico_cadastro);
    pagina++;
    await sleep(120);
  }
  console.log(`   -> ${list.length} produtos carregados do Omie.`);
  return list;
}

async function fetchAllOmieStockCmc() {
  console.log('2/4 Baixando posição de estoque + nCMC real do Omie (ListarPosEstoque)...');
  const today = new Date();
  const dd = String(today.getDate()).padStart(2, '0');
  const mm = String(today.getMonth() + 1).padStart(2, '0');
  const yyyy = today.getFullYear();
  const dDataPosicao = `${dd}/${mm}/${yyyy}`;

  let nPagina = 1;
  let nTotPaginas = 1;
  const cmcByProdId = new Map();
  const cmcByCode = new Map();

  while (nPagina <= nTotPaginas) {
    const data = await omiePost('https://app.omie.com.br/api/v1/estoque/consulta/', 'ListarPosEstoque', {
      nPagina,
      nRegPorPagina: 500,
      dDataPosicao,
      cExibeTodos: 'S'
    });
    const arr = data?.produtos || [];
    if (!arr.length) break;
    nTotPaginas = data.nTotPaginas || 1;
    for (const p of arr) {
      const rec = {
        nCodProd: p.nCodProd,
        cCodigo: String(p.cCodigo || '').trim(),
        nCMC: Number(p.nCMC || 0),
        nSaldo: Number(p.nSaldo || 0),
        nPrecoUnitario: Number(p.nPrecoUnitario || 0)
      };
      if (rec.nCodProd) cmcByProdId.set(String(rec.nCodProd), rec);
      if (rec.cCodigo) cmcByCode.set(normCode(rec.cCodigo), rec);
    }
    nPagina++;
    await sleep(120);
  }
  console.log(`   -> ${cmcByProdId.size} posições de estoque/CMC carregadas do Omie.`);
  return { cmcByProdId, cmcByCode };
}

function loadDeltaTable() {
  const pdfPath = '/home/yago/Documentos/athena/Lista de preços Delta Pro Ferramentas 05.10.26.pdf';
  const map = new Map();
  if (!fs.existsSync(pdfPath)) return map;
  try {
    const text = execSync(`pdftotext "${pdfPath}" -`, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
      // Procura códigos DT-... ou linhas com preço R$
      const codeMatch = lines[i].match(/\b(DT[- ]?[A-Z0-9-]+)\b/i);
      if (codeMatch) {
        const code = normCode(codeMatch[1]);
        const windowTxt = lines.slice(i, i + 6).join(' ');
        const prices = [...windowTxt.matchAll(/R\$\s*([\d.]+,\d{2})/g)].map((m) =>
          parseFloat(m[1].replace(/\./g, '').replace(',', '.'))
        );
        if (prices.length > 0 && !map.has(code)) {
          map.set(code, { code, prices, raw: windowTxt.slice(0, 140) });
        }
      }
    }
  } catch (err) {
    console.warn('Aviso ao ler PDF Delta:', err.message);
  }
  return map;
}

function loadSigmaDfTable() {
  const filePath = path.join(__dirname, '../data/produtos_df_03_08_calculados.json');
  const byCode = new Map();
  const bySgt = new Map();
  if (!fs.existsSync(filePath)) return { byCode, bySgt };

  const items = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  for (const it of items) {
    const code = normCode(it.codigo);
    if (code) byCode.set(code, it);
    const sgtMatch = String(it.descricao_pdf || '').match(/\b(SGT-[A-Z0-9-]+)\b/i);
    if (sgtMatch) {
      const sgtKey = normCode(sgtMatch[1]);
      if (!bySgt.has(sgtKey)) bySgt.set(sgtKey, it);
    }
  }
  return { byCode, bySgt, total: items.length };
}

function loadEaataTable() {
  const filePath = '/home/yago/Documentos/athena-hermes/config/tabela_eaata_out26.json';
  if (!fs.existsSync(filePath)) return [];
  const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  return data.products || [];
}

function matchEaata(prod, eaataProducts) {
  const skuN = normText(prod.sku);
  const nameN = normText(prod.name);
  let best = null;
  let bestScore = 0;
  for (const ep of eaataProducts) {
    const targets = [normText(ep.name), ...(ep.aliases || []).map(normText)].filter(Boolean);
    for (const t of targets) {
      if (t.length < 3) continue;
      if (skuN === t || nameN === t) return ep;
      if (nameN.includes(t) && t.length > bestScore) {
        best = ep;
        bestScore = t.length;
      }
    }
  }
  return best;
}

async function main() {
  const omieList = await fetchAllOmieProducts();
  const { cmcByProdId, cmcByCode } = await fetchAllOmieStockCmc();
  const sigmaTable = loadSigmaDfTable();
  const eaataProducts = loadEaataTable();
  const deltaTable = loadDeltaTable();

  console.log(`   -> Tabelas locais: Sigma DF=${sigmaTable.total || 0} | EAATA=${eaataProducts.length} | Delta=${deltaTable.size}`);

  // Indexar Omie
  const omieById = new Map();
  const omieByCode = new Map();
  for (const p of omieList) {
    if (p.codigo_produto) omieById.set(String(p.codigo_produto), p);
    if (p.codigo) omieByCode.set(normCode(p.codigo), p);
  }

  console.log('3/4 Carregando 100% dos produtos do Site (PostgreSQL)...');
  const pool = new Pool({ connectionString: DATABASE_URL, ssl: { rejectUnauthorized: false } });
  const { rows: siteProducts } = await pool.query(`
    SELECT
      p.id, p.sku, p.name,
      COALESCE(b.name, 'SEM MARCA') AS brand,
      COALESCE(c.name, 'SEM CATEGORIA') AS category,
      COALESCE(p.price, 0)::numeric AS price,
      COALESCE(p.preco_venda, 0)::numeric AS preco_venda,
      p.price_source,
      p.is_price_visible,
      p.omie_codigo_produto,
      p.omie_code,
      p.status
    FROM products p
    LEFT JOIN brands b ON b.id = p.brand_id
    LEFT JOIN categories c ON c.id = p.category_id
    ORDER BY b.name NULLS LAST, c.name NULLS LAST, p.name
  `);
  await pool.end();
  console.log(`   -> ${siteProducts.length} produtos carregados do Site.`);

  // Carregar backup de preços pré-30/11 (produtos_markup_40_update.json) se existir
  const backupPath = path.join(__dirname, 'produtos_markup_40_update.json');
  const backupById = new Map();
  if (fs.existsSync(backupPath)) {
    const bList = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
    for (const b of bList) backupById.set(b.id, b);
  }

  console.log('4/4 Cruzando 100% dos produtos (Site x Omie x CMC x Tabelas)...');
  const results = [];
  const summaryByBrand = {};
  const statusCounts = {};

  for (const sp of siteProducts) {
    const skuNorm = normCode(sp.sku);
    const omieCodeNorm = normCode(sp.omie_code);
    const sitePrice = Number(sp.preco_venda || sp.price || 0);

    // Match Omie
    let omie = null;
    if (sp.omie_codigo_produto && omieById.has(String(sp.omie_codigo_produto))) {
      omie = omieById.get(String(sp.omie_codigo_produto));
    } else if (skuNorm && omieByCode.has(skuNorm)) {
      omie = omieByCode.get(skuNorm);
    } else if (omieCodeNorm && omieByCode.has(omieCodeNorm)) {
      omie = omieByCode.get(omieCodeNorm);
    }

    const omiePrice = omie ? Number(omie.valor_unitario || 0) : null;
    const stockInfo =
      (omie && cmcByProdId.get(String(omie.codigo_produto))) ||
      (skuNorm && cmcByCode.get(skuNorm)) ||
      (omieCodeNorm && cmcByCode.get(omieCodeNorm)) ||
      null;
    const cmc = stockInfo ? stockInfo.nCMC : 0;
    const saldo = stockInfo ? stockInfo.nSaldo : 0;

    // Match Tabela de Fábrica
    let tableSource = '';
    let tableCost = null;
    let tableExpectedSale = null;

    const brandLow = sp.brand.toLowerCase();
    if (brandLow.includes('sigma')) {
      const dfItem =
        (skuNorm && sigmaTable.byCode.get(skuNorm)) ||
        (omieCodeNorm && sigmaTable.byCode.get(omieCodeNorm)) ||
        (skuNorm && sigmaTable.bySgt.get(skuNorm)) ||
        (omie && sigmaTable.byCode.get(normCode(omie.codigo))) ||
        null;
      if (dfItem) {
        tableSource = 'DF_03_08';
        tableCost = Number(dfItem.soma || dfItem.preco_lista || 0);
        tableExpectedSale = Number(dfItem.valor_unitario || 0);
      }
    } else if (brandLow.includes('eaata')) {
      const ep = matchEaata(sp, eaataProducts);
      if (ep && ep.cpf_mei) {
        tableSource = 'EAATA_OUT26';
        tableExpectedSale = Number(ep.cpf_mei.cartao_12x || ep.cpf_mei.a_vista || 0);
      }
    } else if (brandLow.includes('delta')) {
      const di = (skuNorm && deltaTable.get(skuNorm)) || null;
      if (di && di.prices.length) {
        tableSource = 'DELTA_05_10';
        tableCost = di.prices[0];
      }
    }

    const prevBackup = backupById.get(sp.id);
    const issues = [];

    if (sitePrice <= 0) {
      issues.push('ZERADO_NO_SITE');
    }
    if (!omie) {
      issues.push('NAO_ENCONTRADO_NO_OMIE');
    } else if (omiePrice <= 0) {
      issues.push('ZERADO_NO_OMIE');
    }

    // Checa se o site sofreu DUPLO MARKUP ontem (ratio ~1.40 em cima do Omie que já era preço de venda)
    if (sitePrice > 0 && omiePrice > 0) {
      const ratioSiteOmie = sitePrice / omiePrice;
      if (tableExpectedSale && Math.abs(omiePrice - tableExpectedSale) / tableExpectedSale <= 0.05 && ratioSiteOmie >= 1.35 && ratioSiteOmie <= 1.45) {
        issues.push('DUPLO_MARKUP_NO_SITE_ONTEM');
      } else if (Math.abs(sitePrice - omiePrice) / Math.max(sitePrice, omiePrice) > 0.02) {
        if (sp.price_source === 'omie_markup_40' && ratioSiteOmie >= 1.38 && ratioSiteOmie <= 1.42) {
          issues.push('SITE_1_40X_ACIMA_DO_OMIE');
        } else {
          issues.push('SITE_DIFERENTE_DO_OMIE');
        }
      }
    }

    // Checa divergência com tabela oficial (DF 03_08 ou EAATA)
    if (tableExpectedSale && tableExpectedSale > 0) {
      if (sitePrice > 0 && Math.abs(sitePrice - tableExpectedSale) / tableExpectedSale > 0.03) {
        issues.push(`SITE_DIFERENTE_${tableSource}`);
      }
      if (omiePrice && omiePrice > 0 && Math.abs(omiePrice - tableExpectedSale) / tableExpectedSale > 0.03) {
        issues.push(`OMIE_DIFERENTE_${tableSource}`);
      }
    }

    // Checa margem real contra CMC do Omie
    if (cmc > 0) {
      const minSale40 = Number((cmc * 1.4).toFixed(2));
      if (omiePrice !== null && omiePrice > 0 && omiePrice < cmc) {
        issues.push('OMIE_ABAIXO_DO_CMC_PREJUIZO');
      } else if (omiePrice !== null && omiePrice > 0 && omiePrice < cmc * 1.35) {
        issues.push('OMIE_MARGEM_ABAIXO_35PCT');
      }
      if (sitePrice > 0 && sitePrice < cmc) {
        issues.push('SITE_ABAIXO_DO_CMC_PREJUIZO');
      }
    }

    const finalStatus = issues.length === 0 ? 'OK' : issues.join('|');
    const primaryIssue = issues.length === 0 ? 'OK' : issues[0];

    statusCounts[primaryIssue] = (statusCounts[primaryIssue] || 0) + 1;
    if (!summaryByBrand[sp.brand]) {
      summaryByBrand[sp.brand] = {
        total: 0, ok: 0, zerado_site: 0, duplo_markup_ontem: 0,
        site_140x_omie: 0, dif_omie: 0, dif_tabela_site: 0, dif_tabela_omie: 0,
        omie_baixo_cmc: 0, sem_omie: 0
      };
    }
    const sb = summaryByBrand[sp.brand];
    sb.total++;
    if (issues.length === 0) sb.ok++;
    if (issues.includes('ZERADO_NO_SITE')) sb.zerado_site++;
    if (issues.includes('DUPLO_MARKUP_NO_SITE_ONTEM')) sb.duplo_markup_ontem++;
    if (issues.includes('SITE_1_40X_ACIMA_DO_OMIE')) sb.site_140x_omie++;
    if (issues.includes('SITE_DIFERENTE_DO_OMIE')) sb.dif_omie++;
    if (issues.some((x) => x.startsWith('SITE_DIFERENTE_') && x !== 'SITE_DIFERENTE_DO_OMIE')) sb.dif_tabela_site++;
    if (issues.some((x) => x.startsWith('OMIE_DIFERENTE_'))) sb.dif_tabela_omie++;
    if (issues.includes('OMIE_ABAIXO_DO_CMC_PREJUIZO') || issues.includes('OMIE_MARGEM_ABAIXO_35PCT')) sb.omie_baixo_cmc++;
    if (issues.includes('NAO_ENCONTRADO_NO_OMIE')) sb.sem_omie++;

    results.push({
      id: sp.id,
      sku: sp.sku || '',
      name: sp.name,
      brand: sp.brand,
      category: sp.category,
      site_price: sitePrice,
      price_before_30_11: prevBackup ? prevBackup.precoAtual : null,
      price_source: sp.price_source || '',
      is_price_visible: sp.is_price_visible,
      omie_codigo_produto: omie ? omie.codigo_produto : null,
      omie_code: omie ? omie.codigo : '',
      omie_price: omiePrice,
      omie_cmc: cmc,
      omie_saldo: saldo,
      table_source: tableSource,
      table_cost: tableCost,
      table_expected_sale: tableExpectedSale,
      issues: finalStatus
    });
  }

  // Salva CSV e JSON completos (100% dos produtos)
  const outJson = path.join(__dirname, '../data/auditoria_mestra_2026_12_01.json');
  const outCsv = path.join(__dirname, '../data/auditoria_mestra_2026_12_01.csv');

  fs.writeFileSync(outJson, JSON.stringify({ generated_at: new Date().toISOString(), summaryByBrand, statusCounts, total: results.length, items: results }, null, 2));

  const headers = [
    'sku', 'brand', 'category', 'name', 'site_price', 'price_before_30_11',
    'omie_price', 'omie_cmc', 'omie_saldo', 'table_source', 'table_cost',
    'table_expected_sale', 'price_source', 'is_price_visible', 'issues'
  ];
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csvLines = [headers.join(';')];
  for (const r of results) {
    csvLines.push(headers.map((h) => esc(r[h])).join(';'));
  }
  fs.writeFileSync(outCsv, '\uFEFF' + csvLines.join('\n'), 'utf8');

  console.log('\n================ RESUMO GERAL POR MARCA ================');
  console.table(summaryByBrand);

  console.log('\n================ CONTAGEM POR PROBLEMA PRINCIPAL ================');
  console.table(statusCounts);

  console.log('\n================ QUÍMICOS & DESENGRAXANTE (DETALHE COMPLETO) ================');
  const quim = results.filter(
    (r) =>
      /químic|quimic/i.test(r.category) ||
      /desengrax|sgt-mol|sgt-wash|sgt-motor|sgt-duon|sgt-9|sgt-jet|sgt-flash|sgt-back|sgt-ceramiq|sgt-glaze|sgt-hybrid|sgt-clean|sgt-shield|sgt-restore|sgt-check|sgt-lock|sgt-speed|sgt-one|sgt-correct|chemicals/i.test(r.name + ' ' + r.sku)
  );
  quim.forEach((q) => {
    console.log(
      `${q.sku.padEnd(12)} | Site=${String(q.site_price).padStart(7)} | Antes30/11=${String(q.price_before_30_11 ?? '-').padStart(7)} | Omie=${String(q.omie_price ?? '-').padStart(7)} | CMC=${String(q.omie_cmc).padStart(7)} | Saldo=${q.omie_saldo} | ${q.issues} | ${q.name.slice(0, 55)}`
    );
  });

  console.log(`\nArquivos salvos:\n- ${outCsv}\n- ${outJson}`);
}

main().catch((err) => {
  console.error('Erro na auditoria:', err);
  process.exit(1);
});
