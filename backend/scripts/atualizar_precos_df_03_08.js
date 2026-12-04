const fs = require('fs');
const path = require('path');
const https = require('https');

const envContent = fs.readFileSync(path.join(__dirname, '../.env'), 'utf8');
const env = {};
envContent.split('\n').forEach(line => {
  const [k, ...v] = line.split('=');
  if (k) env[k.trim()] = v.join('=').trim().replace(/^['\"]|['\"]$/g, '');
});

const OMIE_APP_KEY = env.OMIE_APP_KEY;
const OMIE_APP_SECRET = env.OMIE_APP_SECRET;

function callOmie(endpoint, callName, paramObj) {
  return new Promise((resolve) => {
    const payload = JSON.stringify({
      call: callName,
      app_key: OMIE_APP_KEY,
      app_secret: OMIE_APP_SECRET,
      param: [paramObj]
    });

    const req = https.request(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          resolve({ status: res.statusCode, data: json });
        } catch (e) {
          resolve({ status: res.statusCode, error: data });
        }
      });
    });

    req.on('error', (err) => resolve({ status: 500, error: err.message }));
    req.write(payload);
    req.end();
  });
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function normalizeStr(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchAllOmieProducts() {
  console.log('Buscando todos os produtos do Omie via API...');
  let page = 1;
  const pageSize = 50;
  const allProds = [];

  while (true) {
    const res = await callOmie('https://app.omie.com.br/api/v1/geral/produtos/', 'ListarProdutos', {
      pagina: page,
      registros_por_pagina: pageSize,
      apenas_importado_api: 'N',
      filtrar_apenas_omiepdv: 'N'
    });

    if (!res.data || !res.data.produto_servico_cadastro) {
      break;
    }

    allProds.push(...res.data.produto_servico_cadastro);
    process.stdout.write(`\rBaixados ${allProds.length} de ${res.data.total_de_registros}...`);

    if (page >= res.data.total_de_paginas) {
      break;
    }
    page++;
    await sleep(260); // Rate limit
  }

  console.log(`\nDownload concluído: ${allProds.length} produtos carregados.`);
  fs.writeFileSync(path.join(__dirname, '../data/omie_live_products.json'), JSON.stringify(allProds, null, 2));
  return allProds;
}

async function run() {
  const allOmie = await fetchAllOmieProducts();

  // Indexar Omie por código exato
  const omieByCode = new Map();
  for (const p of allOmie) {
    if (p.codigo) {
      omieByCode.set(String(p.codigo).trim().toUpperCase(), p);
    }
  }

  // Carregar lista de produtos do DF
  const dfItems = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/produtos_df_03_08_calculados.json'), 'utf8'));

  console.log(`\nIniciando conferência e atualização de ${dfItems.length} produtos do PDF...`);

  const report = {
    updated: [],
    skipped_same_price: [],
    ignored_not_found: []
  };

  const logFile = path.join(__dirname, '../data/atualizacao_df_03_08_resultado.jsonl');
  fs.writeFileSync(logFile, '');

  for (let i = 0; i < dfItems.length; i++) {
    const item = dfItems[i];
    const sku = String(item.codigo).trim();
    const skuUpper = sku.toUpperCase();
    const novoPreco = item.valor_unitario;
    const descPdfClean = normalizeStr(item.descricao_pdf.replace(/…/g, ''));

    let matchedProd = null;
    let matchMethod = null;

    // 1. Tentar por código SKU exato
    if (omieByCode.has(skuUpper)) {
      matchedProd = omieByCode.get(skuUpper);
      matchMethod = 'CODIGO_EXATO';
    }

    // 2. Tentar achar o SKU contido na descrição
    if (!matchedProd) {
      const candidates = allOmie.filter(p => {
        const desc = normalizeStr(p.descricao);
        return desc.includes(sku.toLowerCase());
      });
      if (candidates.length === 1) {
        matchedProd = candidates[0];
        matchMethod = 'SKU_NA_DESCRICAO';
      }
    }

    // 3. Tentar por similaridade de nome / descrição caso tenha tamanho significativo
    if (!matchedProd && descPdfClean.length >= 10) {
      const candidates = allOmie.filter(p => {
        const descOmie = normalizeStr(p.descricao);
        return descOmie.includes(descPdfClean) || (descPdfClean.length > 15 && descOmie.startsWith(descPdfClean.slice(0, 15)));
      });
      if (candidates.length === 1) {
        matchedProd = candidates[0];
        matchMethod = 'NOME_DESCRICAO';
      }
    }

    // Se não achou de jeito nenhum: IGNORAR (não criar)
    if (!matchedProd) {
      report.ignored_not_found.push({
        item: item.item,
        codigo_pdf: sku,
        descricao_pdf: item.descricao_pdf,
        preco_calculado: novoPreco,
        motivo: 'Não localizado no Omie por código nem descrição'
      });
      fs.appendFileSync(logFile, JSON.stringify({ item: item.item, codigo: sku, status: 'IGNORED_NOT_FOUND' }) + '\n');
      process.stdout.write(`\r[${i + 1}/${dfItems.length}] IGNORADO: SKU ${sku}`);
      continue;
    }

    // Se achou, preparar atualização
    const precoAtual = matchedProd.valor_unitario;

    // Garantir que o código SKU esteja na descrição conforme solicitado
    let novaDescricao = matchedProd.descricao;
    if (!novaDescricao.includes(sku)) {
      novaDescricao = `${novaDescricao} - ${sku}`;
    }

    const precoIgual = Math.abs(precoAtual - novoPreco) < 0.009;
    const descIgual = (novaDescricao === matchedProd.descricao);

    if (precoIgual && descIgual) {
      report.skipped_same_price.push({
        item: item.item,
        codigo_pdf: sku,
        codigo_omie: matchedProd.codigo,
        descricao_omie: matchedProd.descricao,
        preco: precoAtual,
        matchMethod
      });
      fs.appendFileSync(logFile, JSON.stringify({ item: item.item, codigo: sku, status: 'SKIPPED_SAME', precoAtual }) + '\n');
      process.stdout.write(`\r[${i + 1}/${dfItems.length}] INALTERADO: ${matchedProd.codigo} (R$ ${precoAtual})`);
      continue;
    }

    // Executar AlterarProduto na API do Omie
    const alterRes = await callOmie('https://app.omie.com.br/api/v1/geral/produtos/', 'AlterarProduto', {
      codigo_produto: matchedProd.codigo_produto,
      codigo: matchedProd.codigo,
      descricao: novaDescricao,
      valor_unitario: novoPreco
    });

    if (alterRes.data && alterRes.data.codigo_status === '0') {
      report.updated.push({
        item: item.item,
        codigo_pdf: sku,
        codigo_omie: matchedProd.codigo,
        descricao_antiga: matchedProd.descricao,
        descricao_nova: novaDescricao,
        preco_anterior: precoAtual,
        novo_preco: novoPreco,
        matchMethod
      });
      matchedProd.valor_unitario = novoPreco;
      matchedProd.descricao = novaDescricao;

      fs.appendFileSync(logFile, JSON.stringify({ item: item.item, codigo: sku, status: 'UPDATED', de: precoAtual, para: novoPreco, matchMethod }) + '\n');
      process.stdout.write(`\r[${i + 1}/${dfItems.length}] ATUALIZADO: ${matchedProd.codigo} | R$ ${precoAtual} -> R$ ${novoPreco}`);
    } else {
      report.ignored_not_found.push({
        item: item.item,
        codigo_pdf: sku,
        codigo_omie: matchedProd.codigo,
        erro: alterRes.data || alterRes.error
      });
      fs.appendFileSync(logFile, JSON.stringify({ item: item.item, codigo: sku, status: 'ERROR_UPDATE', err: alterRes.data }) + '\n');
      process.stdout.write(`\r[${i + 1}/${dfItems.length}] ERRO AO ATUALIZAR: ${matchedProd.codigo}`);
    }

    await sleep(260); // Rate limit seguro
  }

  // Gravar relatórios finais
  fs.writeFileSync(path.join(__dirname, '../data/relatorio_atualizacao_df_03_08.json'), JSON.stringify(report, null, 2));

  console.log('\n\n========================================');
  console.log('       RELATÓRIO CONSOLIDADO           ');
  console.log('========================================');
  console.log(`Total de produtos no PDF: ${dfItems.length}`);
  console.log(`Atualizados com sucesso: ${report.updated.length}`);
  console.log(`Já estavam com mesmo preço/desc: ${report.skipped_same_price.length}`);
  console.log(`Ignorados / Não localizados: ${report.ignored_not_found.length}`);
  console.log('========================================\n');
}

run().catch(console.error);
