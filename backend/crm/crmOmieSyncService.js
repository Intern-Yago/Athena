const crypto = require('crypto');
const { crmPool, recordAuditLog } = require('./db');
const crmIntelligenceService = require('./crmIntelligenceService');
const crmOperationsService = require('./crmOperationsService');

async function callOmie(endpoint, call, param) {
  if (!process.env.OMIE_APP_KEY || !process.env.OMIE_APP_SECRET) return null;
  const res = await fetch(`https://app.omie.com.br/api/v1/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      call,
      app_key: process.env.OMIE_APP_KEY,
      app_secret: process.env.OMIE_APP_SECRET,
      param: [param],
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) return null;
  return res.json();
}

// Telefone principal do cadastro do Omie no formato do CRM "(61) 999999999"; null se incompleto.
function omiePhone(cli) {
  const ddd = String(cli?.telefone1_ddd || '').replace(/\D/g, '');
  const num = String(cli?.telefone1_numero || '').replace(/\D/g, '');
  return (ddd + num).length >= 10 ? `(${ddd}) ${num}` : null;
}

// Cliente que já existe no CRM: completa só o que está vazio (telefone e vínculo com o Omie).
// Nunca sobrescreve um telefone já cadastrado.
async function fillEmptyCustomerContact(customerId, cli, omieClientId) {
  const phone = omiePhone(cli);
  const omieId = omieClientId ? Number(omieClientId) : null;
  await crmPool.query(
    `UPDATE crm_customers
        SET phone = CASE WHEN $2::text IS NOT NULL AND LENGTH(REGEXP_REPLACE(COALESCE(phone,''), '\\D', '', 'g')) < 10
                         THEN $2::text ELSE phone END,
            omie_client_id = COALESCE(omie_client_id, $3::bigint),
            updated_at = NOW()
      WHERE id = $1
        AND (($2::text IS NOT NULL AND LENGTH(REGEXP_REPLACE(COALESCE(phone,''), '\\D', '', 'g')) < 10)
             OR (omie_client_id IS NULL AND $3::bigint IS NOT NULL))`,
    [customerId, phone, omieId]
  );
}

function parseBrDate(dStr) {
  if (!dStr) return new Date().toISOString().slice(0, 10);
  const parts = String(dStr).split('/');
  if (parts.length === 3) {
    return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
  }
  return new Date().toISOString().slice(0, 10);
}


// Com o CRM 2.0 ligado (CRM2_ENABLED=1), quem gera régua/Reconecta é o 2.0: o antigo só grava o pedido e a
// ponte (v2/legacySync) leva o pedido para o schema crm2. Evita duas mensagens para o mesmo cliente.
const crm2Ativo = () => process.env.CRM2_ENABLED === '1';
// Baixa automática no estoque do CRM (idempotente: cada item de pedido baixa uma vez só)
function baixarEstoque(reason) {
  try { require('./crmStockService').scheduleSalesDeduction(reason); } catch (_) { /* estoque é opcional */ }
}

function avisarCrm2(reason) {
  try { require('./v2/legacySync').scheduleLegacySync(() => crmPool, reason); } catch (_) { /* ponte opcional */ }
}

// Chamada estrita ao Omie para a sincronização: tenta de novo em falha de rede, 5xx e limite de consumo,
// e lança erro quando o Omie recusa (antes, uma falha virava "nenhum pedido" e passava como sucesso).
async function callOmieStrict(endpoint, call, param, { tries = 3, fetchImpl = fetch } = {}) {
  let lastErr = null;
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      const res = await fetchImpl(`https://app.omie.com.br/api/v1/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ call, app_key: process.env.OMIE_APP_KEY, app_secret: process.env.OMIE_APP_SECRET, param: [param] }),
        signal: AbortSignal.timeout(30000),
      });
      const body = await res.json().catch(() => null);
      const fault = String(body?.faultstring || '');
      // "Não existem registros" é resposta normal de página vazia
      if (/n[ãa]o existem registros/i.test(fault)) return { pedido_venda_produto: [], total_de_paginas: 0 };
      if (res.ok && !fault) return body;
      lastErr = new Error(`Omie ${call}: ${fault || `HTTP ${res.status}`}`);
      const retriable = (!fault && (res.status >= 500 || res.status === 429)) || /consumo|bloquead|tente novamente|timeout|indispon/i.test(fault);
      if (!retriable) break;
    } catch (e) {
      lastErr = e;
    }
    if (attempt < tries) await new Promise((r) => setTimeout(r, 2000 * attempt));
  }
  throw lastErr || new Error(`Omie ${call}: falha sem detalhe`);
}

const brDate = (d) => {
  const x = new Date(d);
  return `${String(x.getUTCDate()).padStart(2, '0')}/${String(x.getUTCMonth() + 1).padStart(2, '0')}/${x.getUTCFullYear()}`;
};

// Ponto de controle persistente (sobrevive a reinício do servidor)
const STATE_KEY = '_omie_sync_state';
async function readSyncState() {
  const r = await crmPool.query('SELECT value FROM crm_settings WHERE key = $1', [STATE_KEY]).catch(() => ({ rows: [] }));
  return r.rows[0]?.value || {};
}
async function writeSyncState(patch) {
  const cur = await readSyncState();
  const next = { ...cur, ...patch };
  await crmPool.query(
    `INSERT INTO crm_settings (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, 'sincronizacao_omie', NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [STATE_KEY, JSON.stringify(next)]
  ).catch(() => {});
  return next;
}

let omieSchemaReady = false;
async function ensureOmieSyncSchema() {
  if (omieSchemaReady) return;
  await crmPool.query('ALTER TABLE crm_customers ADD COLUMN IF NOT EXISTS omie_client_id BIGINT');
  // Busca dos itens no Omie para compras sem produto (planilha): quando e com que resultado foi tentada
  await crmPool.query('ALTER TABLE crm_orders ADD COLUMN IF NOT EXISTS items_lookup_at TIMESTAMP WITH TIME ZONE');
  await crmPool.query('ALTER TABLE crm_orders ADD COLUMN IF NOT EXISTS items_lookup_status VARCHAR(40)');
  await crmPool.query('CREATE INDEX IF NOT EXISTS idx_crm_order_items_order ON crm_order_items(order_id)');
  omieSchemaReady = true;
}

// O Omie devolve alguns caracteres quebrados ("1 Tonelada ¿¿¿ SGT Tools", "RED eamp; SHINE"): limpa antes de gravar
function cleanOmieProductName(name) {
  return String(name || '')
    .replace(/([A-Za-zÀ-ÿ])\u00bf+/g, '$1…') // letra acentuada perdida no meio da palavra ("EM A¿¿¿" era "EM AÇO")
    .replace(/\s*\u00bf+\s*/g, ' – ')       // travessão perdido entre palavras
    .replace(/e?&?amp;/g, '&').replace(/e?&?quot;/g, '"').replace(/e?&?#39;/g, "'")
    .replace(/ – (?=- )/g, ' ').replace(/\s*–\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim() || 'Produto Omie';
}

// Grava os itens (det) de um pedido do Omie numa compra do CRM. Só grava se a compra ainda não tem itens.
async function insertOmieItems(orderId, det) {
  if (!orderId || !Array.isArray(det) || det.length === 0) return 0;
  const has = await crmPool.query('SELECT 1 FROM crm_order_items WHERE order_id = $1 LIMIT 1', [orderId]);
  if (has.rows[0]) return 0;
  let n = 0;
  for (const d of det) {
    const prod = d.produto || {};
    const qty = Number(prod.quantidade || 1);
    const unit = Number(prod.valor_unitario || 0);
    await crmPool.query(
      `INSERT INTO crm_order_items (id, order_id, product_name, sku, quantity, unit_price, total_price)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [`oi_${crypto.randomBytes(6).toString('hex')}`, orderId, cleanOmieProductName(prod.descricao).slice(0, 255),
        prod.codigo || null, qty, unit, Number(prod.valor_total || qty * unit)]
    );
    n++;
  }
  return n;
}

const isYes = (v) => String(v || '').toUpperCase() === 'S';

// Pedido do Omie que já veio da planilha: mesmo número de pedido Omie, ou mesmo cliente e valor
// com data a até 45 dias (a planilha pode ter usado a data de inclusão e o Omie a de faturamento). Não duplica.
async function findImportedTwin(customerId, orderDate, amount, numero) {
  const r = await crmPool.query(
    `SELECT id FROM crm_orders
      WHERE customer_id = $1 AND COALESCE(dedup_key, '') NOT LIKE 'omie:%'
        AND (
          (origin = 'distribuicao' AND external_id IN ($4::text, 'omie#' || $4::text))
          OR ($3::numeric > 0 AND ABS(order_date - $2::date) <= 45 AND ABS(net_amount - $3::numeric) <= GREATEST(1, $3::numeric * 0.01))
        )
      LIMIT 1`,
    [customerId, orderDate, amount, numero]
  );
  return r.rows[0]?.id || null;
}

async function resolveOmieCustomer(omieClientId, omie, cache) {
  if (!omieClientId) return null;
  if (cache.has(omieClientId)) return cache.get(omieClientId);
  const byOmie = await crmPool.query('SELECT id, phone FROM crm_customers WHERE omie_client_id = $1 LIMIT 1', [omieClientId]);
  if (byOmie.rows[0]) {
    const found = byOmie.rows[0];
    // Já vinculado: só consulta o Omie se faltar telefone no CRM (evita uma chamada por pedido).
    if (String(found.phone || '').replace(/\D/g, '').length < 10) {
      const cliTel = await omie('geral/clientes/', 'ConsultarCliente', { codigo_cliente_omie: omieClientId });
      if (cliTel) await fillEmptyCustomerContact(found.id, cliTel, omieClientId);
    }
    cache.set(omieClientId, found.id);
    return found.id;
  }

  const cli = await omie('geral/clientes/', 'ConsultarCliente', { codigo_cliente_omie: omieClientId });
  const cleanDoc = String(cli?.cnpj_cpf || '').replace(/\D/g, '');
  let customerId = null;
  if (cleanDoc) {
    const cRes = await crmPool.query(
      `SELECT id FROM crm_customers
        WHERE REGEXP_REPLACE(COALESCE(cnpj,''), '\\D', '', 'g') = $1 OR REGEXP_REPLACE(COALESCE(cpf,''), '\\D', '', 'g') = $1
        LIMIT 1`, [cleanDoc]);
    customerId = cRes.rows[0]?.id || null;
  }
  if (customerId) {
    await fillEmptyCustomerContact(customerId, cli, omieClientId);
  } else {
    // Cliente novo (inclusive sem CPF/CNPJ no Omie: o pedido não é descartado; o cadastro fica para revisão)
    customerId = `cust_omie_${crypto.randomBytes(5).toString('hex')}`;
    const isCnpj = cleanDoc.length > 11;
    await crmPool.query(
      `INSERT INTO crm_customers (id, name, fantasy_name, cnpj, cpf, phone, city, state, relationship_type, commercial_origin,
                                  acquisition_origin, omie_client_id, document_pending_review, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'comprador','distribuicao','em_analise',$9,$10,NOW(),NOW())`,
      [
        customerId,
        cli?.razao_social || cli?.nome_fantasia || `Cliente Omie ${omieClientId}`,
        cli?.nome_fantasia || null,
        cleanDoc && isCnpj ? cleanDoc : null,
        cleanDoc && !isCnpj ? cleanDoc : null,
        cli?.telefone1_numero ? `(${cli.telefone1_ddd || ''}) ${cli.telefone1_numero}` : null,
        cli?.cidade || null,
        cli?.estado || null,
        omieClientId,
        !cleanDoc,
      ]
    );
  }
  cache.set(omieClientId, customerId);
  return customerId;
}

// Itens já gravados com os caracteres quebrados do Omie: corrige uma vez por processo
let storedNamesCleaned = false;
async function cleanStoredItemNames() {
  if (storedNamesCleaned) return 0;
  storedNamesCleaned = true;
  const { rows } = await crmPool.query(
    `SELECT id, product_name FROM crm_order_items WHERE product_name ~ '\u00bf|amp;|quot;|#39;' LIMIT 2000`);
  let n = 0;
  for (const r of rows) {
    const clean = cleanOmieProductName(r.product_name).slice(0, 255);
    if (clean !== r.product_name) {
      await crmPool.query('UPDATE crm_order_items SET product_name = $2 WHERE id = $1', [r.id, clean]);
      n++;
    }
  }
  return n;
}

// Compras sem produto (importadas da planilha de pós-venda): a coluna "pedido" da planilha é o número do
// pedido no Omie. Busca o pedido e grava os itens SÓ se o cliente conferir (código do cliente no Omie ou CPF/CNPJ).
// NUNCA casar pelo valor (regra do Yago, 29/12/2026).
// Representação (EAATA/Mahovi) não passa pelo Omie: fica para cadastro manual na tela da compra.
// Status em crm_orders.items_lookup_status: ok | omie_sync | nao_encontrado (tenta de novo em 7 dias) |
// nao_confere (cliente não bate ou sem CPF/CNPJ; não tenta mais; vincular à mão) | sem_itens | erro (tenta de novo em 1 dia).
async function backfillOrderItemsFromOmie({ limit = 40, omie = callOmieStrict, orderId = null } = {}) {
  if (!crmPool) return { checked: 0, filled: 0 };
  if (!process.env.OMIE_APP_KEY || !process.env.OMIE_APP_SECRET) return { checked: 0, filled: 0, reason: 'omie_env_missing' };
  await ensureOmieSyncSchema();
  const { rows } = await crmPool.query(
    `SELECT o.id, o.external_id, o.net_amount, o.customer_id, c.omie_client_id, c.cnpj, c.cpf
       FROM crm_orders o JOIN crm_customers c ON c.id = o.customer_id
      WHERE o.origin = 'distribuicao'
        AND o.external_id ~ '^(omie#)?[0-9]+$'
        AND NOT EXISTS (SELECT 1 FROM crm_order_items i WHERE i.order_id = o.id)
        AND ($2::text IS NOT NULL AND o.id = $2::text OR $2::text IS NULL AND (
              o.items_lookup_at IS NULL
              OR (o.items_lookup_status = 'erro' AND o.items_lookup_at < NOW() - INTERVAL '1 day')
              OR (o.items_lookup_status = 'nao_encontrado' AND o.items_lookup_at < NOW() - INTERVAL '7 days')))
      ORDER BY o.order_date DESC
      LIMIT $1`, [Math.min(200, Math.max(1, Number(limit) || 40)), orderId]);

  const stats = { checked: 0, filled: 0, items: 0, notFound: 0, mismatch: 0, errors: 0, renamed: await cleanStoredItemNames() };
  const mark = (id, status) => crmPool.query(
    'UPDATE crm_orders SET items_lookup_at = NOW(), items_lookup_status = $2 WHERE id = $1', [id, status]);
  for (const o of rows) {
    stats.checked++;
    const numero = String(o.external_id).replace(/^omie#/, '');
    try {
      const data = await omie('produtos/pedido/', 'ConsultarPedido', { numero_pedido: numero });
      const p = data?.pedido_venda_produto && !Array.isArray(data.pedido_venda_produto) ? data.pedido_venda_produto : null;
      if (!p?.cabecalho) { stats.notFound++; await mark(o.id, 'nao_encontrado'); continue; }
      if (!Array.isArray(p.det) || p.det.length === 0) { await mark(o.id, 'sem_itens'); continue; }

      // Confere o cliente, nunca o valor (regra do Yago, 29/12/2026): código do cliente no Omie ou CPF/CNPJ
      let sameClient = Boolean(o.omie_client_id) && String(o.omie_client_id) === String(p.cabecalho.codigo_cliente);
      if (!sameClient && p.cabecalho.codigo_cliente) {
        const docCrm = String(o.cnpj || o.cpf || '').replace(/\D/g, '');
        if (docCrm.length >= 11) {
          const cli = await omie('geral/clientes/', 'ConsultarCliente', { codigo_cliente_omie: p.cabecalho.codigo_cliente });
          sameClient = String(cli?.cnpj_cpf || '').replace(/\D/g, '') === docCrm;
        }
      }
      if (!sameClient) { stats.mismatch++; await mark(o.id, 'nao_confere'); continue; }

      const n = await insertOmieItems(o.id, p.det);
      stats.items += n;
      if (n) stats.filled++;
      await mark(o.id, 'ok');
    } catch (e) {
      stats.errors++;
      await mark(o.id, 'erro').catch(() => {});
      if (/consumo|bloquead/i.test(e.message)) break; // limite do Omie: o resto fica para a próxima rodada
    }
  }
  if (stats.filled > 0) avisarCrm2('itens de compras antigas (Omie)');
  return stats;
}

// Sincronização incremental com ponto de controle: pedidos faturados desde a última sincronização boa
// (menos 90 dias: o filtro do Omie usa a data de inclusão, e o faturamento pode vir semanas depois), todas as páginas, cancelamentos e devoluções refletidos.
// Primeira execução (sem ponto de controle): desde 01/01/2026, para o CRM ter o histórico completo do Omie.
const OMIE_BILLED_STAGES = ['60', '70'];

async function runIncrementalOmieOrders({ sinceDate = null, maxPages = 60, omie = callOmieStrict } = {}) {
  if (!crmPool) return { imported: 0, skipped: 0, errors: 0 };
  if (!process.env.OMIE_APP_KEY || !process.env.OMIE_APP_SECRET) {
    return { imported: 0, skipped: 0, errors: 0, reason: 'omie_env_missing' };
  }
  await ensureOmieSyncSchema();
  const state = await readSyncState();
  const startedAt = new Date();
  const from = sinceDate
    ? new Date(sinceDate)
    : state.checkpoint ? new Date(new Date(state.checkpoint).getTime() - 90 * 86400000) : new Date('2026-01-01T00:00:00Z');

  let imported = 0, skipped = 0, errors = 0, cancelled = 0, twins = 0, pages = 0, itemsFilled = 0;
  const errorSamples = [];
  const clientCache = new Map();

  // Etapa 60 = Faturado; depois o pedido passa para a 70 e sai da 60. Lendo só a 60, o pedido que já
  // andou para a 70 nunca era visto (em 14/12/2026 eram 107 pedidos na 70 contra 24 na 60).
  for (const etapa of OMIE_BILLED_STAGES) for (let page = 1; page <= maxPages; page++) {
    const data = await omie('produtos/pedido/', 'ListarPedidos', {
      pagina: page,
      registros_por_pagina: 50,
      apenas_importado_api: 'N',
      etapa, // o nome antigo do parâmetro, filtrar_por_etapa, era recusado pelo Omie
      filtrar_por_data_de: brDate(from),
      filtrar_por_data_ate: brDate(new Date(startedAt.getTime() + 86400000)),
    });
    pages++;
    const pedidos = data?.pedido_venda_produto || [];
    for (const p of pedidos) {
      const codigoPedido = p.cabecalho?.codigo_pedido || p.cabecalho?.numero_pedido;
      try {
        if (!codigoPedido) continue;
        const dedupKey = `omie:${codigoPedido}`;
        const numero = String(p.cabecalho?.numero_pedido || codigoPedido);
        const info = p.infoCadastro || {};
        const cancelledNow = isYes(info.cancelado);
        const returnedNow = isYes(info.devolvido);

        const exists = await crmPool.query('SELECT id, status FROM crm_orders WHERE dedup_key = $1', [dedupKey]);
        if (exists.rows[0]) {
          await insertOmieItems(exists.rows[0].id, p.det).then((n) => { if (n) itemsFilled++; });
          const next = cancelledNow ? 'cancelado' : returnedNow ? 'devolvido' : null;
          if (next && exists.rows[0].status !== next) {
            await crmPool.query(`UPDATE crm_orders SET status = $2, updated_at = NOW(), notes = COALESCE(notes,'') || $3 WHERE id = $1`,
              [exists.rows[0].id, next, ` [${next} no Omie, visto pela sincronização]`]);
            cancelled++;
          } else skipped++;
          continue;
        }
        if (cancelledNow) { skipped++; continue; }

        const customerId = await resolveOmieCustomer(p.cabecalho?.codigo_cliente, omie, clientCache);
        if (!customerId) { skipped++; continue; }

        const orderDate = parseBrDate(info.dFat || info.dInc || p.cabecalho?.data_previsao);
        const netAmount = Number(p.total_pedido?.valor_total_pedido || 0);
        const discount = Number(p.total_pedido?.valor_descontos || 0);

        const twinId = await findImportedTwin(customerId, orderDate, netAmount, numero);
        if (twinId) {
          // Compra que veio da planilha (sem produtos): recebe os itens deste pedido do Omie SÓ se o número
          // do pedido for o mesmo. Gêmea achada por valor e data não recebe produto (nunca casar pelo valor).
          const tw = await crmPool.query('SELECT external_id FROM crm_orders WHERE id = $1', [twinId]);
          const sameNumber = String(tw.rows[0]?.external_id || '').replace(/^omie#/, '') === numero;
          const n = sameNumber ? await insertOmieItems(twinId, p.det) : 0;
          if (n) {
            itemsFilled++;
            await crmPool.query(
              `UPDATE crm_orders SET items_lookup_at = NOW(), items_lookup_status = 'omie_sync', updated_at = NOW() WHERE id = $1`, [twinId]);
          }
          twins++; continue;
        }

        const orderId = `ord_omie_${crypto.randomBytes(6).toString('hex')}`;
        const ins = await crmPool.query(
          `INSERT INTO crm_orders (
             id, customer_id, origin, supplier, external_id, dedup_key,
             order_date, status, gross_amount, discount_amount, net_amount, notes
           ) VALUES ($1,$2,'distribuicao','Athena',$3,$4,$5,$6,$7,$8,$9,'Sincronizado automaticamente do Omie')
           ON CONFLICT (dedup_key) DO NOTHING`,
          [orderId, customerId, numero, dedupKey, orderDate, returnedNow ? 'devolvido' : 'valido', netAmount + discount, discount, netAmount]
        );
        if (ins.rowCount === 0) { skipped++; continue; }

        await insertOmieItems(orderId, p.det).catch(() => {});
        imported++;
      } catch (e) {
        errors++;
        if (errorSamples.length < 5) errorSamples.push(`pedido ${codigoPedido || '?'}: ${e.message}`);
      }
    }
    const totalPages = Number(data?.total_de_paginas || 0);
    if (pedidos.length === 0 || (totalPages && page >= totalPages) || (!totalPages && pedidos.length < 50)) break;
  }

  // Compras antigas sem produto (vindas da planilha): busca os itens no Omie aos poucos, a cada rodada
  const backfill = await backfillOrderItemsFromOmie({ limit: 40, omie }).catch((e) => ({ error: e.message }));

  if (imported > 0 || cancelled > 0) {
    await crmIntelligenceService.recalculateAllCustomerMetrics().catch(() => {});
    if (!crm2Ativo()) await crmOperationsService.generateReguaTasks().catch(() => {});
    avisarCrm2('omie incremental');
    baixarEstoque('omie incremental');
  }

  const result = { imported, skipped, errors, cancelled, alreadyFromSpreadsheet: twins, itemsFilled, itemsBackfill: backfill, pages, from: from.toISOString().slice(0, 10) };
  // Só avança o ponto de controle quando nenhum pedido falhou: o que falhou é tentado de novo na próxima rodada
  await writeSyncState({
    last_run_at: startedAt.toISOString(),
    last_result: result,
    ...(errors === 0 ? { checkpoint: startedAt.toISOString(), last_ok_at: startedAt.toISOString(), last_error: null }
      : { last_error: errorSamples.join(' | '), last_error_at: startedAt.toISOString() }),
  });
  return result;
}

async function createManualOrder({
  customer_id,
  origin = 'representacao',
  supplier = 'EAATA',
  external_id = null,
  order_date = null,
  net_amount,
  commission_amount = null,
  product_name = '',
  needs_installation = false,
  notes = '',
  actor = {},
} = {}) {
  if (!crmPool) throw new Error('Banco CRM indisponível');
  if (!customer_id) throw new Error('Selecione o cliente.');
  const val = Number(net_amount || 0);
  if (val <= 0) throw new Error('Informe um valor líquido maior que zero.');

  const orderId = `ord_man_${crypto.randomBytes(6).toString('hex')}`;
  const dateStr = order_date || new Date().toISOString().slice(0, 10);
  const extRef = external_id && String(external_id).trim() ? String(external_id).trim() : null;
  const dedupKey = extRef
    ? `manual:${customer_id}:${supplier}:${extRef}`
    : `manual:${customer_id}:${supplier}:${dateStr}:${val.toFixed(2)}:${crypto.randomBytes(3).toString('hex')}`;
  const instFlag = Boolean(needs_installation);
  const instStatus = instFlag ? 'aguardando_instalacao' : 'nao_aplicavel';

  const res = await crmPool.query(
    `INSERT INTO crm_orders (
       id, customer_id, origin, supplier, external_id, dedup_key, order_date, status,
       gross_amount, net_amount, commission_amount, needs_installation, installation_status, notes
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,'valido',$8,$8,$9,$10,$11,$12)
     ON CONFLICT (dedup_key) DO UPDATE SET
       gross_amount = EXCLUDED.gross_amount,
       net_amount = EXCLUDED.net_amount,
       needs_installation = EXCLUDED.needs_installation,
       updated_at = NOW()
     RETURNING *`,
    [
      orderId,
      customer_id,
      origin,
      supplier,
      extRef,
      dedupKey,
      dateStr,
      val,
      commission_amount != null ? Number(commission_amount) : null,
      instFlag,
      instStatus,
      notes || null,
    ]
  );
  const persistedOrder = res.rows[0];

  if (product_name && String(product_name).trim()) {
    await crmPool.query(
      `INSERT INTO crm_order_items (id, order_id, product_name, quantity, unit_price, total_price)
       VALUES ($1,$2,$3,1,$4,$4)`,
      [`oi_${crypto.randomBytes(6).toString('hex')}`, persistedOrder.id, String(product_name).trim(), val]
    ).catch(() => {});
  }

  recordAuditLog({
    actor,
    action: 'manual_order_created',
    targetId: persistedOrder.id,
    targetName: `${supplier} — R$ ${val.toFixed(2)}`,
    details: { customer_id, origin, supplier, external_id: extRef, net_amount: val, commission_amount, product_name, needs_installation: instFlag },
  });

  if (instFlag) {
    await crmOperationsService.ensureOrderInstallationTicket(persistedOrder.id, {
      equipmentSummary: product_name ? String(product_name).trim() : '',
      notes: notes || '',
      actorName: actor.name || actor.email || 'Comercial',
    }).catch(() => {});
  }

  await crmIntelligenceService.recalculateAllCustomerMetrics().catch(() => {});
  if (!crm2Ativo()) await crmOperationsService.generateReguaTasks().catch(() => {});
  avisarCrm2('pedido manual');
  baixarEstoque('pedido manual');
  return persistedOrder;
}

async function handleOmieSaleWebhook(body = {}, { omieCaller = callOmie } = {}) {
  if (!crmPool) return { handled: false, reason: 'crm_db_unavailable' };

  const topic = String(body?.topic || '').toLowerCase();
  const event = body?.event || body?.data || body || {};
  const codigoPedido = event.idPedido || event.codigo_pedido || event.numeroPedido || event.codigo_pedido_integracao || body?.idPedido;
  const numeroPedido = event.numeroPedido || event.numero_pedido || null;

  if (!codigoPedido && !numeroPedido) {
    return { handled: false, reason: 'missing_order_id' };
  }

  const dedupKey = `omie:${codigoPedido || numeroPedido}`;
  const externalRef = String(numeroPedido || codigoPedido);

  const isCancellation =
    topic.includes('cancelad') ||
    topic.includes('devolv') ||
    topic.includes('excluid') ||
    String(event.etapa || '') === '90';

  if (isCancellation) {
    const nextStatus = topic.includes('devolv') ? 'devolvido' : 'cancelado';
    const upd = await crmPool.query(
      `UPDATE crm_orders
       SET status = $1,
           notes = COALESCE(notes, '') || $2,
           updated_at = NOW()
       WHERE dedup_key = $3 OR external_id = $4
       RETURNING id, customer_id, external_id`,
      [nextStatus, ` [Atualizado em tempo real via Webhook Omie: ${body?.topic || nextStatus}]`, dedupKey, externalRef]
    );

    const affectedIds = upd.rows.map((r) => r.id);
    if (affectedIds.length > 0) {
      await crmPool.query(
        `UPDATE crm_tasks
         SET status = 'cancelada',
             outcome = $2,
             updated_at = NOW()
         WHERE order_id = ANY($1::text[])
           AND status IN ('pendente', 'em_andamento', 'aguardando_resposta', 'reagendada')`,
        [affectedIds, `Cancelada automaticamente: pedido ${nextStatus} no Omie`]
      ).catch(() => {});
      await crmPool.query(
        `UPDATE crm_sector_tickets
         SET status = 'cancelado',
             updated_at = NOW()
         WHERE order_id = ANY($1::text[])
           AND status NOT IN ('concluido', 'cancelado')`,
        [affectedIds]
      ).catch(() => {});

      recordAuditLog({
        actor: { name: 'Omie Webhook' },
        action: 'omie_webhook_order_cancelled',
        targetId: affectedIds[0],
        targetName: `Pedido Omie ${externalRef}`,
        details: { topic: body?.topic, nextStatus, affectedOrders: affectedIds },
      });

      await crmIntelligenceService.recalculateAllCustomerMetrics().catch(() => {});
      if (!crm2Ativo()) await crmOperationsService.generateReguaTasks().catch(() => {});
    }
    avisarCrm2('webhook omie (status)');
    baixarEstoque('webhook omie (status)');
    return { handled: true, action: nextStatus, updatedOrders: affectedIds.length };
  }

  // Faturamento / Pedido válido em tempo real
  const isBilledSignal =
    topic.includes('faturad') ||
    OMIE_BILLED_STAGES.includes(String(event.etapa || '')) ||
    topic.startsWith('vendaproduto.');

  if (!isBilledSignal) {
    return { handled: false, reason: 'non_billed_topic', topic };
  }

  const lookupParam = /^\d+$/.test(String(codigoPedido || ''))
    ? { codigo_pedido: Number(codigoPedido) }
    : { numero_pedido: String(numeroPedido || codigoPedido) };

  const rawOrder = await omieCaller('produtos/pedido/', 'ConsultarPedido', lookupParam);
  const p = rawOrder?.pedido_venda_produto || rawOrder;
  if (!p || !p.cabecalho) {
    return { handled: false, reason: 'omie_order_not_found' };
  }

  const etapaStr = String(p.cabecalho?.etapa || event.etapa || '');
  const isFaturado =
    topic.includes('faturad') ||
    OMIE_BILLED_STAGES.includes(etapaStr) ||
    String(p.infoCadastro?.faturado || '').toUpperCase() === 'S';

  if (!isFaturado) {
    return { handled: false, reason: 'order_not_billed_yet', etapa: etapaStr };
  }

  const realCodigo = p.cabecalho?.codigo_pedido || codigoPedido || p.cabecalho?.numero_pedido;
  const realDedupKey = `omie:${realCodigo}`;
  const omieClientId = p.cabecalho?.codigo_cliente || event.idCliente || event.codigo_cliente;

  let customerId = null;
  if (omieClientId) {
    const cli = await omieCaller('geral/clientes/', 'ConsultarCliente', { codigo_cliente_omie: Number(omieClientId) });
    const cleanDoc = String(cli?.cnpj_cpf || '').replace(/\D/g, '');
    if (cleanDoc) {
      const cRes = await crmPool.query(
        `SELECT id FROM crm_customers
         WHERE REGEXP_REPLACE(COALESCE(cnpj,''), '\\D', '', 'g') = $1
            OR REGEXP_REPLACE(COALESCE(cpf,''), '\\D', '', 'g') = $1
         LIMIT 1`,
        [cleanDoc]
      );
      if (cRes.rows[0]) {
        customerId = cRes.rows[0].id;
        await fillEmptyCustomerContact(customerId, cli, omieClientId);
      } else {
        customerId = `cust_omie_${crypto.randomBytes(5).toString('hex')}`;
        const isCnpj = cleanDoc.length > 11;
        await crmPool.query(
          `INSERT INTO crm_customers (id, name, fantasy_name, cnpj, cpf, phone, city, state, relationship_type, commercial_origin, acquisition_origin, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'comprador','distribuicao','em_analise',NOW(),NOW())`,
          [
            customerId,
            cli.razao_social || cli.nome_fantasia || `Cliente Omie ${omieClientId}`,
            cli.nome_fantasia || null,
            isCnpj ? cleanDoc : null,
            !isCnpj ? cleanDoc : null,
            cli.telefone1_numero ? `(${cli.telefone1_ddd || ''}) ${cli.telefone1_numero}` : null,
            cli.cidade || null,
            cli.estado || null,
          ]
        );
      }
    }
  }

  if (!customerId) {
    return { handled: false, reason: 'customer_document_missing' };
  }

  const orderId = `ord_omie_${crypto.randomBytes(6).toString('hex')}`;
  const orderDate = parseBrDate(p.infoCadastro?.dFat || p.infoCadastro?.dInc || p.cabecalho?.data_previsao);
  const netAmount = Number(p.total_pedido?.valor_total_pedido || event.valorTotal || 0);
  const discount = Number(p.total_pedido?.valor_descontos || 0);

  const upsertRes = await crmPool.query(
    `INSERT INTO crm_orders (
       id, customer_id, origin, supplier, external_id, dedup_key,
       order_date, status, gross_amount, discount_amount, net_amount, notes
     ) VALUES ($1,$2,'distribuicao','Athena',$3,$4,$5,'valido',$6,$7,$8,'Sincronizado em tempo real via Webhook Omie')
     ON CONFLICT (dedup_key) DO UPDATE SET
       status = 'valido',
       gross_amount = EXCLUDED.gross_amount,
       discount_amount = EXCLUDED.discount_amount,
       net_amount = EXCLUDED.net_amount,
       updated_at = NOW()
     RETURNING id`,
    [
      orderId,
      customerId,
      String(p.cabecalho?.numero_pedido || realCodigo),
      realDedupKey,
      orderDate,
      netAmount + discount,
      discount,
      netAmount,
    ]
  );

  const persistedOrderId = upsertRes.rows[0]?.id || orderId;
  await insertOmieItems(persistedOrderId, p.det).catch(() => {});

  recordAuditLog({
    actor: { name: 'Omie Webhook' },
    action: 'omie_webhook_order_synced',
    targetId: persistedOrderId,
    targetName: `Pedido Omie ${p.cabecalho?.numero_pedido || realCodigo}`,
    details: { customerId, netAmount, topic: body?.topic },
  });

  await crmIntelligenceService.recalculateAllCustomerMetrics().catch(() => {});
  if (!crm2Ativo()) await crmOperationsService.generateReguaTasks().catch(() => {});
  avisarCrm2('webhook omie (pedido)');
  baixarEstoque('webhook omie (pedido)');

  return { handled: true, action: 'upserted', orderId: persistedOrderId, customerId };
}

let omieSyncSchedulerStarted = false;
const OMIE_SYNC_INTERVAL_MS = 30 * 60 * 1000;
function startDailyOmieSyncScheduler() {
  if (omieSyncSchedulerStarted || !crmPool || require('../utils/testRunGuard').isTestRun()) return;
  omieSyncSchedulerStarted = true;
  const run = async () => {
    try {
      const r = await syncIncrementalOmieOrders();
      if (r?.skippedBecauseRunning) return;
      console.log(`[CRM Omie Sync] desde ${r.from}: novos=${r.imported}, cancelados/devolvidos=${r.cancelled}, já na planilha=${r.alreadyFromSpreadsheet}, sem mudança=${r.skipped}, erros=${r.errors}`);
    } catch (err) {
      console.error('[CRM Omie Sync] Erro:', err.message);
    }
  };
  setTimeout(run, 45000);
  // A cada 30 minutos (o webhook do Omie cobre o tempo real; esta rodada garante que nada fique de fora)
  const timer = setInterval(run, OMIE_SYNC_INTERVAL_MS);
  if (typeof timer.unref === 'function') timer.unref();
}

// Saúde da sincronização (alerta gerencial "falhas de sincronização", Plano Diretor seção 10)
const omieSyncHealth = { last_run_at: null, last_ok_at: null, last_error: null, last_error_at: null, last_result: null };
let omieSyncRunning = null;
async function syncIncrementalOmieOrders(opts = {}) {
  // Uma rodada por vez: o job diário, o botão e o agendador não se atropelam
  if (omieSyncRunning) return { skippedBecauseRunning: true, imported: 0, skipped: 0, errors: 0 };
  omieSyncHealth.last_run_at = new Date().toISOString();
  omieSyncRunning = (async () => {
    try {
      const r = await runIncrementalOmieOrders(opts);
      // Funil Vendas: orçamentos e pedidos em aberto do Omie e leads comerciais do Kommo
      if (r && !r.reason && crmPool) {
        const vendas = require('./crmVendasBoardSync');
        const omie = opts.omie || callOmieStrict;
        const cache = new Map();
        r.vendas = {
          omie: await vendas.syncOmieToVendas({ omie, resolveCustomer: (id) => resolveOmieCustomer(id, omie, cache) })
            .catch((e) => ({ error: e.message })),
          kommo: await vendas.syncKommoToVendas().catch((e) => ({ error: e.message })),
          parados: await vendas.processStalledVendasCards().catch((e) => ({ error: e.message })),
        };
      }
      omieSyncHealth.last_result = r;
      if (r && r.errors > 0) {
        omieSyncHealth.last_error = `${r.errors} pedido(s) com erro na última sincronização`;
        omieSyncHealth.last_error_at = omieSyncHealth.last_run_at;
      } else if (!r?.reason) {
        omieSyncHealth.last_ok_at = omieSyncHealth.last_run_at;
        omieSyncHealth.last_error = null;
      } else {
        omieSyncHealth.last_error = r.reason === 'omie_env_missing' ? 'Chaves do Omie não configuradas no servidor' : r.reason;
        omieSyncHealth.last_error_at = omieSyncHealth.last_run_at;
      }
      return r;
    } catch (err) {
      omieSyncHealth.last_error = err.message;
      omieSyncHealth.last_error_at = omieSyncHealth.last_run_at;
      if (crmPool) await writeSyncState({ last_run_at: omieSyncHealth.last_run_at, last_error: err.message, last_error_at: omieSyncHealth.last_run_at }).catch(() => {});
      throw err;
    } finally {
      omieSyncRunning = null;
    }
  })();
  return omieSyncRunning;
}
const getOmieSyncHealth = () => ({ ...omieSyncHealth });

module.exports = {
  backfillOrderItemsFromOmie,
  cleanOmieProductName,
  getOmieSyncHealth,
  readSyncState,
  runIncrementalOmieOrders,
  callOmieStrict,
  syncIncrementalOmieOrders,
  createManualOrder,
  handleOmieSaleWebhook,
  startDailyOmieSyncScheduler,
};
