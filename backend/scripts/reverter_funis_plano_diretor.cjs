#!/usr/bin/env node
// Desfaz os funis do Plano Diretor (Pós-vendas Athena, Reconecta Athena e a etapa Qualificação).
// Por padrão só simula e mostra o que seria apagado. Com --apply, salva um backup em JSON e apaga numa transação.
// Uso: node backend/scripts/reverter_funis_plano_diretor.cjs [--apply]
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { Pool } = require('pg');

const APPLY = process.argv.includes('--apply');
const FUNNELS = ['fun_pos_vendas', 'fun_reconecta'];
const QUALIF = ['stg_dist_qualif', 'stg_rep_qualif'];

(async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 1 });
  const c = await pool.connect();
  try {
    const leads = (await c.query(`SELECT * FROM crm_leads WHERE funnel_id = ANY($1) OR stage_id = ANY($2)`, [FUNNELS, QUALIF])).rows;
    const stages = (await c.query(`SELECT * FROM crm_stages WHERE funnel_id = ANY($1) OR id = ANY($2)`, [FUNNELS, QUALIF])).rows;
    const funnels = (await c.query(`SELECT * FROM crm_funnels WHERE id = ANY($1)`, [FUNNELS])).rows;
    const manual = leads.filter((l) => l.source !== 'plano_diretor_auto');
    console.log(`Funis: ${funnels.length} · etapas: ${stages.length} · cards: ${leads.length} (${manual.length} criados à mão pela equipe)`);
    if (manual.length) console.log('Cards da equipe em Qualificação voltam para "Novo Lead / Handoff"; os outros cards criados à mão são apagados junto com o funil:', manual.map((l) => l.name).join(', '));
    if (!APPLY) { console.log('Simulação. Nada foi alterado. Rode com --apply para desfazer.'); return; }

    const file = path.join(__dirname, `backup_funis_plano_diretor_${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(file, JSON.stringify({ funnels, stages, leads }, null, 2));
    console.log('Backup salvo em', file);

    await c.query('BEGIN');
    await c.query(`UPDATE crm_leads SET stage_id = CASE stage_id WHEN 'stg_dist_qualif' THEN 'stg_dist_1' ELSE 'stg_rep_1' END WHERE stage_id = ANY($1)`, [QUALIF]);
    await c.query(`DELETE FROM crm_stage_transitions WHERE funnel_id = ANY($1)`, [FUNNELS]);
    await c.query(`DELETE FROM crm_leads WHERE funnel_id = ANY($1)`, [FUNNELS]);
    for (const q of stages.filter((s) => QUALIF.includes(s.id))) {
      await c.query(`DELETE FROM crm_stages WHERE id = $1`, [q.id]);
      await c.query(`UPDATE crm_stages SET "order" = "order" - 1 WHERE funnel_id = $1 AND "order" > $2`, [q.funnel_id, q.order]);
    }
    await c.query(`DELETE FROM crm_stages WHERE funnel_id = ANY($1)`, [FUNNELS]);
    await c.query(`DELETE FROM crm_funnels WHERE id = ANY($1)`, [FUNNELS]);
    await c.query('COMMIT');
    console.log('Desfeito. Atenção: enquanto o código novo estiver no ar, o job diário recria os funis.');
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
    await pool.end();
  }
})().catch((e) => { console.error('Falhou:', e.message); process.exit(1); });
