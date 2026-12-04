const fs = require('fs');
const path = require('path');
const { Pool } = require('./../node_modules/pg');

const envPath = path.join(__dirname, '../.env');
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf-8');
  envContent.split('\n').forEach(line => {
    const match = line.match(/^([^=]+)=(.*)$/);
    if (match) {
      process.env[match[1].trim()] = match[2].trim().replace(/^["']|["']$/g, '');
    }
  });
}

const OMIE_APP_KEY = process.env.OMIE_APP_KEY;
const OMIE_APP_SECRET = process.env.OMIE_APP_SECRET;
const DATABASE_URL = process.env.DATABASE_URL;

async function fetchOmieProducts() {
  console.log('🔄 Consultando produtos no Omie...');
  let pagina = 1;
  let totalPaginas = 1;
  const produtosOmie = new Map();

  while (pagina <= totalPaginas) {
    const payload = {
      call: 'ListarProdutos',
      app_key: OMIE_APP_KEY,
      app_secret: OMIE_APP_SECRET,
      param: [{
        pagina: pagina,
        registros_por_pagina: 500,
        apenas_importado_api: 'N',
        filtrar_apenas_omiepdv: 'N'
      }]
    };

    try {
      const resp = await fetch('https://app.omie.com.br/api/v1/geral/produtos/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await resp.json();
      if (!data.produto_servico_cadastro) {
        break;
      }
      totalPaginas = data.total_de_paginas || 1;
      
      for (const p of data.produto_servico_cadastro) {
        const item = {
          codigo_produto: p.codigo_produto,
          codigo: (p.codigo || '').trim(),
          descricao: p.descricao,
          valor_unitario: Number(p.valor_unitario || 0),
          inativo: p.inativo === 'S'
        };
        produtosOmie.set(`ID_${p.codigo_produto}`, item);
        if (item.codigo) {
          produtosOmie.set(`SKU_${item.codigo.toUpperCase()}`, item);
        }
      }
      pagina++;
      await new Promise(r => setTimeout(r, 60));
    } catch (err) {
      console.error(`Erro ao buscar página ${pagina}:`, err.message);
      break;
    }
  }

  return produtosOmie;
}

async function run() {
  const produtosOmie = await fetchOmieProducts();
  console.log(`Total de registros indexados do Omie: ${produtosOmie.size}`);

  const pool = new Pool({
    connectionString: DATABASE_URL,
    ssl: { rejectUnauthorized: false }
  });

  const client = await pool.connect();
  try {
    const res = await client.query(`
      SELECT p.id, p.sku, p.name, b.name as brand_name, p.preco_venda, p.price, p.omie_codigo_produto, p.omie_code, p.price_source
      FROM products p
      LEFT JOIN brands b ON b.id = p.brand_id
      ORDER BY b.name, p.name
    `);

    console.log(`\nAuditoria no banco: ${res.rows.length} produtos encontrados.`);

    let semOmie = 0;
    let semCustoNoOmie = 0;
    let precoZeroNoBanco = 0;
    let precoIgualCusto = 0; // ratio ~ 1.00
    let precoComMarkup40 = 0; // ratio ~ 1.40
    let outrosRatios = 0;

    const produtosParaAtualizar = [];

    for (const prod of res.rows) {
      const sku = (prod.sku || '').trim().toUpperCase();
      const omieId = prod.omie_codigo_produto;
      const omieCode = (prod.omie_code || '').trim().toUpperCase();

      let omieProd = null;
      if (omieId && produtosOmie.has(`ID_${omieId}`)) {
        omieProd = produtosOmie.get(`ID_${omieId}`);
      } else if (sku && produtosOmie.has(`SKU_${sku}`)) {
        omieProd = produtosOmie.get(`SKU_${sku}`);
      } else if (omieCode && produtosOmie.has(`SKU_${omieCode}`)) {
        omieProd = produtosOmie.get(`SKU_${omieCode}`);
      }

      const precoAtual = Number(prod.preco_venda || prod.price || 0);

      if (!omieProd) {
        semOmie++;
        continue;
      }

      const custo = omieProd.valor_unitario;
      if (!custo || custo <= 0) {
        semCustoNoOmie++;
        continue;
      }

      const precoCalculado40 = Number((custo * 1.40).toFixed(2));

      if (precoAtual <= 0) {
        precoZeroNoBanco++;
        produtosParaAtualizar.push({
          id: prod.id,
          sku: prod.sku,
          brand: prod.brand_name || 'Sem Marca',
          name: prod.name,
          precoAtual: 0,
          custo: custo,
          precoNovo: precoCalculado40,
          motivo: 'PRECO_ZERADO'
        });
      } else {
        const ratio = precoAtual / custo;
        if (ratio >= 0.98 && ratio <= 1.05) {
          precoIgualCusto++;
          produtosParaAtualizar.push({
            id: prod.id,
            sku: prod.sku,
            brand: prod.brand_name || 'Sem Marca',
            name: prod.name,
            precoAtual: precoAtual,
            custo: custo,
            precoNovo: precoCalculado40,
            motivo: 'SEM_MARKUP_CUSTO_PURO'
          });
        } else if (ratio >= 1.38 && ratio <= 1.42) {
          precoComMarkup40++;
        } else {
          outrosRatios++;
          produtosParaAtualizar.push({
            id: prod.id,
            sku: prod.sku,
            brand: prod.brand_name || 'Sem Marca',
            name: prod.name,
            precoAtual: precoAtual,
            custo: custo,
            precoNovo: precoCalculado40,
            ratioAtual: ratio.toFixed(2),
            motivo: `RATIO_${ratio.toFixed(2)}`
          });
        }
      }
    }

    console.log('\n--- RESUMO DA AUDITORIA ---');
    console.log(`- Preço zerado no banco com custo no Omie: ${precoZeroNoBanco}`);
    console.log(`- Preço = CUSTO puro (sem markup, ratio ~ 1.0): ${precoIgualCusto}`);
    console.log(`- Preço JÁ com markup de 40% (ratio ~ 1.40): ${precoComMarkup40}`);
    console.log(`- Preço com outro ratio (diferente de 1.40): ${outrosRatios}`);
    console.log(`- Produtos com custo 0 no Omie: ${semCustoNoOmie}`);
    console.log(`- Produtos não localizados no Omie: ${semOmie}`);
    console.log(`\nTotal que pode ser atualizado para markup 40%: ${produtosParaAtualizar.length}`);

    const contagemPorMarca = {};
    for (const p of produtosParaAtualizar) {
      contagemPorMarca[p.brand] = (contagemPorMarca[p.brand] || 0) + 1;
    }
    console.log('\nBreakdown de produtos a atualizar por marca:');
    console.table(contagemPorMarca);

    const amostraCustoPuro = produtosParaAtualizar.filter(p => p.motivo === 'SEM_MARKUP_CUSTO_PURO').slice(0, 5);
    console.log('\nAmostra SEM MARKUP (Custo puro -> Preço Venda com +40%):', JSON.stringify(amostraCustoPuro, null, 2));

    const amostraZerados = produtosParaAtualizar.filter(p => p.motivo === 'PRECO_ZERADO').slice(0, 5);
    console.log('\nAmostra PREÇO ZERADO (Custo Omie -> Preço Venda com +40%):', JSON.stringify(amostraZerados, null, 2));

    fs.writeFileSync(path.join(__dirname, 'produtos_markup_40_update.json'), JSON.stringify(produtosParaAtualizar, null, 2));
    console.log('\nSalvo em backend/scripts/produtos_markup_40_update.json com sucesso!');
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch(console.error);
