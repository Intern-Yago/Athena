// Vistoria Delta 11/12/2026 (ordem do Yago): conferir imagens dos produtos Delta
// já cadastrados contra o catálogo, corrigir as erradas e publicar os rascunhos
// que aparecem no catálogo (CATALOGO DELTA.pdf ou Catálogo - Delta Pro 2026.pdf).
// Não cria produtos. Rascunhos publicados ficam com preço oculto (sem preço de tabela conferido).
// Uso: node backend/scripts/vistoria_imagens_delta_2026_12_11.cjs [--apply]
const path = require('path');
const fs = require('fs');
require(path.join(__dirname, '..', 'node_modules', 'dotenv')).config({ path: path.join(__dirname, '..', '.env') });
const { Pool } = require(path.join(__dirname, '..', 'node_modules', 'pg'));
const { uploadToR2 } = require(path.join(__dirname, '..', 'r2Service.js'));

const APPLY = process.argv.includes('--apply');
const IMG_DIR = process.env.DELTA_IMG_DIR || path.join(process.env.HOME, '.cache', 'athena_delta_check');

// Imagem errada ou ausente -> foto recortada do catálogo
const NOVAS_IMAGENS = {
  'DT-REC': { file: 'out_rec.webp', motivo: 'foto era de outra máquina (cinza, em oficina); catálogo antigo pág. 33' },
  'DT-SAC10': { file: 'out_sac10.webp', motivo: 'produto sem imagem; catálogo antigo pág. 21' },
  'DT-FTC01': { file: 'out_ftc01.webp', motivo: 'maleta azul antiga; catálogo 2026 pág. 7 (maleta Delta Pro)' },
};

// Rascunhos conferidos no catálogo e com imagem correta -> publicar com preço oculto
const PUBLICAR = ['DT-ALI06', 'DT-ALI07', 'DT-MFT01', 'DT-MGA01', 'DT-REC', 'DT-REP01', 'DT-SAC08', 'DT-SAC15', 'DT-SGF02.R', 'DT-TFR01'];

(async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const client = await pool.connect();
  try {
    const backup = await client.query("select * from products where brand_id='brand_delta'");
    const bk = path.join(IMG_DIR, `backup_delta_${Date.now()}.json`);
    fs.writeFileSync(bk, JSON.stringify(backup.rows, null, 1));
    console.log('Backup:', bk, backup.rows.length, 'produtos');

    const urls = {};
    for (const [sku, info] of Object.entries(NOVAS_IMAGENS)) {
      const buf = fs.readFileSync(path.join(IMG_DIR, info.file));
      if (APPLY) {
        const r = await uploadToR2({ file: `data:image/webp;base64,${buf.toString('base64')}`, folder: 'produtos', filename: `delta-${sku.toLowerCase()}-catalogo` });
        urls[sku] = r.url;
      } else urls[sku] = `(simulação) ${info.file}`;
      console.log(`${sku}: ${info.motivo} -> ${urls[sku]}`);
    }

    await client.query('BEGIN');
    for (const [sku, url] of Object.entries(urls)) {
      const r = await client.query(
        "update products set image=$1, images=jsonb_build_array($1::text), updated_at=now() where brand_id='brand_delta' and sku=$2 returning sku",
        [url, sku]);
      if (r.rowCount !== 1) throw new Error(`imagem: ${sku} afetou ${r.rowCount} linhas`);
    }
    for (const sku of PUBLICAR) {
      const r = await client.query(
        "update products set status='published', is_price_visible=false, updated_at=now() where brand_id='brand_delta' and sku=$1 and status='draft' returning sku",
        [sku]);
      console.log(`publicar ${sku}: ${r.rowCount ? 'ok' : 'não era rascunho / não achado'}`);
    }
    await client.query(APPLY ? 'COMMIT' : 'ROLLBACK');
    console.log(APPLY ? 'Gravado.' : 'Simulação: nada gravado (use --apply).');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('ERRO, nada gravado:', e.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
})();
