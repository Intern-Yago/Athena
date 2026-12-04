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
function stripZeros(s) {
  return normCode(s).replace(/^0+/, '');
}

async function omiePost(url, call, paramObj) {
  for (let attempt = 1; attempt <= 5; attempt++) {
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
      if (data && data.faultstring && /requisi|consum|limite|redun|esper/i.test(data.faultstring)) {
        await sleep(2000 * attempt);
        continue;
      }
      return { ok: !data.faultstring, data };
    } catch (err) {
      if (attempt === 5) return { ok: false, data: { faultstring: err.message } };
      await sleep(1500 * attempt);
    }
  }
  return { ok: false, data: { faultstring: 'Max retries exceeded' } };
}

function parseDeltaPdf() {
  const pdfPath = '/home/yago/Documentos/athena/Lista de preços Delta Pro Ferramentas 05.10.26.pdf';
  const txt = execSync(`pdftotext -layout "${pdfPath}" -`, { encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 })
    .replace(/\f/g, '\n');
  const lines = txt.split('\n');
  const byClean = new Map();

  for (let i = 0; i < lines.length; i++) {
    const prices = [...lines[i].matchAll(/R\$\s*([\d.]+,\d{2})/g)].map((m) =>
      parseFloat(m[1].replace(/\./g, '').replace(',', '.'))
    );
    const ipiM = lines[i].match(/(\d+,\d{2})%/);
    if (prices.length >= 2 && ipiM) {
      let code = '';
      for (let d = 0; d <= 2; d++) {
        for (const idx of [i - d, i + d]) {
          if (idx < 0 || idx >= lines.length) continue;
          const left = lines[idx].slice(0, 16).trim();
          // Caso código quebrado em 2 linhas (ex: "MGA-" na linha idx e "01EA" na idx+1)
          if (/^[A-Z]{2,5}-$/.test(left) && idx + 1 < lines.length) {
            const nextLeft = lines[idx + 1].slice(0, 16).trim().split(/\s+/)[0];
            if (/^[A-Z0-9.]+$/.test(nextLeft)) {
              code = left + nextLeft;
              break;
            }
          }
          const cm = left.match(/^([A-Z]{2,5}-[A-Z0-9.]+)(?:\s|$)/);
          if (cm) {
            code = cm[1];
            break;
          }
        }
        if (code) break;
      }
      if (code) {
        const clean = code.replace(/-/g, '').toUpperCase();
        if (!byClean.has(clean)) {
          const pma = prices[0];
          const ipi = parseFloat(ipiM[1].replace(',', '.'));
          const valor_com_ipi = Number((pma * (1 + ipi / 100)).toFixed(4));
          const venda_40 = Number((valor_com_ipi * 1.4).toFixed(2));
          byClean.set(clean, { code, pma, ipi, valor_com_ipi, venda_40 });
        }
      }
    }
  }
  return byClean;
}

// Mapa explícito para os químicos SGT-* sem código numérico cadastrados no site
const CHEMICAL_SKU_MAP = {
  'SGT-MOL': '103000503',      // 5L
  'SGT-WASH': '103000203',     // 5L
  'SGT-9': '103000602',        // 1L / 1,5L Desengraxante Multiuso
  'SGT-DUON': '103000702',     // 1,5L
  'SGT-JET': '107000603',      // 5L
  'SGT-FLASH': '103000102',    // 1,5L
  'SGT-MOTOR': '103000801',    // 500ml
  'SGT-BACK': '107000401',     // 500ml
  'SGT-RESTORE': '107000501',  // 500ml
  'SGT-CHECK': '103000901',    // 500ml
  'SGT-CERAMIQ': '102000201',  // 500ml
  'SGT-LOCK': '107000101',     // 500ml
  'SGT-GLAZE': '107000201',    // 500ml
  'SGT-SHIELD': '107000302',   // 1,5L
  'SGT-CLEAN': '103000402',    // 5L APC Concentrado
  'SGT-HYBRID': '102000101',   // 500ml
  'SGT-SPEED': '101000102',    // 1kg
  'SGT-ONE': '101000201',      // 500g
  'SGT-CORRECT': '101000301'   // 1kg
};

async function run() {
  const pool = new Pool({ connectionString: DATABASE_URL, ssl: { rejectUnauthorized: false } });
  const client = await pool.connect();

  try {
    // =========================================================================
    // FASE 1: REVERTER CIRURGICAMENTE A CAGADA DE ONTEM (30/11) NO SITE
    // =========================================================================
    console.log('=== FASE 1: REVERTENDO OS ITENS ALTERADOS ONTEM (PRESERVANDO MARKUPS MAIORES ANTERIORES) ===');
    const ontemList = JSON.parse(fs.readFileSync(path.join(__dirname, 'produtos_markup_40_update.json'), 'utf8'));
    const toRevert = ontemList.filter(
      (x) => x.brand !== 'Mahovi' && x.brand !== 'EAATA Brasil' && Number(x.precoAtual || 0) > 0
    );

    const batchSize = 250;
    let revertedCount = 0;
    for (let i = 0; i < toRevert.length; i += batchSize) {
      const slice = toRevert.slice(i, i + batchSize);
      const values = slice.map((_, idx) => `($${idx * 2 + 1}::text, $${idx * 2 + 2}::numeric)`).join(', ');
      const params = [];
      slice.forEach((it) => {
        params.push(it.id);
        params.push(Number(it.precoAtual));
      });
      await client.query(
        `UPDATE products AS p
         SET price = v.old_price,
             preco_venda = v.old_price,
             price_source = 'restaurado_pre_30_11',
             updated_at = NOW()
         FROM (VALUES ${values}) AS v(id, old_price)
         WHERE p.id = v.id`,
        params
      );
      revertedCount += slice.length;
    }
    console.log(`✅ FASE 1 CONCLUÍDA: ${revertedCount} produtos restaurados exatamente ao preço pré-30/11 no Site!`);

    // =========================================================================
    // CARREGAR TABELAS OFICIAIS (SIGMA DF 09_11 + DELTA PRO 05.10.26)
    // =========================================================================
    const dfItems = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/produtos_df_09_11_calculados.json'), 'utf8'));
    const dfByNorm = new Map();
    const dfBySgtPrefix = new Map();
    for (const it of dfItems) {
      dfByNorm.set(stripZeros(it.codigo), it);
      const m = String(it.descricao_pdf || '').match(/^(SGT-[A-Z0-9-]+)\s*-/i);
      if (m) {
        const k = normCode(m[1]);
        if (!dfBySgtPrefix.has(k)) dfBySgtPrefix.set(k, it);
      }
    }

    const deltaMap = parseDeltaPdf();
    console.log(`Tabelas carregadas -> Sigma DF 09_11: ${dfItems.length} itens | Delta 05.10.26: ${deltaMap.size} itens`);

    function matchSigmaItem(sku, omieCode) {
      const sNorm = normCode(sku);
      const oNorm = normCode(omieCode);
      if (sNorm && CHEMICAL_SKU_MAP[sNorm]) {
        const hit = dfByNorm.get(stripZeros(CHEMICAL_SKU_MAP[sNorm]));
        if (hit) return hit;
      }
      if (sNorm && dfByNorm.has(stripZeros(sNorm))) return dfByNorm.get(stripZeros(sNorm));
      if (oNorm && dfByNorm.has(stripZeros(oNorm))) return dfByNorm.get(stripZeros(oNorm));
      if (sNorm && dfBySgtPrefix.has(sNorm)) return dfBySgtPrefix.get(sNorm);
      if (oNorm && dfBySgtPrefix.has(oNorm)) return dfBySgtPrefix.get(oNorm);
      return null;
    }

    function matchDeltaItem(sku) {
      const clean = normCode(sku).replace(/^DT-/, '').replace(/-/g, '');
      return deltaMap.get(clean) || null;
    }

    // =========================================================================
    // FASE 2: ATUALIZAR SITE (SIGMA DF 09_11 + QUÍMICOS + DELTA 05.10.26)
    // Regra de ouro: NUNCA derruba preço se o preço atual já for maior (markup personalizado)!
    // =========================================================================
    console.log('\n=== FASE 2: APLICANDO DF 09_11 (SIGMA + QUÍMICOS) E DELTA 05.10.26 NO SITE ===');
    const { rows: siteProducts } = await client.query(`
      SELECT p.id, p.sku, p.omie_code, p.name, COALESCE(b.name, '') AS brand,
             COALESCE(p.preco_venda, p.price, 0)::numeric AS cur_price
      FROM products p
      LEFT JOIN brands b ON b.id = p.brand_id
    `);

    const siteUpdates = [];
    let sigmaSitePreservedHigher = 0;
    let deltaSitePreservedHigher = 0;

    for (const sp of siteProducts) {
      const brandLow = sp.brand.toLowerCase();
      if (brandLow.includes('mahovi') || brandLow.includes('eaata')) continue;

      const cur = Number(sp.cur_price || 0);

      // 2A. Delta Ferramentas
      if (brandLow.includes('delta')) {
        const dItem = matchDeltaItem(sp.sku);
        if (dItem) {
          if (cur < dItem.venda_40 - 0.05) {
            siteUpdates.push({
              id: sp.id, sku: sp.sku, brand: sp.brand, name: sp.name,
              old_price: cur, new_price: dItem.venda_40, source: 'delta_05_10_pma_40'
            });
          } else if (cur > dItem.venda_40 + 0.05) {
            deltaSitePreservedHigher++;
          }
        }
        continue;
      }

      // 2B. Sigma Tools (e itens Sigma que eventualmente estejam sob marca Athena com código da DF 09_11)
      const sItem = matchSigmaItem(sp.sku, sp.omie_code);
      if (sItem) {
        if (cur < sItem.valor_venda_40 - 0.05) {
          siteUpdates.push({
            id: sp.id, sku: sp.sku, brand: sp.brand, name: sp.name,
            old_price: cur, new_price: sItem.valor_venda_40, source: 'sigma_df_09_11'
          });
        } else if (cur > sItem.valor_venda_40 + 0.05) {
          sigmaSitePreservedHigher++;
        }
      }
    }

    for (let i = 0; i < siteUpdates.length; i += batchSize) {
      const slice = siteUpdates.slice(i, i + batchSize);
      const values = slice
        .map((_, idx) => `($${idx * 3 + 1}::text, $${idx * 3 + 2}::numeric, $${idx * 3 + 3}::text)`)
        .join(', ');
      const params = [];
      slice.forEach((u) => {
        params.push(u.id, u.new_price, u.source);
      });
      await client.query(
        `UPDATE products AS p
         SET price = v.new_price,
             preco_venda = v.new_price,
             price_source = v.src,
             updated_at = NOW()
         FROM (VALUES ${values}) AS v(id, new_price, src)
         WHERE p.id = v.id`,
        params
      );
    }

    // Atualiza catalog_version para invalidar cache
    try {
      await client.query(`
        INSERT INTO site_settings (key, value, updated_at)
        VALUES ('catalog_version', NOW()::text, NOW())
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();
      `);
    } catch (_) {}

    const sigmaSiteUpdated = siteUpdates.filter((u) => u.source === 'sigma_df_09_11').length;
    const deltaSiteUpdated = siteUpdates.filter((u) => u.source === 'delta_05_10_pma_40').length;
    console.log(`✅ FASE 2 (SITE) CONCLUÍDA:`);
    console.log(`   - Sigma + Químicos atualizados no Site: ${sigmaSiteUpdated} (preservados com markup maior: ${sigmaSitePreservedHigher})`);
    console.log(`   - Delta atualizados no Site: ${deltaSiteUpdated} (preservados com markup maior: ${deltaSitePreservedHigher})`);

    // =========================================================================
    // FASE 3: ATUALIZAR OMIE AO VIVO (SIGMA DF 09_11 + QUÍMICOS + DELTA 05.10.26)
    // =========================================================================
    console.log('\n=== FASE 3: BAIXANDO OMIE AO VIVO E ATUALIZANDO SIGMA + QUÍMICOS + DELTA ===');
    let pagina = 1;
    let totalPaginas = 1;
    const omieAll = [];
    while (pagina <= totalPaginas) {
      const res = await omiePost('https://app.omie.com.br/api/v1/geral/produtos/', 'ListarProdutos', {
        pagina, registros_por_pagina: 500, apenas_importado_api: 'N', filtrar_apenas_omiepdv: 'N'
      });
      if (!res.ok || !res.data?.produto_servico_cadastro) break;
      totalPaginas = res.data.total_de_paginas || 1;
      omieAll.push(...res.data.produto_servico_cadastro);
      pagina++;
      await sleep(120);
    }
    console.log(`   -> ${omieAll.length} produtos carregados do Omie.`);

    const omiePlan = [];
    let omiePreservedHigher = 0;

    for (const op of omieAll) {
      if (op.inativo === 'S') continue;
      const marcaLow = String(op.marca || '').toLowerCase();
      if (marcaLow.includes('mahovi') || marcaLow.includes('eaata')) continue;
      const code = normCode(op.codigo);
      if (/^(MAH|WAL|EAATA|SCANNER|ATUAL|LICEN)/i.test(code)) continue;

      const cur = Number(op.valor_unitario || 0);
      let target = null;
      let source = '';

      if (marcaLow.includes('delta') || code.startsWith('DT-')) {
        const dItem = matchDeltaItem(code);
        if (dItem) {
          target = dItem.venda_40;
          source = 'delta_05_10_pma_40';
        }
      }

      if (target === null) {
        const sItem = matchSigmaItem(code, '');
        if (sItem) {
          target = sItem.valor_venda_40;
          source = 'sigma_df_09_11';
        }
      }

      if (target !== null) {
        if (cur < target - 0.05) {
          omiePlan.push({
            codigo_produto: op.codigo_produto,
            codigo: op.codigo,
            descricao: op.descricao,
            old_price: cur,
            new_price: target,
            source
          });
        } else if (cur > target + 0.05) {
          omiePreservedHigher++;
        }
      }
    }

    console.log(`   -> ${omiePlan.length} produtos para atualizar no Omie (${omiePreservedHigher} preservados com markup maior).`);

    const logFile = path.join(__dirname, '../data/correcao_mestra_omie_2026_12_01.jsonl');
    fs.writeFileSync(logFile, '');

    let omieOk = 0;
    let omieErr = 0;
    for (let i = 0; i < omiePlan.length; i++) {
      const item = omiePlan[i];
      const res = await omiePost('https://app.omie.com.br/api/v1/geral/produtos/', 'AlterarProduto', {
        codigo_produto: item.codigo_produto,
        valor_unitario: item.new_price
      });
      if (res.ok) {
        omieOk++;
      } else {
        omieErr++;
      }
      fs.appendFileSync(logFile, JSON.stringify({ ...item, ok: res.ok, err: res.ok ? null : res.data?.faultstring }) + '\n');
      if ((i + 1) % 50 === 0 || i === omiePlan.length - 1) {
        console.log(`   Progresso Omie: ${i + 1}/${omiePlan.length} (OK=${omieOk}, ERRO=${omieErr})`);
      }
      await sleep(220);
    }

    // Salva relatório resumo
    const summaryPath = path.join(__dirname, '../data/correcao_mestra_resumo_2026_12_01.json');
    fs.writeFileSync(
      summaryPath,
      JSON.stringify(
        {
          executed_at: new Date().toISOString(),
          phase1_site_reverted: revertedCount,
          phase2_site_sigma_updated: sigmaSiteUpdated,
          phase2_site_delta_updated: deltaSiteUpdated,
          phase2_site_preserved_higher: sigmaSitePreservedHigher + deltaSitePreservedHigher,
          phase3_omie_planned: omiePlan.length,
          phase3_omie_ok: omieOk,
          phase3_omie_err: omieErr,
          phase3_omie_preserved_higher: omiePreservedHigher,
          site_updates_sample: siteUpdates.slice(0, 30),
          omie_chemicals_updated: omiePlan.filter((x) => /^0?10[1-7]/.test(String(x.codigo)))
        },
        null,
        2
      )
    );

    console.log('\n================ CONCLUÍDO COM SUCESSO ================');
    console.log(`Resumo salvo em: ${summaryPath}`);
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch((err) => {
  console.error('Erro fatal:', err);
  process.exit(1);
});
