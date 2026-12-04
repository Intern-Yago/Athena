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

async function run() {
  const reportPath = path.join(__dirname, '../data/relatorio_atualizacao_df_03_08.json');
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));

  const dfItems = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/produtos_df_03_08_calculados.json'), 'utf8'));
  const dfByItem = new Map(dfItems.map(d => [d.item, d]));

  const failedItems = report.ignored_not_found.filter(x => x.erro);
  console.log(`Processando os ${failedItems.length} itens que falharam anteriormente...`);

  for (const item of failedItems) {
    const itemData = dfByItem.get(item.item);
    const novoPreco = itemData ? itemData.valor_unitario : null;
    const codigoOmie = item.codigo_omie;

    if (!codigoOmie || !novoPreco) {
      console.log(`[Item ${item.item}] Dados incompletos, ignorando.`);
      continue;
    }

    console.log(`\nConsultando ${codigoOmie} (Item ${item.item})...`);
    const consultRes = await callOmie('https://app.omie.com.br/api/v1/geral/produtos/', 'ConsultarProduto', {
      codigo: codigoOmie
    });

    if (!consultRes.data || consultRes.data.faultcode) {
      console.log(`Erro ao consultar ${codigoOmie}:`, consultRes.data ? consultRes.data.faultstring : 'Falha');
      await sleep(1000);
      continue;
    }

    const prod = consultRes.data;

    // Atualiza mantendo estritamente a descrição original existente no Omie
    const alterRes = await callOmie('https://app.omie.com.br/api/v1/geral/produtos/', 'AlterarProduto', {
      codigo_produto: prod.codigo_produto,
      codigo: prod.codigo,
      descricao: prod.descricao, // Mantém a descrição original intacta sem adicionar nada
      valor_unitario: novoPreco
    });

    if (alterRes.data && alterRes.data.codigo_status === '0') {
      console.log(`✅ SUCESSO: ${codigoOmie} atualizado de R$ ${prod.valor_unitario} para R$ ${novoPreco}`);
      // Atualizar no relatório em memória
      report.updated.push({
        item: item.item,
        codigo_pdf: item.codigo_pdf,
        codigo_omie: codigoOmie,
        descricao_antiga: prod.descricao,
        descricao_nova: prod.descricao,
        preco_anterior: prod.valor_unitario,
        novo_preco: novoPreco,
        matchMethod: 'RETRY_PRECO_ONLY'
      });
      // Remover dos ignored
      const idx = report.ignored_not_found.findIndex(x => x.item === item.item);
      if (idx !== -1) report.ignored_not_found.splice(idx, 1);
    } else {
      console.log(`❌ FALHA: ${codigoOmie} -`, alterRes.data ? alterRes.data.faultstring : alterRes.error);
    }

    await sleep(1000); // intervalo seguro para evitar erro 8020
  }

  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log('\nRelatório atualizado salvo!');
}

run().catch(console.error);
