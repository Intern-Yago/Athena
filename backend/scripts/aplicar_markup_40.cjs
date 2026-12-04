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

const DATABASE_URL = process.env.DATABASE_URL;

async function run() {
  const updateListPath = path.join(__dirname, 'produtos_markup_40_update.json');
  if (!fs.existsSync(updateListPath)) {
    console.error('Arquivo produtos_markup_40_update.json não encontrado!');
    return;
  }

  const produtosParaAtualizar = JSON.parse(fs.readFileSync(updateListPath, 'utf-8'));
  console.log(`Carregados ${produtosParaAtualizar.length} produtos para atualização.`);

  const pool = new Pool({
    connectionString: DATABASE_URL,
    ssl: { rejectUnauthorized: false }
  });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    let atualizados = 0;
    for (const item of produtosParaAtualizar) {
      if (!item.precoNovo || item.precoNovo <= 0) continue;

      await client.query(`
        UPDATE products
        SET 
          preco_venda = $1,
          price = $1,
          price_source = 'omie_markup_40',
          updated_at = NOW()
        WHERE id = $2
      `, [item.precoNovo, item.id]);

      atualizados++;
      if (atualizados % 200 === 0) {
        console.log(`Progresso: ${atualizados}/${produtosParaAtualizar.length} produtos atualizados...`);
      }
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
      console.log('Info: site_settings não tem chave catalog_version ou tabela diferente:', e.message);
    }

    await client.query('COMMIT');
    console.log(`\n🎉 SUCESSO TOTAL: ${atualizados} produtos atualizados com markup de 40%!`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Erro ao atualizar preços no banco:', err);
  } finally {
    client.release();
    await pool.end();
  }
}

run();
