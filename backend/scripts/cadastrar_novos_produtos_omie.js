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
  const itemsFile = path.join(__dirname, '../data/produtos_para_incluir_omie.json');
  const items = JSON.parse(fs.readFileSync(itemsFile, 'utf8'));

  console.log(`Iniciando cadastro de ${items.length} novos produtos no Omie...`);

  let createdCount = 0;
  let alreadyExistsCount = 0;
  let errorCount = 0;

  const logFile = path.join(__dirname, '../data/resultado_inclusao_omie.jsonl');
  fs.writeFileSync(logFile, '');

  for (let i = 0; i < items.length; i++) {
    const item = items[i];

    try {
      const payload = {
        codigo_produto_integracao: item.codigo,
        codigo: item.codigo,
        descricao: item.descricao,
        unidade: item.unidade,
        ncm: item.ncm,
        valor_unitario: item.valor_unitario,
        marca: item.marca,
        tipoItem: '99',
        recomendacoes_fiscais: {
          origem_mercadoria: item.origem_mercadoria
        }
      };

      const res = await callOmie('https://app.omie.com.br/api/v1/geral/produtos/', 'IncluirProduto', payload);

      if (res.data && res.data.codigo_status === '0') {
        createdCount++;
        fs.appendFileSync(logFile, JSON.stringify({ item: item.item, codigo: item.codigo, status: 'CREATED', omie_id: res.data.codigo_produto }) + '\n');
        process.stdout.write(`\r[${i + 1}/${items.length}] CRIADO: ${item.codigo} (R$ ${item.valor_unitario})`);
      } else if (res.data && res.data.faultstring && res.data.faultstring.includes('já cadastrado')) {
        alreadyExistsCount++;
        fs.appendFileSync(logFile, JSON.stringify({ item: item.item, codigo: item.codigo, status: 'ALREADY_EXISTS' }) + '\n');
        process.stdout.write(`\r[${i + 1}/${items.length}] JÁ EXISTE: ${item.codigo}`);
      } else {
        errorCount++;
        fs.appendFileSync(logFile, JSON.stringify({ item: item.item, codigo: item.codigo, status: 'ERROR', error: res.data }) + '\n');
        process.stdout.write(`\r[${i + 1}/${items.length}] ERRO: ${item.codigo}`);
      }
    } catch (e) {
      errorCount++;
      fs.appendFileSync(logFile, JSON.stringify({ item: item.item, codigo: item.codigo, status: 'EXCEPTION', error: e.message }) + '\n');
    }

    await sleep(280); // Rate limit seguro da API Omie (máx 3-4 req/s)
  }

  console.log('\n\n========================================');
  console.log('       INCLUSÃO CONCLUÍDA               ');
  console.log('========================================');
  console.log(`Total processados: ${items.length}`);
  console.log(`Cadastrados com sucesso: ${createdCount}`);
  console.log(`Já existiam: ${alreadyExistsCount}`);
  console.log(`Erros: ${errorCount}`);
  console.log('========================================\n');
}

run().catch(console.error);
