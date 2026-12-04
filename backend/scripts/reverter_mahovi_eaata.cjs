const fs = require('fs');
const path = require('path');
const { Pool } = require('./../node_modules/pg');

const envPath = path.join(__dirname, '../.env');
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf-8');
  envContent.split('\n').forEach(line => {
    const match = line.match(/^([^=]+)=(.*)$/);
    if (match) process.env[match[1].trim()] = match[2].trim().replace(/^["']|["']$/g, '');
  });
}

const updateListPath = path.join(__dirname, 'produtos_markup_40_update.json');
const produtosParaAtualizar = JSON.parse(fs.readFileSync(updateListPath, 'utf-8'));

// Filtra estritamente os produtos da Mahovi e da EAATA que foram alterados indevidamente
const restritos = produtosParaAtualizar.filter(p => p.brand === 'Mahovi' || p.brand === 'EAATA Brasil');

console.log(`Revertendo ${restritos.length} produtos de marcas tabeladas/restritas (Mahovi e EAATA)...`);

async function reverter() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false }
  });

  const client = await pool.connect();
  try {
    const values = restritos.map((item, idx) => `($${idx * 3 + 1}::text, $${idx * 3 + 2}::numeric, $${idx * 3 + 3}::text)`).join(', ');
    const params = [];
    restritos.forEach(item => {
      params.push(item.id);
      params.push(item.precoAtual); // Restaura exatamente o valor original que estava no banco antes
      params.push(item.brand === 'Mahovi' ? 'mahovi_tabela' : 'eaata_tabela');
    });

    const query = `
      UPDATE products AS p
      SET 
        preco_venda = v.preco_original,
        price = v.preco_original,
        price_source = v.source,
        updated_at = NOW()
      FROM (VALUES ${values}) AS v(id, preco_original, source)
      WHERE p.id = v.id;
    `;

    await client.query(query, params);
    console.log(`✅ SUCESSO: Todos os ${restritos.length} produtos de Mahovi e EAATA foram REVERTIDOS para seus preços de tabela originais!`);
  } catch (err) {
    console.error('Erro ao reverter:', err);
  } finally {
    client.release();
    await pool.end();
  }
}

reverter();
