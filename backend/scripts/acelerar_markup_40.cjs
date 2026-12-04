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

async function batchUpdate() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false }
  });

  const client = await pool.connect();
  try {
    console.log(`Aplicando em batch para ${produtosParaAtualizar.length} produtos...`);
    const batchSize = 250;
    let total = 0;

    for (let i = 0; i < produtosParaAtualizar.length; i += batchSize) {
      const slice = produtosParaAtualizar.slice(i, i + batchSize);
      
      // Monta query UPDATE ... FROM (VALUES ...)
      const values = slice.map((item, idx) => `($${idx * 2 + 1}::text, $${idx * 2 + 2}::numeric)`).join(', ');
      const params = [];
      slice.forEach(item => {
        params.push(item.id);
        params.push(item.precoNovo);
      });

      const query = `
        UPDATE products AS p
        SET 
          preco_venda = v.preco_novo,
          price = v.preco_novo,
          price_source = 'omie_markup_40',
          updated_at = NOW()
        FROM (VALUES ${values}) AS v(id, preco_novo)
        WHERE p.id = v.id;
      `;

      await client.query(query, params);
      total += slice.length;
      console.log(`Progresso batch: ${total}/${produtosParaAtualizar.length} atualizados`);
    }

    // Invalida cache de versão do catálogo se existir a tabela de settings ou catalog_version
    try {
      await client.query(`
        INSERT INTO site_settings (key, value, updated_at)
        VALUES ('catalog_version', NOW()::text, NOW())
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW();
      `);
      console.log('✓ catalog_version atualizada com sucesso.');
    } catch (e) {
      console.log('Info: site_settings:', e.message);
    }

    console.log(`\n🎉 SUCESSO! Todos os ${total} produtos tiveram markup de 40% aplicado no banco!`);
  } catch (err) {
    console.error('Erro no batchUpdate:', err);
  } finally {
    client.release();
    await pool.end();
  }
}

batchUpdate();
