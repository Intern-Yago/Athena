#!/usr/bin/env node
/**
 * Preenche o telefone dos COMPRADORES do CRM (clientes com pedido não cancelado)
 * a partir do cadastro de clientes do Omie.
 *
 * Regras:
 *  - casa o cliente pelo omie_client_id e, se não tiver, pelo CNPJ/CPF;
 *  - só grava em campo VAZIO: phone vazio recebe telefone1 do Omie; se phone já existe,
 *    phone2 vazio recebe o número do Omie quando ele for diferente. Nunca sobrescreve;
 *  - preenche omie_client_id quando estiver vazio;
 *  - cada cliente alterado ganha um registro em crm_audit_logs (action crm.customer.phone_backfill_omie).
 *
 * Uso: node scripts/preencher_telefone_compradores_omie.cjs          (simulação, não grava)
 *      node scripts/preencher_telefone_compradores_omie.cjs --apply  (grava)
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const crypto = require('crypto');
const { Client } = require('pg');

const APPLY = process.argv.includes('--apply');
const digits = (s) => String(s || '').replace(/\D/g, '');
const last8 = (s) => digits(s).slice(-8);
const mask = (s) => { const d = digits(s); return d ? `${d.slice(0, 2)}****${d.slice(-2)}` : '-'; };

async function listarClientesOmie() {
  const out = [];
  let pagina = 1;
  let total = 1;
  while (pagina <= total) {
    const r = await fetch('https://app.omie.com.br/api/v1/geral/clientes/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        call: 'ListarClientes',
        app_key: process.env.OMIE_APP_KEY,
        app_secret: process.env.OMIE_APP_SECRET,
        param: [{ pagina, registros_por_pagina: 500, apenas_importado_api: 'N' }],
      }),
    });
    const j = await r.json();
    if (!j.clientes_cadastro) throw new Error(`Omie: ${JSON.stringify(j).slice(0, 200)}`);
    total = j.total_de_paginas;
    out.push(...j.clientes_cadastro);
    pagina += 1;
  }
  return out;
}

function telefoneOmie(cli) {
  const d = digits(`${cli.telefone1_ddd || ''}${cli.telefone1_numero || ''}`);
  if (d.length < 10) return null;
  return `(${digits(cli.telefone1_ddd)}) ${digits(cli.telefone1_numero)}`;
}

(async () => {
  if (!process.env.DATABASE_URL || !process.env.OMIE_APP_KEY) throw new Error('DATABASE_URL/OMIE_APP_KEY ausentes');
  const omie = await listarClientesOmie();
  const byId = new Map(omie.map((c) => [String(c.codigo_cliente_omie), c]));
  const byDoc = new Map(omie.filter((c) => digits(c.cnpj_cpf)).map((c) => [digits(c.cnpj_cpf), c]));

  const db = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await db.connect();
  const { rows } = await db.query(`
    SELECT cu.id, cu.name, cu.phone, cu.phone2, cu.cnpj, cu.cpf, cu.omie_client_id
      FROM crm_customers cu
     WHERE EXISTS (SELECT 1 FROM crm_orders o WHERE o.customer_id = cu.id AND COALESCE(o.status,'') NOT ILIKE '%cancel%')`);

  const plano = [];
  const stats = { compradores: rows.length, sem_par_no_omie: 0, omie_sem_telefone: 0, ja_tinham: 0, phone: 0, phone2: 0, omie_id: 0 };
  for (const cu of rows) {
    const cli = (cu.omie_client_id && byId.get(String(cu.omie_client_id))) || byDoc.get(digits(cu.cnpj)) || byDoc.get(digits(cu.cpf));
    if (!cli) { stats.sem_par_no_omie += 1; continue; }
    const tel = telefoneOmie(cli);
    const set = {};
    if (!cu.omie_client_id) set.omie_client_id = String(cli.codigo_cliente_omie);
    if (!tel) stats.omie_sem_telefone += 1;
    else if (digits(cu.phone).length < 10) set.phone = tel;
    else if (last8(cu.phone) === last8(tel)) stats.ja_tinham += 1;
    else if (digits(cu.phone2).length < 10) set.phone2 = tel;
    else stats.ja_tinham += 1;
    if (Object.keys(set).length) plano.push({ cu, set });
  }
  for (const p of plano) {
    if (p.set.phone) stats.phone += 1;
    if (p.set.phone2) stats.phone2 += 1;
    if (p.set.omie_client_id) stats.omie_id += 1;
  }
  console.log(APPLY ? 'MODO: GRAVAR' : 'MODO: SIMULAÇÃO (nada gravado)');
  console.log(JSON.stringify(stats));
  plano.slice(0, 5).forEach((p) => console.log(' exemplo', p.cu.id, 'phone', mask(p.set.phone), 'phone2', mask(p.set.phone2)));

  if (APPLY && plano.length) {
    await db.query('BEGIN');
    try {
      for (const { cu, set } of plano) {
        await db.query(
          `UPDATE crm_customers
              SET phone = COALESCE($2, phone), phone2 = COALESCE($3, phone2),
                  omie_client_id = COALESCE(omie_client_id, $4), updated_at = NOW()
            WHERE id = $1`,
          [cu.id, set.phone || null, set.phone2 || null, set.omie_client_id || null]);
        await db.query(
          `INSERT INTO crm_audit_logs (id, actor_id, actor_name, actor_email, actor_role, action, target_id, target_name, details, created_at)
           VALUES ($1,NULL,'Sistema (script Omie)',NULL,NULL,'crm.customer.phone_backfill_omie',$2,$3,$4::jsonb,NOW())`,
          [`aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`, cu.id, cu.name,
            JSON.stringify({ campos: Object.keys(set), fonte: 'omie ListarClientes', antes: { phone: cu.phone, phone2: cu.phone2, omie_client_id: cu.omie_client_id } })]);
      }
      await db.query('COMMIT');
      console.log(`gravado: ${plano.length} clientes`);
    } catch (e) {
      await db.query('ROLLBACK');
      throw e;
    }
  }
  await db.end();
})().catch((e) => { console.error('ERRO', e.message); process.exit(1); });
