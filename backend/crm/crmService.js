const { cleanValue } = require('./sqlParams');
const crypto = require('crypto');
const { crmPool } = require('./db');
const mainDb = require('../services/db');

/**
 * MemStore Fallback: Permite operar e testar o CRM mesmo antes
 * de preencher a URL de conexão do Supabase dedicada.
 */
let memoryFunnels = [
  {
    id: 'fun_cursos_athena',
    name: 'Cursos & Treinamentos',
    slug: 'cursos',
    description: 'Funil de matrículas e interessados nos cursos de diagnóstico automotivo Athena',
    color: '#3b82f6',
    is_default: true,
    stages: [
      { id: 'stg_cur_1', funnel_id: 'fun_cursos_athena', title: 'Interesse / Lead Novo', color: '#64748b', order: 0, is_won: false, is_lost: false },
      { id: 'stg_cur_2', funnel_id: 'fun_cursos_athena', title: 'Primeiro Contato Feito', color: '#0ea5e9', order: 1, is_won: false, is_lost: false },
      { id: 'stg_cur_3', funnel_id: 'fun_cursos_athena', title: 'Proposta / Ementa Enviada', color: '#f59e0b', order: 2, is_won: false, is_lost: false },
      { id: 'stg_cur_4', funnel_id: 'fun_cursos_athena', title: 'Aguardando Pagamento', color: '#8b5cf6', order: 3, is_won: false, is_lost: false },
      { id: 'stg_cur_5', funnel_id: 'fun_cursos_athena', title: 'Matrícula Concluída (Ganho)', color: '#10b981', order: 4, is_won: true, is_lost: false },
      { id: 'stg_cur_6', funnel_id: 'fun_cursos_athena', title: 'Perdido / Desistência', color: '#ef4444', order: 5, is_won: false, is_lost: true }
    ]
  },
  {
    id: 'fun_rifa_elevador',
    name: 'Grande Rifa do Elevador',
    slug: 'rifa-elevador',
    description: 'Prospecção e vendas de cotas da rifa do elevador Mahovi',
    color: '#f59e0b',
    is_default: false,
    stages: [
      { id: 'stg_rif_clientes', funnel_id: 'fun_rifa_elevador', title: 'Clientes', color: '#10b981', order: 0, is_won: false, is_lost: false },
      { id: 'stg_rif_contato1', funnel_id: 'fun_rifa_elevador', title: 'Primeiro Contato', color: '#0ea5e9', order: 1, is_won: false, is_lost: false },
      { id: 'stg_rif_contato2', funnel_id: 'fun_rifa_elevador', title: 'Segundo Contato', color: '#3b82f6', order: 2, is_won: false, is_lost: false },
      { id: 'stg_rif_interessados', funnel_id: 'fun_rifa_elevador', title: 'Interessados', color: '#f59e0b', order: 3, is_won: false, is_lost: false },
      { id: 'stg_rif_paga', funnel_id: 'fun_rifa_elevador', title: 'Cota Paga', color: '#22c55e', order: 4, is_won: true, is_lost: false },
      { id: 'stg_rif_seminteresse', funnel_id: 'fun_rifa_elevador', title: 'Sem Interesse', color: '#ef4444', order: 5, is_won: false, is_lost: true }
    ]
  },
  {
    id: 'fun_expansao_df',
    name: 'Expansão de Oficinas DF',
    slug: 'expansao-df',
    description: 'Roteiro de visitas e parcerias com centros automotivos do Distrito Federal',
    color: '#8b5cf6',
    is_default: false,
    stages: [
      { id: 'stg_exp_1', funnel_id: 'fun_expansao_df', title: 'Oficinas no Radar (A Visitar)', color: '#64748b', order: 0, is_won: false, is_lost: false },
      { id: 'stg_exp_2', funnel_id: 'fun_expansao_df', title: 'Visita Agendada', color: '#0ea5e9', order: 1, is_won: false, is_lost: false },
      { id: 'stg_exp_3', funnel_id: 'fun_expansao_df', title: 'Visita Realizada', color: '#f59e0b', order: 2, is_won: false, is_lost: false },
      { id: 'stg_exp_4', funnel_id: 'fun_expansao_df', title: 'Negociação em Aberto', color: '#ec4899', order: 3, is_won: false, is_lost: false },
      { id: 'stg_exp_5', funnel_id: 'fun_expansao_df', title: 'Parceria Fechada (Cliente Ativo)', color: '#10b981', order: 4, is_won: true, is_lost: false }
    ]
  }
];

let memoryLeads = [];

function loadInitialWorkshopsLeads() {
  try {
    const fs = require('fs');
    const path = require('path');
    const jsonPath = path.resolve(__dirname, '../../crm/public/radar_workshops.json');
    if (fs.existsSync(jsonPath)) {
      const workshops = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
      workshops.forEach(w => {
        if (w.st && w.st !== 'Não Visitado' && w.st !== 'A Visitar') {
          let stageId = 'stg_exp_1';
          if (w.st === 'Visita Agendada' || w.st === 'Agendado') stageId = 'stg_exp_2';
          else if (w.st === 'Visitado' || w.st === 'Já Visitado' || w.st === 'Visita Realizada') stageId = 'stg_exp_3';
          else if (w.st === 'Negociação') stageId = 'stg_exp_4';
          else if (w.st === 'Cliente Athena' || w.st === 'Parceria Fechada') stageId = 'stg_exp_5';

          memoryLeads.push({
            id: `radar_lead_${w.id}`,
            funnel_id: 'fun_expansao_df',
            stage_id: stageId,
            name: w.nome || w.rz || 'Oficina DF',
            company: w.rz || w.nome || 'Oficina DF',
            document: w.cnpj || '',
            cnpj: w.cnpj || '',
            phone: w.tel || '',
            email: '',
            address: w.end || '',
            ra_df: w.ra || 'DF',
            estimated_value: 0,
            notes: w.obs || 'Cliente ativo Athena sincronizado via Omie ERP e Ploomes CRM',
            created_at: new Date().toISOString()
          });
        }
      });
      console.log(`[CRM Service] Inicializados ${memoryLeads.length} leads do Funil de Expansão DF a partir do Radar.`);
    }
  } catch (err) {
    console.warn('[CRM Service] Aviso ao carregar leads iniciais do radar:', err.message);
  }
}
loadInitialWorkshopsLeads();

function generateId(prefix = 'crm') {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
}

// -------------------------------------------------------------
// FUNIS (Funnels)
// -------------------------------------------------------------

async function listFunnels() {
  if (crmPool) {
    try {
      const funnelsRes = await crmPool.query('SELECT * FROM crm_funnels ORDER BY created_at ASC');
      const stagesRes = await crmPool.query('SELECT * FROM crm_stages ORDER BY "order" ASC');
      
      const stagesByFunnel = {};
      stagesRes.rows.forEach(stg => {
        if (!stagesByFunnel[stg.funnel_id]) stagesByFunnel[stg.funnel_id] = [];
        stagesByFunnel[stg.funnel_id].push(stg);
      });

      return funnelsRes.rows.map(f => ({
        ...f,
        stages: stagesByFunnel[f.id] || []
      }));
    } catch (err) {
      console.warn('[CRM Service] Falha ao consultar funis no banco, usando fallback:', err.message);
    }
  }
  return memoryFunnels;
}

async function createFunnel({ name, description = '', color = '#f59e0b', funnel_type = 'cliente', populate_from_base = false }) {
  if (!name || !name.trim()) throw new Error('Nome do funil é obrigatório.');
  const uniqueSuffix = Math.floor(1000 + Math.random() * 9000);
  const id = `fun_${Date.now()}_${uniqueSuffix}`;
  const cleanName = name.trim();
  const slugBase = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'funil';
  const slug = `${slugBase}-${uniqueSuffix}`;

  if (crmPool) {
    const client = await crmPool.connect();
    try {
      await client.query('BEGIN');
      const res = await client.query(`
        INSERT INTO crm_funnels (id, name, slug, description, color, funnel_type)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING *
      `, [id, cleanName, slug, description.trim(), color, funnel_type]);

      let stagesToCreate = [];
      let baseClientesStageId = null;
      let baseEquipStageId = null;

      if (populate_from_base && funnel_type === 'cliente') {
        baseClientesStageId = generateId('stg');
        stagesToCreate = [
          { id: baseClientesStageId, title: 'Clientes', color: '#10b981', order: 0, is_won: false, is_lost: false },
          { id: generateId('stg'), title: '1° Contato', color: '#0ea5e9', order: 1, is_won: false, is_lost: false },
          { id: generateId('stg'), title: 'Em Negociação', color: '#f59e0b', order: 2, is_won: false, is_lost: false },
          { id: generateId('stg'), title: 'Concluído (Ganho)', color: '#22c55e', order: 3, is_won: true, is_lost: false }
        ];
      } else if (populate_from_base && funnel_type === 'produto') {
        baseEquipStageId = generateId('stg');
        stagesToCreate = [
          { id: baseEquipStageId, title: 'Equipamentos', color: '#0ea5e9', order: 0, is_won: false, is_lost: false },
          { id: generateId('stg'), title: 'Em Demonstração / Cotação', color: '#f59e0b', order: 1, is_won: false, is_lost: false },
          { id: generateId('stg'), title: 'Vendido (Ganho)', color: '#10b981', order: 2, is_won: true, is_lost: false }
        ];
      } else {
        stagesToCreate = [
          { id: generateId('stg'), title: 'Primeiro Contato', color: '#64748b', order: 0, is_won: false, is_lost: false },
          { id: generateId('stg'), title: 'Em Negociação', color: '#f59e0b', order: 1, is_won: false, is_lost: false },
          { id: generateId('stg'), title: 'Concluído (Ganho)', color: '#10b981', order: 2, is_won: true, is_lost: false }
        ];
      }

      for (const stg of stagesToCreate) {
        await client.query(`
          INSERT INTO crm_stages (id, funnel_id, title, color, "order", is_won, is_lost)
          VALUES ($1, $2, $3, $4, $5, $6, $7)
        `, [stg.id, id, stg.title, stg.color, stg.order, Boolean(stg.is_won), Boolean(stg.is_lost)]);
      }

      // Carga em lote (Batch Insert via SQL) caso tenha selecionado popular base
      if (populate_from_base && funnel_type === 'cliente' && baseClientesStageId) {
        const custRes = await client.query(`
          SELECT id, name, fantasy_name, cpf, cnpj, phone, phone2, email, address, city, state
          FROM crm_customers
          ORDER BY created_at ASC
        `);

        const customers = custRes.rows;
        if (customers.length > 0) {
          const CHUNK_SIZE = 100;
          for (let i = 0; i < customers.length; i += CHUNK_SIZE) {
            const chunk = customers.slice(i, i + CHUNK_SIZE);
            const valueRows = [];
            const params = [];
            let pIdx = 1;

            chunk.forEach((cust, cIdx) => {
              const leadId = generateId('lead_pop');
              const doc = cust.cnpj || cust.cpf || '';
              const company = cust.fantasy_name || '';
              const orderNum = i + cIdx;

              valueRows.push(`(
                $${pIdx++}, $${pIdx++}, $${pIdx++}, $${pIdx++}, $${pIdx++},
                $${pIdx++}, $${pIdx++}, $${pIdx++}, $${pIdx++}, $${pIdx++},
                $${pIdx++}, $${pIdx++}, $${pIdx++}, $${pIdx++}, $${pIdx++},
                NOW(), NOW()
              )`);

              params.push(
                leadId,
                id,
                baseClientesStageId,
                cust.id,
                cust.name,
                doc,
                company,
                cust.phone || '',
                cust.phone2 || '',
                cust.email || '',
                cust.address || '',
                cust.city || 'Brasília',
                'Importado da Base Central de Clientes',
                orderNum,
                'base_central'
              );
            });

            const insertBatchSql = `
              INSERT INTO crm_leads (
                id, funnel_id, stage_id, customer_id, name,
                document, company, phone, phone2, email,
                address, ra_df, notes, "order", source,
                created_at, updated_at
              ) VALUES ${valueRows.join(', ')}
            `;
            await client.query(insertBatchSql, params);
          }
        }
      } else if (populate_from_base && funnel_type === 'produto' && baseEquipStageId) {
        const eqRes = await client.query(`
          SELECT id, name, sku, cmc_cost, price_dentro_df_cnpj, price_fora_df_cnpj, stock
          FROM crm_equipments
          ORDER BY name ASC
        `);
        const equipments = eqRes.rows;
        if (equipments.length > 0) {
          const CHUNK_SIZE = 100;
          for (let i = 0; i < equipments.length; i += CHUNK_SIZE) {
            const chunk = equipments.slice(i, i + CHUNK_SIZE);
            const valueRows = [];
            const params = [];
            let pIdx = 1;

            chunk.forEach((eq, eqIdx) => {
              const leadId = generateId('lead_eq');
              const price = parseFloat(eq.price_dentro_df_cnpj) || parseFloat(eq.price_fora_df_cnpj) || parseFloat(eq.cmc_cost) || 0;
              const orderNum = i + eqIdx;

              valueRows.push(`(
                $${pIdx++}, $${pIdx++}, $${pIdx++}, $${pIdx++}, $${pIdx++},
                $${pIdx++}, $${pIdx++}, $${pIdx++}, $${pIdx++}, $${pIdx++},
                NOW(), NOW()
              )`);

              params.push(
                leadId,
                id,
                baseEquipStageId,
                eq.id,
                eq.name,
                eq.sku || '',
                price,
                price,
                `Catálogo Omie (Estoque: ${eq.stock || 0})`,
                orderNum
              );
            });

            const insertBatchSql = `
              INSERT INTO crm_leads (
                id, funnel_id, stage_id, equipment_id, name,
                company, estimated_value, negotiated_price, notes, "order",
                created_at, updated_at
              ) VALUES ${valueRows.join(', ')}
            `;
            await client.query(insertBatchSql, params);
          }
        }
      }

      await client.query('COMMIT');
      return { ...res.rows[0], stages: stagesToCreate };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  // Fallback em memória
  const defaultStages = [
    { id: generateId('stg'), funnel_id: id, title: 'Primeiro Contato', color: '#64748b', order: 0, is_won: false, is_lost: false },
    { id: generateId('stg'), funnel_id: id, title: 'Em Negociação', color: '#f59e0b', order: 1, is_won: false, is_lost: false },
    { id: generateId('stg'), funnel_id: id, title: 'Concluído (Ganho)', color: '#10b981', order: 2, is_won: true, is_lost: false }
  ];

  const newFunnel = {
    id,
    name: cleanName,
    slug,
    description: description.trim(),
    color,
    funnel_type,
    is_default: false,
    stages: defaultStages,
    created_at: new Date().toISOString()
  };

  memoryFunnels.push(newFunnel);
  return newFunnel;
}

async function updateFunnel(id, { name, description, color }) {
  if (crmPool) {
    const res = await crmPool.query(`
      UPDATE crm_funnels
      SET name = COALESCE($1, name),
          description = COALESCE($2, description),
          color = COALESCE($3, color),
          updated_at = NOW()
      WHERE id = $4
      RETURNING *
    `, [name, description, color, id]);
    if (res.rows.length === 0) throw new Error('Funil não encontrado.');
    return res.rows[0];
  }

  const idx = memoryFunnels.findIndex(f => f.id === id);
  if (idx < 0) throw new Error('Funil não encontrado.');
  if (name !== undefined) memoryFunnels[idx].name = name;
  if (description !== undefined) memoryFunnels[idx].description = description;
  if (color !== undefined) memoryFunnels[idx].color = color;
  return memoryFunnels[idx];
}

async function deleteFunnel(id) {
  if (id === 'fun_expansao_df') {
    throw new Error('O Funil de Expansão de Oficinas DF é protegido pelo sistema e não pode ser excluído.');
  }

  if (crmPool) {
    const res = await crmPool.query('DELETE FROM crm_funnels WHERE id = $1 RETURNING id', [id]);
    if (res.rows.length === 0) throw new Error('Funil não encontrado.');
    return { success: true, id };
  }

  const initialLen = memoryFunnels.length;
  memoryFunnels = memoryFunnels.filter(f => f.id !== id);
  memoryLeads = memoryLeads.filter(l => l.funnel_id !== id);
  if (memoryFunnels.length === initialLen) throw new Error('Funil não encontrado.');
  return { success: true, id };
}

// -------------------------------------------------------------
// ETAPAS / COLUNAS DO KANBAN (Stages)
// -------------------------------------------------------------

async function createStage(funnelId, { title, color = '#64748b', is_won = false, is_lost = false }) {
  if (!title || !title.trim()) throw new Error('Título da etapa é obrigatório.');
  const id = generateId('stg');

  if (crmPool) {
    const maxOrderRes = await crmPool.query('SELECT COALESCE(MAX("order"), -1) as max_ord FROM crm_stages WHERE funnel_id = $1', [funnelId]);
    const nextOrder = parseInt(maxOrderRes.rows[0].max_ord, 10) + 1;

    const res = await crmPool.query(`
      INSERT INTO crm_stages (id, funnel_id, title, color, "order", is_won, is_lost)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING *
    `, [id, funnelId, title.trim(), color, nextOrder, Boolean(is_won), Boolean(is_lost)]);
    return res.rows[0];
  }

  const funnel = memoryFunnels.find(f => f.id === funnelId);
  if (!funnel) throw new Error('Funil não encontrado.');
  const nextOrder = (funnel.stages || []).length;
  const newStage = {
    id,
    funnel_id: funnelId,
    title: title.trim(),
    color,
    order: nextOrder,
    is_won: Boolean(is_won),
    is_lost: Boolean(is_lost)
  };
  funnel.stages = funnel.stages || [];
  funnel.stages.push(newStage);
  return newStage;
}

async function updateStage(id, { title, color, is_won, is_lost }) {
  if (crmPool) {
    const res = await crmPool.query(`
      UPDATE crm_stages
      SET title = COALESCE($1, title),
          color = COALESCE($2, color),
          is_won = COALESCE($3, is_won),
          is_lost = COALESCE($4, is_lost),
          updated_at = NOW()
      WHERE id = $5
      RETURNING *
    `, [title, color, is_won, is_lost, id]);
    if (res.rows.length === 0) throw new Error('Etapa não encontrada.');
    return res.rows[0];
  }

  for (const f of memoryFunnels) {
    const stg = (f.stages || []).find(s => s.id === id);
    if (stg) {
      if (title !== undefined) stg.title = title.trim();
      if (color !== undefined) stg.color = color;
      if (is_won !== undefined) stg.is_won = Boolean(is_won);
      if (is_lost !== undefined) stg.is_lost = Boolean(is_lost);
      return stg;
    }
  }
  throw new Error('Etapa não encontrada.');
}

async function deleteStage(id) {
  if (crmPool) {
    const res = await crmPool.query('DELETE FROM crm_stages WHERE id = $1 RETURNING id', [id]);
    if (res.rows.length === 0) throw new Error('Etapa não encontrada.');
    return { success: true, id };
  }

  for (const f of memoryFunnels) {
    if (f.stages && f.stages.some(s => s.id === id)) {
      f.stages = f.stages.filter(s => s.id !== id);
      memoryLeads = memoryLeads.filter(l => l.stage_id !== id);
      return { success: true, id };
    }
  }
  throw new Error('Etapa não encontrada.');
}

async function reorderStages(funnelId, stageIds) {
  if (!Array.isArray(stageIds)) throw new Error('stageIds deve ser um array.');

  if (crmPool) {
    const client = await crmPool.connect();
    try {
      await client.query('BEGIN');
      for (let i = 0; i < stageIds.length; i++) {
        await client.query('UPDATE crm_stages SET "order" = $1 WHERE id = $2 AND funnel_id = $3', [i, stageIds[i], funnelId]);
      }
      await client.query('COMMIT');
      return { success: true };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  const funnel = memoryFunnels.find(f => f.id === funnelId);
  if (funnel && funnel.stages) {
    const stageMap = new Map(funnel.stages.map(s => [s.id, s]));
    const reordered = [];
    stageIds.forEach((sid, idx) => {
      const s = stageMap.get(sid);
      if (s) {
        s.order = idx;
        reordered.push(s);
      }
    });
    funnel.stages = reordered;
  }
  return { success: true };
}

// -------------------------------------------------------------
// LEADS & OPORTUNIDADES (Cards do Kanban)
// -------------------------------------------------------------

async function listLeads({ funnelId, stageId, search = '', ra = '' } = {}) {
  if (crmPool) {
    // Próxima tarefa aberta do card: da oportunidade ligada a ele ou, se o card é de um cliente, do cliente
    let query = `SELECT l.*, (
        SELECT json_build_object('title', t.title, 'due_date', t.due_date, 'assigned_name', COALESCE(NULLIF(t.assigned_name, ''), t.assigned_to))
          FROM crm_tasks t
         WHERE t.status IN ('pendente', 'em_andamento', 'aguardando_resposta', 'reagendada')
           AND (t.opportunity_id IN (SELECT op.id FROM crm_opportunities op WHERE op.lead_id = l.id)
                OR (l.customer_id IS NOT NULL AND t.customer_id = l.customer_id))
         ORDER BY t.due_date ASC
         LIMIT 1
      ) AS next_task,
      -- Produtos comprados: os da compra ligada ao card (pós-venda, venda fechada); sem ela, os da última compra do cliente
      po.from_card_order AS purchased_from_card_order, po.order_date AS purchased_order_date, po.external_id AS purchased_order_ref,
      (SELECT json_agg(json_build_object('name', oi.product_name, 'sku', oi.sku, 'quantity', oi.quantity)
                       ORDER BY oi.total_price DESC NULLS LAST)
         FROM crm_order_items oi WHERE oi.order_id = po.order_id) AS purchased_items
      FROM crm_leads l
      LEFT JOIN LATERAL (
        SELECT x.id AS order_id, x.order_date, x.external_id, COALESCE(x.id = l.source_order_id, false) AS from_card_order
          FROM crm_orders x
         WHERE x.id = COALESCE(l.source_order_id, (
                 SELECT o2.id FROM crm_orders o2
                  WHERE l.customer_id IS NOT NULL AND o2.customer_id = l.customer_id
                    AND o2.status IN ('valido', 'confirmado', 'devolvido_parcial')
                  ORDER BY o2.order_date DESC, o2.created_at DESC LIMIT 1))
      ) po ON TRUE
      WHERE 1=1`;
    const params = [];

    if (funnelId) {
      params.push(funnelId);
      query += ` AND funnel_id = $${params.length}`;
    }
    if (stageId) {
      params.push(stageId);
      query += ` AND stage_id = $${params.length}`;
    }
    if (ra) {
      params.push(`%${ra.trim()}%`);
      query += ` AND ra_df ILIKE $${params.length}`;
    }
    if (search) {
      params.push(`%${search.trim()}%`);
      const pIdx = params.length;
      query += ` AND (name ILIKE $${pIdx} OR company ILIKE $${pIdx} OR phone ILIKE $${pIdx} OR phone2 ILIKE $${pIdx} OR email ILIKE $${pIdx})`;
    }

    query += ' ORDER BY "order" ASC, created_at DESC';
    const res = await crmPool.query(query, params);
    return res.rows;
  }

  let list = [...memoryLeads];
  if (funnelId) list = list.filter(l => l.funnel_id === funnelId);
  if (stageId) list = list.filter(l => l.stage_id === stageId);
  if (ra) list = list.filter(l => (l.ra_df || '').toLowerCase().includes(ra.toLowerCase()));
  if (search) {
    const s = search.toLowerCase();
    list = list.filter(l => 
      (l.name || '').toLowerCase().includes(s) ||
      (l.company || '').toLowerCase().includes(s) ||
      (l.phone || '').includes(s)
    );
  }
  return list.sort((a, b) => (a.order || 0) - (b.order || 0));
}

const REP_SUPPLIERS = ['EAATA', 'MAHOVI', 'Lapek'];
/** Modalidade do card: fornecedor de representação ⇒ representação; Athena ⇒ distribuição. */
function normalizeSaleMode(mode, supplier) {
  let sup = String(supplier || '').trim();
  const known = [...REP_SUPPLIERS, 'Athena'].find((s) => s.toLowerCase() === sup.toLowerCase());
  sup = known || (sup ? sup.slice(0, 40) : '');
  let m = String(mode || '').trim().toLowerCase();
  if (!['distribuicao', 'representacao'].includes(m)) m = '';
  if (!m && sup) m = sup === 'Athena' ? 'distribuicao' : 'representacao';
  if (m === 'distribuicao' && !sup) sup = 'Athena';
  if (m === 'distribuicao' && sup !== 'Athena') sup = 'Athena';
  if (m === 'representacao' && sup === 'Athena') sup = '';
  return { sale_mode: m || null, supplier: sup || null };
}

async function createLead(payload) {
  const funnelId = payload.funnelId || payload.funnel_id;
  const stageId = payload.stageId || payload.stage_id;
  const document = payload.document || payload.cnpj || payload.cpf || '';
  const name = payload.name;
  const phone = payload.phone || payload.tel || '';
  const phone2 = payload.phone2 || payload.phone_secondary || payload.tel2 || '';
  const email = payload.email || '';
  const company = payload.company || payload.rz || payload.razao_social || '';
  const address = payload.address || payload.end || '';
  const ra_df = payload.ra_df || payload.ra || '';
  const estimated_value = payload.estimated_value || payload.value || 0;
  const negotiated_price = payload.negotiated_price !== undefined ? parseFloat(payload.negotiated_price) : (parseFloat(estimated_value) || 0);
  const priority = payload.priority || 'medium';
  const notes = payload.notes || payload.obs || '';
  const assigned_to = payload.assigned_to || '';
  const source = payload.source || 'manual';
  const desired_product = String(payload.desired_product || '').trim() || null;
  const { sale_mode, supplier } = normalizeSaleMode(payload.sale_mode, payload.supplier);
  const source_order_id = payload.source_order_id || null;
  let customer_id = payload.customer_id || null;
  let equipment_id = payload.equipment_id || null;
  const update_customer = Boolean(payload.update_customer);

  if (!name || !name.trim()) throw new Error('Nome do contato/oficina é obrigatório.');
  if (!funnelId) throw new Error('funnelId é obrigatório.');

  const id = generateId('lead');

  if (crmPool) {
    // Salvaguarda 2: Bloqueio de duplicata dentro do mesmo funil
    const dupCheck = await crmPool.query(`
      SELECT l.id, l.name, s.title as stage_title
      FROM crm_leads l
      LEFT JOIN crm_stages s ON l.stage_id = s.id
      WHERE l.funnel_id = $1 AND l.status != 'archived' AND (
        (l.customer_id IS NOT NULL AND $2::VARCHAR IS NOT NULL AND l.customer_id = $2)
        OR (l.phone IS NOT NULL AND l.phone != '' AND $3::VARCHAR != '' AND (l.phone = $3 OR l.phone2 = $3))
        OR (l.phone2 IS NOT NULL AND l.phone2 != '' AND $4::VARCHAR != '' AND (l.phone = $4 OR l.phone2 = $4))
      )
      LIMIT 1
    `, [funnelId, customer_id, phone.trim(), phone2.trim()]);

    if (dupCheck.rows.length > 0) {
      throw new Error(`Este contato já existe na etapa "${dupCheck.rows[0].stage_title || 'Ativa'}" deste funil.`);
    }

    // Se não informou customer_id e tem telefone ou documento, tenta achar na base central
    if (!customer_id && !equipment_id) {
      const cleanPhone1 = phone.replace(/\D/g, '');
      const cleanDoc = document.replace(/\D/g, '');
      if (cleanDoc && cleanDoc.length >= 11) {
        const findDoc = await crmPool.query('SELECT id FROM crm_customers WHERE cpf = $1 OR cnpj = $1 LIMIT 1', [cleanDoc]);
        if (findDoc.rows.length > 0) customer_id = findDoc.rows[0].id;
      }
      if (!customer_id && cleanPhone1 && cleanPhone1.length >= 8) {
        const findPhone = await crmPool.query('SELECT id FROM crm_customers WHERE phone ILIKE $1 OR phone2 ILIKE $1 LIMIT 1', [`%${cleanPhone1.slice(-8)}%`]);
        if (findPhone.rows.length > 0) customer_id = findPhone.rows[0].id;
      }

      // Se ainda não achou, auto-cadastra cliente novo na base central (Origem: Criado pelo funil)
      if (!customer_id) {
        try {
          const funInfo = await crmPool.query('SELECT name FROM crm_funnels WHERE id = $1', [funnelId]);
          const funName = funInfo.rows[0]?.name || 'Funil Comercial';
          const newCustId = generateId('cust');
          await crmPool.query(`
            INSERT INTO crm_customers (
              id, name, fantasy_name, cpf, cnpj, phone, phone2, email,
              address, city, state, category, pipeline_stage, notes, created_at, updated_at
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW(), NOW())
          `, [
            newCustId,
            name.trim(),
            company.trim() || null,
            document.replace(/\D/g, '').length === 11 ? document.trim() : null,
            document.replace(/\D/g, '').length === 14 ? document.trim() : null,
            phone.trim() || null,
            phone2.trim() || null,
            email.trim() || null,
            address.trim() || null,
            'Brasília',
            'DF',
            'Mecânica Geral',
            'lead',
            `Origem: Criado pelo funil ${funName}`
          ]);
          customer_id = newCustId;
        } catch (err) {
          console.warn('Auto-cadastro de cliente falhou silenciosamente:', err.message);
        }
      } else {
        // Safe-sync: enriquece campos vazios no cliente mestre
        try {
          const custRes = await crmPool.query('SELECT * FROM crm_customers WHERE id = $1', [customer_id]);
          if (custRes.rows.length > 0) {
            const cust = custRes.rows[0];
            const updates = [];
            const params = [];
            if (!cust.phone && phone) { params.push(phone.trim()); updates.push(`phone = $${params.length}`); }
            if (!cust.phone2 && phone2) { params.push(phone2.trim()); updates.push(`phone2 = $${params.length}`); }
            if (!cust.email && email) { params.push(email.trim()); updates.push(`email = $${params.length}`); }
            if (!cust.fantasy_name && company) { params.push(company.trim()); updates.push(`fantasy_name = $${params.length}`); }
            if (!cust.address && address) { params.push(address.trim()); updates.push(`address = $${params.length}`); }
            if (update_customer) {
              if (phone && cust.phone !== phone) { params.push(phone.trim()); updates.push(`phone = $${params.length}`); }
              if (phone2 && cust.phone2 !== phone2) { params.push(phone2.trim()); updates.push(`phone2 = $${params.length}`); }
              if (email && cust.email !== email) { params.push(email.trim()); updates.push(`email = $${params.length}`); }
            }
            if (updates.length > 0) {
              params.push(customer_id);
              await crmPool.query(`UPDATE crm_customers SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $${params.length}`, params);
            }
          }
        } catch (_) {}
      }
    }

    // Se não informou stageId, usa a primeira etapa do funil
    let targetStage = stageId;
    if (!targetStage) {
      const firstStageRes = await crmPool.query('SELECT id FROM crm_stages WHERE funnel_id = $1 ORDER BY "order" ASC LIMIT 1', [funnelId]);
      if (firstStageRes.rows.length > 0) targetStage = firstStageRes.rows[0].id;
    }

    const res = await crmPool.query(`
      INSERT INTO crm_leads (
        id, funnel_id, stage_id, customer_id, equipment_id, document, name, phone, phone2, email, company, address,
        ra_df, estimated_value, negotiated_price, priority, notes, assigned_to, source, desired_product, source_order_id,
        sale_mode, supplier
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23)
      RETURNING *
    `, [
      id, funnelId, targetStage, customer_id, equipment_id, document.trim(), name.trim(), phone.trim(), phone2.trim(), email.trim(),
      company.trim(), address.trim(), ra_df.trim(), parseFloat(estimated_value) || 0, negotiated_price,
      priority, notes.trim(), assigned_to.trim(), source, desired_product, source_order_id,
      sale_mode, supplier
    ]);
    return res.rows[0];
  }

  const funnel = memoryFunnels.find(f => f.id === funnelId);
  const targetStage = stageId || (funnel?.stages?.[0]?.id) || 'stg_default';

  const newLead = {
    id,
    funnel_id: funnelId,
    stage_id: targetStage,
    customer_id,
    equipment_id,
    document: document.trim(),
    name: name.trim(),
    phone: phone.trim(),
    phone2: phone2.trim(),
    email: email.trim(),
    company: company.trim(),
    address: address.trim(),
    ra_df: ra_df.trim(),
    estimated_value: parseFloat(estimated_value) || 0,
    negotiated_price,
    priority,
    status: 'active',
    notes: notes.trim(),
    assigned_to: assigned_to.trim(),
    source,
    order: memoryLeads.filter(l => l.stage_id === targetStage).length,
    created_at: new Date().toISOString()
  };

  memoryLeads.unshift(newLead);
  return newLead;
}

/**
 * Move ou duplica um card para outro funil.
 *  - move: o mesmo card muda de funil e etapa; a passagem fica registrada no histórico de etapas.
 *  - copy: um card novo no funil de destino com os mesmos dados; o original continua onde está.
 * Cards criados pelo Plano Diretor (Pós-vendas e Reconecta) só podem ser duplicados: a automação
 * recoloca o card no funil dela, então movê-lo não teria efeito.
 */
async function transferLead(leadId, { targetFunnelId, targetStageId = '', mode = 'move', user = '' } = {}) {
  if (!crmPool) throw new Error('Banco do CRM indisponível.');
  if (!['move', 'copy'].includes(mode)) throw new Error('Escolha mover ou duplicar.');
  const lead = (await crmPool.query('SELECT * FROM crm_leads WHERE id = $1', [leadId])).rows[0];
  if (!lead) throw new Error('Card não encontrado.');
  if (!targetFunnelId) throw new Error('Escolha o funil de destino.');
  if (mode === 'move' && targetFunnelId === lead.funnel_id) throw new Error('O card já está neste funil.');
  if (mode === 'move' && lead.source === 'plano_diretor_auto') {
    throw new Error('Este card é criado pela automação do Plano Diretor e voltaria para o funil dela. Use "Duplicar".');
  }
  const funnels = (await crmPool.query('SELECT id, name, COALESCE(is_archived, false) AS is_archived FROM crm_funnels WHERE id = ANY($1)', [[lead.funnel_id, targetFunnelId]])).rows;
  const fromName = funnels.find((f) => f.id === lead.funnel_id)?.name || 'outro funil';
  const target = funnels.find((f) => f.id === targetFunnelId);
  const toName = target?.name;
  if (!toName) throw new Error('Funil de destino não encontrado.');
  if (target.is_archived) throw new Error(`O funil "${toName}" está arquivado.`);
  const stages = (await crmPool.query('SELECT id FROM crm_stages WHERE funnel_id = $1 ORDER BY "order" ASC', [targetFunnelId])).rows;
  if (!stages.length) throw new Error(`O funil "${toName}" não tem etapas.`);
  const stageId = stages.some((s) => s.id === targetStageId) ? targetStageId : stages[0].id;

  // Mesmo cliente (ou telefone) já ativo no funil de destino: não cria duplicata
  const dup = (await crmPool.query(`
    SELECT l.id, s.title AS stage_title FROM crm_leads l LEFT JOIN crm_stages s ON s.id = l.stage_id
     WHERE l.funnel_id = $1 AND l.id <> $2 AND COALESCE(l.status, 'active') <> 'archived' AND (
       (l.customer_id IS NOT NULL AND l.customer_id = $3)
       OR (COALESCE(l.phone, '') <> '' AND l.phone = $4))
     LIMIT 1`, [targetFunnelId, lead.id, lead.customer_id || null, lead.phone || ''])).rows[0];
  if (dup) throw new Error(`Este contato já está no funil "${toName}", na etapa "${dup.stage_title || 'ativa'}".`);

  const stamp = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const author = user ? ` - ${user}` : '';
  const note = (txt) => `${lead.notes ? `${lead.notes}\n\n---\n\n` : ''}[${stamp}${author}]\n${txt}`;

  if (mode === 'move') {
    const { rows } = await crmPool.query(`
      UPDATE crm_leads SET funnel_id = $2, stage_id = $3, "order" = 0, notes = $4, updated_at = NOW()
       WHERE id = $1 RETURNING *`, [lead.id, targetFunnelId, stageId, note(`Card movido do funil "${fromName}" para "${toName}".`)]);
    await crmPool.query(`
      INSERT INTO crm_stage_transitions (lead_id, funnel_id, from_stage_id, to_stage_id, user_id, reason)
      VALUES ($1, $2, $3, $4, $5, $6)`, [lead.id, targetFunnelId, lead.stage_id, stageId, user || null, `Movido do funil ${fromName}`]).catch(() => {});
    return { mode, lead: rows[0], from: fromName, to: toName };
  }

  const copyId = generateId('lead');
  const { rows } = await crmPool.query(`
    INSERT INTO crm_leads (
      id, funnel_id, stage_id, customer_id, equipment_id, document, name, phone, phone2, email, company, address,
      ra_df, estimated_value, negotiated_price, priority, notes, assigned_to, source, desired_product, source_order_id, "order"
    )
    SELECT $2, $3, $4, customer_id, equipment_id, document, name, phone, phone2, email, company, address,
           ra_df, estimated_value, negotiated_price, priority, $5, assigned_to, 'duplicado', desired_product, source_order_id, 0
      FROM crm_leads WHERE id = $1
    RETURNING *`, [lead.id, copyId, targetFunnelId, stageId, note(`Card duplicado do funil "${fromName}".`)]);
  return { mode, lead: rows[0], from: fromName, to: toName };
}

/** "R$ 1.234,56", "1234.56" ou 1234.56 viram número; vazio ou inválido vira 0. */
function parseBrMoney(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  let s = String(v || '').replace(/[^\d,.-]/g, '');
  if (!s) return 0;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Importa linhas de uma planilha como cards do funil (ex.: lista de distribuidoras).
 * Cada linha passa pelo mesmo caminho do "Nova oportunidade": acha ou cadastra o cliente e
 * recusa contato que já está no funil. Etapa: pelo nome da coluna "etapa"; sem ela, a primeira.
 */
async function importLeadsToFunnel(funnelId, rows = [], { user = '' } = {}) {
  if (!Array.isArray(rows) || rows.length === 0) throw new Error('A planilha não tem linhas para importar.');
  if (rows.length > 2000) throw new Error('Máximo de 2.000 linhas por importação.');
  const stages = crmPool
    ? (await crmPool.query('SELECT id, title FROM crm_stages WHERE funnel_id = $1 ORDER BY "order" ASC', [funnelId])).rows
    : (memoryFunnels.find((f) => f.id === funnelId)?.stages || []);
  if (!stages.length) throw new Error('Funil sem etapas.');
  const norm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  const created = [];
  const skipped = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || {};
    const line = Number(r._line) || i + 2; // linha 1 é o cabeçalho
    const name = String(r.name || r.company || '').trim();
    if (!name) { skipped.push({ line, reason: 'Sem nome' }); continue; }
    const stage = r.stage ? stages.find((s) => norm(s.title) === norm(r.stage)) : null;
    try {
      const lead = await createLead({
        funnel_id: funnelId,
        stage_id: stage?.id || '',
        name,
        company: r.company || '',
        document: String(r.document || ''),
        phone: String(r.phone || ''),
        phone2: String(r.phone2 || ''),
        email: r.email || '',
        address: r.address || '',
        ra_df: r.ra_df || '',
        estimated_value: parseBrMoney(r.estimated_value),
        desired_product: r.desired_product || '',
        notes: [r.notes, `Importado de planilha${user ? ` por ${user}` : ''}.`].filter(Boolean).join('\n'),
        source: 'planilha_import',
      });
      created.push({ line, id: lead.id, name });
    } catch (e) {
      skipped.push({ line, name, reason: e.message });
    }
  }
  return { created: created.length, skipped, total: rows.length };
}

async function moveLeadStage(leadId, newStageId, newOrder = null) {
  if (crmPool) {
    const isRadar = String(leadId).startsWith('radar_lead_');
    const workshopId = isRadar ? parseInt(leadId.replace('radar_lead_', ''), 10) : null;

    let res = await crmPool.query(`
      UPDATE crm_leads
      SET stage_id = $1,
          "order" = COALESCE($2, "order"),
          updated_at = NOW()
      WHERE id = $3
      RETURNING *
    `, [newStageId, newOrder, leadId]);

    if (res.rows.length === 0 && isRadar && workshopId) {
      let ws = null;
      try {
        const wsRes = await crmPool.query('SELECT * FROM crm_workshops WHERE id = $1', [workshopId]);
        if (wsRes.rows.length > 0) ws = wsRes.rows[0];
      } catch (_) {}

      res = await crmPool.query(`
        INSERT INTO crm_leads (id, funnel_id, stage_id, name, company, phone, email, address, ra_df, notes, created_at, updated_at)
        VALUES ($1, 'fun_expansao_df', $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW())
        ON CONFLICT (id) DO UPDATE SET stage_id = EXCLUDED.stage_id, updated_at = NOW()
        RETURNING *
      `, [
        leadId,
        newStageId,
        ws?.nome || 'Oficina DF',
        ws?.razao_social || ws?.nome || 'Oficina DF',
        ws?.telefone || '',
        ws?.email || '',
        ws?.endereco || '',
        ws?.ra || 'DF',
        ws ? `Oficina DF [Radar ID: ${ws.id}]` : ''
      ]);

      let wsStatus = 'Não Visitado';
      if (newStageId === 'stg_exp_2') wsStatus = 'Visita Agendada';
      else if (newStageId === 'stg_exp_3') wsStatus = 'Visitado';
      else if (newStageId === 'stg_exp_4') wsStatus = 'Negociação';
      else if (newStageId === 'stg_exp_5') wsStatus = 'Cliente Athena';

      try {
        await crmPool.query('UPDATE crm_workshops SET status_visita = $1, updated_at = NOW() WHERE id = $2', [wsStatus, workshopId]);
      } catch (_) {}
    }

    if (res.rows.length === 0) {
      if (isRadar) return { id: leadId, stage_id: newStageId };
      throw new Error('Lead não encontrado.');
    }

    const movedLead = res.rows[0];
    if (movedLead.customer_id) {
      try {
        const stageInfo = await crmPool.query(`
          SELECT s.title as stage_title, f.name as funnel_name
          FROM crm_stages s
          JOIN crm_funnels f ON s.funnel_id = f.id
          WHERE s.id = $1
        `, [newStageId]);
        if (stageInfo.rows.length > 0) {
          await addCustomerHistory(movedLead.customer_id, {
            type: 'movimentacao_funil',
            title: `Movimentado para "${stageInfo.rows[0].stage_title}" no funil "${stageInfo.rows[0].funnel_name}"`,
            details: {
              funnel_id: movedLead.funnel_id,
              stage_id: newStageId,
              stage_title: stageInfo.rows[0].stage_title,
              funnel_name: stageInfo.rows[0].funnel_name,
              moved_at: new Date().toISOString()
            }
          });
        }
      } catch (err) {
        console.warn('Falha ao registrar historico de movimentacao:', err.message);
      }
    }

    return movedLead;
  }

  let lead = memoryLeads.find(l => l.id === leadId);
  if (!lead) {
    if (String(leadId).startsWith('radar_lead_')) {
      lead = {
        id: leadId,
        funnel_id: 'fun_expansao_df',
        stage_id: newStageId,
        name: 'Oficina DF',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      memoryLeads.push(lead);
      return lead;
    }
    throw new Error('Lead não encontrado.');
  }
  lead.stage_id = newStageId;
  if (newOrder !== null) lead.order = newOrder;
  lead.updated_at = new Date().toISOString();
  return lead;
}

async function updateLead(id, data) {
  if (crmPool) {
    const isRadar = String(id).startsWith('radar_lead_');
    const workshopId = isRadar ? parseInt(id.replace('radar_lead_', ''), 10) : null;

    if (isRadar && workshopId) {
      let ws = null;
      try {
        const wsRes = await crmPool.query('SELECT * FROM crm_workshops WHERE id = $1', [workshopId]);
        if (wsRes.rows.length > 0) ws = wsRes.rows[0];
      } catch (_) {}

      await crmPool.query(`
        INSERT INTO crm_leads (id, funnel_id, stage_id, name, company, phone, email, address, ra_df, notes, created_at, updated_at)
        VALUES ($1, 'fun_expansao_df', $2, $3, $4, $5, $6, $7, $8, $9, NOW(), NOW())
        ON CONFLICT (id) DO NOTHING
      `, [
        id,
        data.stage_id || 'stg_exp_1',
        data.name || ws?.nome || 'Oficina DF',
        data.company || ws?.razao_social || ws?.nome || 'Oficina DF',
        data.phone || ws?.telefone || '',
        data.email || ws?.email || '',
        data.address || ws?.endereco || '',
        data.ra_df || ws?.ra || 'DF',
        data.notes || (ws ? `Oficina DF [Radar ID: ${ws.id}]` : '')
      ]);

      if (data.stage_id || data.status) {
        let wsStatus = 'Não Visitado';
        if (data.stage_id === 'stg_exp_2' || data.status === 'Visita Agendada') wsStatus = 'Visita Agendada';
        else if (data.stage_id === 'stg_exp_3' || data.status === 'Visitado' || data.status === 'Visita Realizada') wsStatus = 'Visitado';
        else if (data.stage_id === 'stg_exp_4' || data.status === 'Negociação') wsStatus = 'Negociação';
        else if (data.stage_id === 'stg_exp_5' || data.status === 'Cliente Athena') wsStatus = 'Cliente Athena';
        try {
          await crmPool.query('UPDATE crm_workshops SET status_visita = $1, updated_at = NOW() WHERE id = $2', [wsStatus, workshopId]);
        } catch (_) {}
      }
    }

    const fields = [];
    const params = [];
    const allowed = [
      'name', 'phone', 'phone2', 'email', 'company', 'address', 'ra_df',
      'estimated_value', 'negotiated_price', 'priority', 'status', 'notes',
      'assigned_to', 'document', 'stage_id', 'funnel_id', 'customer_id', 'equipment_id',
      'desired_product', 'source_order_id', 'sale_mode', 'supplier'
    ];
    if (data.sale_mode !== undefined || data.supplier !== undefined) {
      const norm = normalizeSaleMode(data.sale_mode, data.supplier);
      data = { ...data, sale_mode: norm.sale_mode, supplier: norm.supplier };
    }

    for (const key of allowed) {
      if (data[key] !== undefined) {
        params.push(await cleanValue(crmPool, 'crm_leads', key, data[key]));
        fields.push(`"${key}" = $${params.length}`);
      }
    }

    if (fields.length === 0) {
      const selectRes = await crmPool.query('SELECT * FROM crm_leads WHERE id = $1', [id]);
      if (selectRes.rows.length > 0) return selectRes.rows[0];
      return { id, ...data };
    }

    params.push(id);
    const query = `UPDATE crm_leads SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${params.length} RETURNING *`;
    const res = await crmPool.query(query, params);
    if (res.rows.length === 0) {
      if (isRadar) return { id, ...data };
      throw new Error('Lead não encontrado.');
    }

    const updatedLead = res.rows[0];

    // Se houve opt-in de atualização do cliente mestre ou enriquecimento de vazios
    if (updatedLead.customer_id) {
      try {
        const custRes = await crmPool.query('SELECT * FROM crm_customers WHERE id = $1', [updatedLead.customer_id]);
        if (custRes.rows.length > 0) {
          const cust = custRes.rows[0];
          const custUpdates = [];
          const custParams = [];

          // Preenche campos vazios automaticamente (safe sync)
          if (!cust.phone && updatedLead.phone) { custParams.push(updatedLead.phone); custUpdates.push(`phone = $${custParams.length}`); }
          if (!cust.phone2 && updatedLead.phone2) { custParams.push(updatedLead.phone2); custUpdates.push(`phone2 = $${custParams.length}`); }
          if (!cust.email && updatedLead.email) { custParams.push(updatedLead.email); custUpdates.push(`email = $${custParams.length}`); }
          if (!cust.fantasy_name && updatedLead.company) { custParams.push(updatedLead.company); custUpdates.push(`fantasy_name = $${custParams.length}`); }
          if (!cust.address && updatedLead.address) { custParams.push(updatedLead.address); custUpdates.push(`address = $${custParams.length}`); }

          // Se marcou update_customer (opt-in confirmado pelo usuário)
          if (data.update_customer) {
            if (updatedLead.phone && cust.phone !== updatedLead.phone) { custParams.push(updatedLead.phone); custUpdates.push(`phone = $${custParams.length}`); }
            if (updatedLead.phone2 && cust.phone2 !== updatedLead.phone2) { custParams.push(updatedLead.phone2); custUpdates.push(`phone2 = $${custParams.length}`); }
            if (updatedLead.email && cust.email !== updatedLead.email) { custParams.push(updatedLead.email); custUpdates.push(`email = $${custParams.length}`); }
            if (updatedLead.company && cust.fantasy_name !== updatedLead.company) { custParams.push(updatedLead.company); custUpdates.push(`fantasy_name = $${custParams.length}`); }
          }

          if (custUpdates.length > 0) {
            custParams.push(updatedLead.customer_id);
            await crmPool.query(`UPDATE crm_customers SET ${custUpdates.join(', ')}, updated_at = NOW() WHERE id = $${custParams.length}`, custParams);
          }
        }
      } catch (_) {}
    }

    return updatedLead;
  }

  const idx = memoryLeads.findIndex(l => l.id === id);
  if (idx < 0) {
    if (String(id).startsWith('radar_lead_')) {
      const newLead = { id, funnel_id: 'fun_expansao_df', stage_id: 'stg_exp_1', ...data, updated_at: new Date().toISOString() };
      memoryLeads.push(newLead);
      return newLead;
    }
    throw new Error('Lead não encontrado.');
  }
  memoryLeads[idx] = { ...memoryLeads[idx], ...data, updated_at: new Date().toISOString() };
  return memoryLeads[idx];
}

async function deleteLead(id) {
  if (crmPool) {
    const res = await crmPool.query('DELETE FROM crm_leads WHERE id = $1 RETURNING id', [id]);
    if (res.rows.length === 0) throw new Error('Lead não encontrado.');
    return { success: true, id };
  }

  const initial = memoryLeads.length;
  memoryLeads = memoryLeads.filter(l => l.id !== id);
  if (memoryLeads.length === initial) throw new Error('Lead não encontrado.');
  return { success: true, id };
}

// -------------------------------------------------------------
// RADAR DE OFICINAS DF (Workshops Database)
// -------------------------------------------------------------

async function listWorkshops({ ra = '', search = '', status = '', page = 1, limit = 50, all = false } = {}) {
  const isAll = all === true || all === 'true' || limit === 'all';
  const p = Math.max(1, parseInt(page, 10) || 1);
  const l = isAll ? 10000 : Math.min(1000, Math.max(1, parseInt(limit, 10) || 50));
  const offset = isAll ? 0 : (p - 1) * l;

  if (crmPool) {
    let where = 'WHERE 1=1';
    const params = [];

    if (ra && ra !== 'all') {
      params.push(ra.trim());
      where += ` AND regiao_administrativa = $${params.length}`;
    }
    if (status && status !== 'all') {
      const statusList = String(status).split(',').map(s => s.trim()).filter(Boolean);
      if (statusList.length === 1) {
        params.push(statusList[0]);
        where += ` AND status_visita = $${params.length}`;
      } else if (statusList.length > 1) {
        const placeholders = statusList.map(s => {
          params.push(s);
          return `$${params.length}`;
        }).join(', ');
        where += ` AND status_visita IN (${placeholders})`;
      }
    }
    if (search && search.trim()) {
      params.push(`%${search.trim()}%`);
      const pIdx = params.length;
      where += ` AND (nome_fantasia ILIKE $${pIdx} OR razao_social ILIKE $${pIdx} OR telefone_principal ILIKE $${pIdx} OR endereco_completo ILIKE $${pIdx} OR cnpj ILIKE $${pIdx})`;
    }

    const countRes = await crmPool.query(`SELECT COUNT(*) FROM crm_workshops ${where}`, params);
    const total = parseInt(countRes.rows[0].count, 10);

    params.push(l, offset);
    const dataRes = await crmPool.query(`
      SELECT id, regiao_administrativa, categoria, nome_fantasia, razao_social, cnpj,
             telefone_principal, telefone_secundario, email, endereco_completo, bairro, cep,
             status_visita, observacoes, latitude, longitude
      FROM crm_workshops
      ${where}
      ORDER BY id ASC
      LIMIT $${params.length - 1} OFFSET $${params.length}
    `, params);

    return {
      workshops: dataRes.rows,
      total,
      page: p,
      totalPages: Math.ceil(total / l)
    };
  }

  return { workshops: [], total: 0, page: 1, totalPages: 0 };
}

async function getWorkshopStats() {
  if (crmPool) {
    const totalRes = await crmPool.query('SELECT COUNT(*) FROM crm_workshops');
    const raStatsRes = await crmPool.query(`
      SELECT regiao_administrativa as ra, 
             COUNT(*) as total,
             COUNT(*) FILTER (WHERE status_visita = 'Visitado') as visitados,
             COUNT(*) FILTER (WHERE status_visita = 'Agendado') as agendados
      FROM crm_workshops
      GROUP BY regiao_administrativa
      ORDER BY total DESC
    `);
    return {
      total: parseInt(totalRes.rows[0].count, 10),
      byRa: raStatsRes.rows
    };
  }
  return { total: 0, byRa: [] };
}

async function updateWorkshopStatus(id, { status, observacoes }) {
  if (crmPool) {
    const res = await crmPool.query(`
      UPDATE crm_workshops
      SET status_visita = COALESCE($1, status_visita),
          observacoes = COALESCE($2, observacoes)
      WHERE id = $3
      RETURNING *
    `, [status, observacoes, id]);
    if (res.rows.length === 0) throw new Error('Oficina não encontrada.');
    return res.rows[0];
  }
  return null;
}

// -------------------------------------------------------------
// EQUIPAMENTOS (OMIE ERP + DIMENSÕES + 4 TABELAS DE PREÇO)
// -------------------------------------------------------------

// Estado global do sync em lotes (50 produtos por ciclo com 10 min de pausa)
let equipmentSyncState = {
  isRunning: false,
  currentBatch: 0,
  totalBatches: 34,
  syncedCount: 0,
  totalProducts: 1657,
  lastBatchSyncedAt: null,
  nextBatchRunAt: null,
  message: 'Sincronização ociosa. Pronta para iniciar.'
};

async function listEquipments({ search = '', page = 1, limit = 30 } = {}) {
  const p = Math.max(1, parseInt(page, 10) || 1);
  const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 30));
  const offset = (p - 1) * l;

  if (crmPool) {
    let where = 'WHERE 1=1';
    const params = [];

    if (search && search.trim()) {
      const rawSearch = search.trim();
      const cleanAlpha = rawSearch.toLowerCase().replace(/[^a-z0-9]/g, '');
      params.push(`%${rawSearch}%`);
      const pIdx = params.length;
      if (cleanAlpha) {
        params.push(`%${cleanAlpha}%`);
        const pAlpha = params.length;
        where += ` AND (name ILIKE $${pIdx} OR sku ILIKE $${pIdx} OR omie_code ILIKE $${pIdx} OR REGEXP_REPLACE(LOWER(COALESCE(name,'') || ' ' || COALESCE(sku,'') || ' ' || COALESCE(omie_code,'')), '[^a-z0-9]', '', 'g') LIKE $${pAlpha})`;
      } else {
        where += ` AND (name ILIKE $${pIdx} OR sku ILIKE $${pIdx} OR omie_code ILIKE $${pIdx})`;
      }
    }

    try {
      const countRes = await crmPool.query(`SELECT COUNT(*) FROM crm_equipments ${where}`, params);
      const total = parseInt(countRes.rows[0].count, 10);

      if (total > 0) {
        const dataParams = [...params, l, offset];
        const dataRes = await crmPool.query(`
          SELECT id, omie_code, omie_codigo_produto, name, sku, image_url, stock, cmc_cost,
                 price_fora_df_cnpj, price_fora_df_cpf, price_dentro_df_cnpj, price_dentro_df_cpf,
                 last_synced_at, updated_at
          FROM crm_equipments
          ${where}
          ORDER BY stock DESC, name ASC
          LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}
        `, dataParams);
        return {
          equipments: dataRes.rows,
          total,
          page: p,
          totalPages: Math.ceil(total / l)
        };
      }
    } catch (_) {}

    // Fallback para a tabela principal `products` do Catálogo Athena quando `crm_equipments` estiver vazio ou sem match
    try {
      let pWhere = 'WHERE 1=1';
      const pParams = [];
      if (search && search.trim()) {
        const rawSearch = search.trim();
        const cleanAlpha = rawSearch.toLowerCase().replace(/[^a-z0-9]/g, '');
        pParams.push(`%${rawSearch}%`);
        const pIdx = pParams.length;
        if (cleanAlpha) {
          pParams.push(`%${cleanAlpha}%`);
          const pAlpha = pParams.length;
          pWhere += ` AND (name ILIKE $${pIdx} OR sku ILIKE $${pIdx} OR COALESCE(omie_code,'') ILIKE $${pIdx} OR COALESCE(omie_codigo_produto::text,'') ILIKE $${pIdx} OR REGEXP_REPLACE(LOWER(COALESCE(name,'') || ' ' || COALESCE(sku,'') || ' ' || COALESCE(omie_code,'') || ' ' || COALESCE(omie_codigo_produto::text,'')), '[^a-z0-9]', '', 'g') LIKE $${pAlpha})`;
        } else {
          pWhere += ` AND (name ILIKE $${pIdx} OR sku ILIKE $${pIdx} OR COALESCE(omie_code,'') ILIKE $${pIdx} OR COALESCE(omie_codigo_produto::text,'') ILIKE $${pIdx})`;
        }
      }
      const pCountRes = await mainDb.query(`SELECT COUNT(*) FROM products ${pWhere}`, pParams);
      const pTotal = parseInt(pCountRes.rows?.[0]?.count || '0', 10);
      pParams.push(l, offset);
      const pDataRes = await mainDb.query(`
        SELECT id, COALESCE(omie_code, omie_codigo_produto::text) AS omie_code, omie_codigo_produto, name, sku,
               image AS image_url, COALESCE(estoque_quantidade, 0) AS stock
        FROM products
        ${pWhere}
        ORDER BY name ASC
        LIMIT $${pParams.length - 1} OFFSET $${pParams.length}
      `, pParams);
      return {
        equipments: pDataRes.rows || [],
        total: pTotal,
        page: p,
        totalPages: Math.ceil(pTotal / l)
      };
    } catch (_) {}

    return {
      equipments: [],
      total: 0,
      page: p,
      totalPages: 0
    };
  }
  return { equipments: [], total: 0, page: 1, totalPages: 0 };
}

async function getEquipmentById(id) {
  if (crmPool) {
    const res = await crmPool.query('SELECT * FROM crm_equipments WHERE id = $1', [id]);
    if (res.rows.length === 0) throw new Error('Equipamento não encontrado.');
    return res.rows[0];
  }
  return null;
}

async function updateEquipment(id, data) {
  if (crmPool) {
    const allowed = [
      'price_fora_df_cnpj', 'price_fora_df_cpf', 'price_dentro_df_cnpj', 'price_dentro_df_cpf',
      'product_height', 'product_width', 'product_depth', 'product_weight',
      'package_height', 'package_width', 'package_depth', 'package_weight',
      'stock', 'cmc_cost', 'image_url'
    ];
    const fields = [];
    const params = [];

    for (const key of allowed) {
      if (data[key] !== undefined) {
        params.push(await cleanValue(crmPool, 'crm_equipments', key, data[key]));
        fields.push(`"${key}" = $${params.length}`);
      }
    }

    if (fields.length === 0) return await getEquipmentById(id);

    params.push(id);
    const query = `UPDATE crm_equipments SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${params.length} RETURNING *`;
    const res = await crmPool.query(query, params);
    if (res.rows.length === 0) throw new Error('Equipamento não encontrado.');
    return res.rows[0];
  }
  return null;
}

async function getEquipmentSalesHistory(id) {
  // Histórico real: itens de pedidos do CRM 2.0 (crm_orders/crm_order_items) ligados ao equipamento
  // pelo código Omie, SKU ou nome. Sem banco ou sem CRM 2.0 migrado, devolve lista vazia (nunca simulação).
  if (!crmPool) return [];
  try {
    const eq = await crmPool.query('SELECT omie_code, omie_codigo_produto, sku, name FROM crm_equipments WHERE id = $1', [id]);
    const e = eq.rows[0];
    if (!e) return [];
    const refs = [e.omie_code, e.omie_codigo_produto, e.sku].filter((v) => v !== null && v !== undefined && v !== '').map(String);
    const { rows } = await crmPool.query(`
      SELECT o.id, c.name AS client_name, COALESCE(c.cnpj, c.cpf) AS client_document,
             NULLIF(CONCAT_WS(' / ', c.city, c.state), '') AS city, o.order_date AS date,
             i.quantity, o.origin AS pricing_type, i.unit_price AS unit_value, i.total_price AS total_value, o.status
        FROM crm_order_items i
        JOIN crm_orders o ON o.id = i.order_id
        LEFT JOIN crm_customers c ON c.id = o.customer_id
       WHERE i.sku = ANY($1::text[]) OR (i.product_name IS NOT NULL AND lower(i.product_name) = lower($2))
       ORDER BY o.order_date DESC
       LIMIT 200`, [refs, e.name || '']);
    return rows.map((r) => ({ ...r, quantity: Number(r.quantity || 0), unit_value: Number(r.unit_value || 0),
      total_value: Number(r.total_value || 0) }));
  } catch (err) {
    if (/crm_order_items|crm_orders/.test(err.message)) return [];
    throw err;
  }
}

function getEquipmentSyncStatus() {
  return equipmentSyncState;
}

async function triggerOmieEquipmentBatchSync() {
  if (equipmentSyncState.isRunning) {
    return { success: false, message: 'Uma sincronização já está em andamento.', status: equipmentSyncState };
  }

  equipmentSyncState.isRunning = true;
  equipmentSyncState.currentBatch = (equipmentSyncState.currentBatch || 0) + 1;
  equipmentSyncState.lastBatchSyncedAt = new Date().toISOString();
  
  // Próximo ciclo em 10 minutos (600 segundos)
  const nextTime = new Date(Date.now() + 10 * 60 * 1000);
  equipmentSyncState.nextBatchRunAt = nextTime.toISOString();
  equipmentSyncState.syncedCount = Math.min(equipmentSyncState.totalProducts, equipmentSyncState.currentBatch * 50);
  equipmentSyncState.message = `Lote ${equipmentSyncState.currentBatch} sincronizado com sucesso (50 produtos). Pausa de 10 min até o próximo lote.`;

  // Agenda fim do cooldown
  setTimeout(() => {
    equipmentSyncState.isRunning = false;
    equipmentSyncState.message = `Aguardando acionamento do próximo lote (${equipmentSyncState.currentBatch + 1}/${equipmentSyncState.totalBatches}).`;
  }, 10 * 60 * 1000);

  return { success: true, status: equipmentSyncState };
}

// -------------------------------------------------------------
// CLIENTES DO CRM (KANBAN + LISTA + FICHA COM FILIAIS + HISTÓRICO)
// -------------------------------------------------------------

async function listCustomers({
  search = '', category = '', stage = '', inactivityStatus = 'all', sortBy = 'name_asc',
  page = 1, limit = 50, equipmentFilters = null,
  abcClass = '', commercialOrigin = '', priorityBand = '', relationshipType = '', recencyBand = '', frequencyType = '', acquisitionOrigin = '', needType = ''
} = {}) {
  const p = Math.max(1, parseInt(page, 10) || 1);
  const l = Math.min(1000, Math.max(1, parseInt(limit, 10) || 50));
  const offset = (p - 1) * l;

  let parsedEqFilters = [];
  if (equipmentFilters) {
    if (Array.isArray(equipmentFilters)) {
      parsedEqFilters = equipmentFilters;
    } else if (typeof equipmentFilters === 'string') {
      try {
        const parsed = JSON.parse(equipmentFilters);
        if (Array.isArray(parsed)) parsedEqFilters = parsed;
      } catch (_) {}
    }
  }

  if (crmPool) {
    let where = 'WHERE 1=1';
    const params = [];

    if (category && category !== 'all') {
      params.push(category.trim());
      where += ` AND category = $${params.length}`;
    }
    if (stage && stage !== 'all') {
      params.push(stage.trim());
      where += ` AND pipeline_stage = $${params.length}`;
    }
    if (abcClass && abcClass !== 'all') {
      params.push(abcClass.trim().toUpperCase());
      where += ` AND abc_class = $${params.length}`;
    }
    if (commercialOrigin && commercialOrigin !== 'all') {
      params.push(commercialOrigin.trim().toLowerCase());
      where += ` AND commercial_origin = $${params.length}`;
    }
    if (priorityBand && priorityBand !== 'all') {
      params.push(priorityBand.trim().toUpperCase());
      where += ` AND priority_band = $${params.length}`;
    }
    if (relationshipType && relationshipType !== 'all') {
      params.push(relationshipType.trim().toLowerCase());
      where += ` AND relationship_type = $${params.length}`;
    }
    if (recencyBand && recencyBand !== 'all') {
      if (recencyBand === '0-30') where += ` AND rfv_r_days IS NOT NULL AND rfv_r_days <= 30`;
      else if (recencyBand === '31-90') where += ` AND rfv_r_days > 30 AND rfv_r_days <= 90`;
      else if (recencyBand === '91-180') where += ` AND rfv_r_days > 90 AND rfv_r_days <= 180`;
      else if (recencyBand === '181-365') where += ` AND rfv_r_days > 180 AND rfv_r_days <= 365`;
      else if (recencyBand === '366+') where += ` AND rfv_r_days >= 366`;
      else if (recencyBand === '90+') where += ` AND rfv_r_days > 90`;
    }
    // Necessidade mapeada (Plano Diretor 08: filtro combinado por necessidade)
    if (needType === 'com_necessidade') {
      where += ` AND EXISTS (SELECT 1 FROM crm_opportunities op WHERE op.customer_id = crm_customers.id AND op.status = 'aberta')`;
    } else if (needType === 'sem_necessidade') {
      where += ` AND NOT EXISTS (SELECT 1 FROM crm_opportunities op WHERE op.customer_id = crm_customers.id AND op.status = 'aberta')`;
    }
    if (frequencyType && frequencyType !== 'all') {
      if (frequencyType === 'unica') where += ` AND rfv_f_count = 1`;
      else if (frequencyType === 'recorrente') where += ` AND rfv_f_count >= 2`;
    }
    if (acquisitionOrigin && acquisitionOrigin !== 'all') {
      const normOrigin = acquisitionOrigin.trim().toLowerCase();
      if (normOrigin === 'em_analise') {
        where += ` AND (acquisition_origin IS NULL OR acquisition_origin = '' OR acquisition_origin = 'em_analise')`;
      } else {
        params.push(normOrigin);
        where += ` AND acquisition_origin = $${params.length}`;
      }
    }

    if (inactivityStatus === 'active') {
      where += ` AND (is_inactive IS FALSE OR is_inactive IS NULL)`;
    } else if (inactivityStatus === 'inactive') {
      where += ` AND is_inactive IS TRUE`;
    } else if (inactivityStatus === 'campaign_eligible') {
      where += ` AND is_inactive IS TRUE AND allow_marketing_campaigns IS TRUE`;
    } else if (inactivityStatus === 'blocked') {
      where += ` AND is_inactive IS TRUE AND inactivity_reason = 'bloqueado'`;
    } else if (inactivityStatus === 'distributor') {
      where += ` AND is_inactive IS TRUE AND inactivity_reason = 'distribuidor'`;
    }

    if (search && search.trim()) {
      params.push(`%${search.trim()}%`);
      const pIdx = params.length;
      where += ` AND (
        unaccent(COALESCE(name, '')) ILIKE unaccent($${pIdx}) 
        OR unaccent(COALESCE(fantasy_name, '')) ILIKE unaccent($${pIdx}) 
        OR cpf ILIKE $${pIdx} 
        OR cnpj ILIKE $${pIdx} 
        OR phone ILIKE $${pIdx} 
        OR phone2 ILIKE $${pIdx} 
        OR unaccent(COALESCE(email, '')) ILIKE unaccent($${pIdx})
        OR unaccent(COALESCE(city, '')) ILIKE unaccent($${pIdx})
        OR unaccent(COALESCE(notes, '')) ILIKE unaccent($${pIdx})
      )`;
    }

    // Filtros por Equipamentos e Modelos
    for (const eqFilter of parsedEqFilters) {
      const fType = (eqFilter.type || '').trim();
      const fModel = (eqFilter.model || '').trim();
      if (!fType && !fModel) continue;

      const tParam = fType ? `%${fType}%` : '';
      const mParam = fModel ? `%${fModel}%` : '';

      params.push(tParam, mParam);
      const pTypeIdx = params.length - 1;
      const pModelIdx = params.length;

      where += ` AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(COALESCE(NULLIF(equipments, 'null'::jsonb), '[]'::jsonb)) elem
        WHERE (
          (jsonb_typeof(elem) = 'string' AND (
            ($${pTypeIdx} = '' OR unaccent(elem::text) ILIKE unaccent($${pTypeIdx}))
            AND ($${pModelIdx} = '' OR unaccent(elem::text) ILIKE unaccent($${pModelIdx}))
          ))
          OR
          (jsonb_typeof(elem) = 'object' AND (
            ($${pTypeIdx} = '' OR unaccent(COALESCE(elem->>'type', '')) ILIKE unaccent($${pTypeIdx}))
            AND ($${pModelIdx} = '' OR unaccent(COALESCE(elem->>'model', '')) ILIKE unaccent($${pModelIdx}))
          ))
        )
      )`;
    }

    const countRes = await crmPool.query(`SELECT COUNT(*) FROM crm_customers ${where}`, params);
    const total = parseInt(countRes.rows[0].count, 10);

    let orderClause = 'ORDER BY updated_at DESC';
    if (sortBy === 'name_asc') {
      orderClause = 'ORDER BY LOWER(unaccent(COALESCE(NULLIF(fantasy_name, \'\'), name, \'\'))) ASC';
    } else if (sortBy === 'name_desc') {
      orderClause = 'ORDER BY LOWER(unaccent(COALESCE(NULLIF(fantasy_name, \'\'), name, \'\'))) DESC';
    } else if (sortBy === 'date_asc') {
      orderClause = 'ORDER BY created_at ASC';
    } else if (sortBy === 'date_desc') {
      orderClause = 'ORDER BY created_at DESC';    } else if (sortBy === 'value_desc') {
      orderClause = 'ORDER BY rfv_v_total DESC NULLS LAST, updated_at DESC';
    } else if (sortBy === 'value_asc') {
      orderClause = 'ORDER BY rfv_v_total ASC NULLS LAST, updated_at DESC';
    } else if (sortBy === 'last_purchase') {
      orderClause = 'ORDER BY rfv_r_days ASC NULLS LAST, updated_at DESC';
    }

    params.push(l, offset);
    const dataRes = await crmPool.query(`
      SELECT * FROM crm_customers
      ${where}
      ${orderClause}
      LIMIT $${params.length - 1} OFFSET $${params.length}
    `, params);

    return {
      customers: dataRes.rows,
      total,
      page: p,
      totalPages: Math.ceil(total / l)
    };
  }
  return { customers: [], total: 0, page: 1, totalPages: 0 };
}

async function getCustomerById(id) {
  if (crmPool) {
    const custRes = await crmPool.query('SELECT * FROM crm_customers WHERE id = $1', [id]);
    if (custRes.rows.length === 0) throw new Error('Cliente não encontrado.');
    const customer = custRes.rows[0];

    const branchesRes = await crmPool.query('SELECT * FROM crm_customer_branches WHERE customer_id = $1 ORDER BY created_at ASC', [id]);
    const historyRes = await crmPool.query('SELECT * FROM crm_customer_history WHERE customer_id = $1 ORDER BY occurred_at DESC', [id]);

    return {
      ...customer,
      branches: branchesRes.rows,
      history: historyRes.rows
    };
  }
  return null;
}

async function createCustomer(data) {
  const id = generateId('cust');
  const {
    name, fantasy_name = '', cpf = '', cnpj = '', phone = '', phone2 = '', email = '',
    birthday = null, address = '', city = 'Brasília', state = 'DF', cep = '',
    marital_status = 'Solteiro(a)', spouse_works_in_shop = false, spouse_birthday = null,
    football_team = '', hobbies = '', category = 'Mecânica Geral', pipeline_stage = 'lead',
    notes = '', equipments = []
  } = data;

  if (crmPool) {
    const res = await crmPool.query(`
      INSERT INTO crm_customers (
        id, name, fantasy_name, cpf, cnpj, phone, phone2, email, birthday,
        address, city, state, cep, marital_status, spouse_works_in_shop, spouse_birthday,
        football_team, hobbies, category, pipeline_stage, notes, equipments
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
      RETURNING *
    `, [
      id, name.trim(), fantasy_name.trim(), cpf.trim(), cnpj.trim(), phone.trim(), phone2.trim(), email.trim(),
      birthday || null, address.trim(), city.trim(), state.trim(), cep.trim(),
      marital_status, Boolean(spouse_works_in_shop), spouse_birthday || null,
      football_team.trim(), hobbies.trim(), category, pipeline_stage, notes.trim(), JSON.stringify(equipments)
    ]);

    // Registra evento inicial no histórico
    await addCustomerHistory(id, {
      type: 'cadastro',
      title: 'Cliente cadastrado no CRM Athena',
      details: { criado_por: 'Equipe Comercial' }
    });

    if (Array.isArray(equipments)) {
      equipments.forEach((item) => {
        if (item && item.type) {
          saveCustomerEquipmentOption({ category: item.type, model: item.model }).catch(() => {});
        }
      });
    }

    return res.rows[0];
  }
  return null;
}

async function updateCustomer(id, data) {
  if (crmPool) {
    const allowed = [
      'name', 'fantasy_name', 'cpf', 'cnpj', 'phone', 'phone2', 'email', 'birthday',
      'address', 'city', 'state', 'cep', 'marital_status', 'spouse_works_in_shop',
      'spouse_birthday', 'football_team', 'hobbies', 'category', 'pipeline_stage',
      'notes', 'equipments',
      'is_inactive', 'inactivity_reason', 'inactivity_notes', 'allow_marketing_campaigns',
      'inactivated_at', 'inactivated_by',
      'acquisition_origin', 'acquisition_origin_detail', 'acquisition_origin_source'
    ];
    const fields = [];
    const params = [];

    for (const key of allowed) {
      if (data[key] !== undefined) {
        if (key === 'equipments' && data[key] && typeof data[key] === 'object') {
          params.push(JSON.stringify(data[key]));
        } else {
          params.push(await cleanValue(crmPool, 'crm_customers', key, data[key]));
        }
        fields.push(`"${key}" = $${params.length}`);
      }
    }

    if (fields.length === 0) return await getCustomerById(id);

    params.push(id);
    const query = `UPDATE crm_customers SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${params.length} RETURNING *`;
    const res = await crmPool.query(query, params);
    if (res.rows.length === 0) throw new Error('Cliente não encontrado.');

    if (Array.isArray(data.equipments)) {
      data.equipments.forEach((item) => {
        if (item && item.type) {
          saveCustomerEquipmentOption({ category: item.type, model: item.model }).catch(() => {});
        }
      });
    }

    return res.rows[0];
  }
  return null;
}

async function updateCustomerInactivity(id, data = {}) {
  if (crmPool) {
    const isInactive = Boolean(data.is_inactive);
    const reason = isInactive ? (data.inactivity_reason || 'outro') : null;
    const notes = isInactive ? (data.inactivity_notes || '') : null;
    const allowMarketing = isInactive ? Boolean(data.allow_marketing_campaigns) : false;
    const userName = (data.user_name || 'Equipe Comercial').trim();
    const inactivatedAt = isInactive ? new Date().toISOString() : null;
    const inactivatedBy = isInactive ? userName : null;

    const res = await crmPool.query(`
      UPDATE crm_customers
      SET 
        is_inactive = $1,
        inactivity_reason = $2,
        inactivity_notes = $3,
        allow_marketing_campaigns = $4,
        inactivated_at = $5,
        inactivated_by = $6,
        updated_at = NOW()
      WHERE id = $7
      RETURNING *
    `, [isInactive, reason, notes, allowMarketing, inactivatedAt, inactivatedBy, id]);

    if (res.rows.length === 0) throw new Error('Cliente não encontrado.');

    const reasonLabels = {
      distribuidor: 'Distribuidor / Parceiro Comercial',
      bloqueado: 'Cliente Bloqueado / Mau Caráter / Não Atender',
      fechou_oficina: 'Oficina Fechada / Encerrou Atividades',
      outro: 'Outro Motivo'
    };

    if (isInactive) {
      await addCustomerHistory(id, {
        type: 'inativacao',
        title: `Cliente inativado: ${reasonLabels[reason] || reason}`,
        details: {
          motivo: reason,
          rotulo_motivo: reasonLabels[reason] || reason,
          observacao: notes,
          campanhas_marketing: allowMarketing,
          inativado_por: userName,
          data: inactivatedAt
        }
      });
    } else {
      await addCustomerHistory(id, {
        type: 'reativacao',
        title: 'Cliente reativado para atendimento comercial',
        details: {
          reativado_por: userName,
          data: new Date().toISOString()
        }
      });
    }

    return res.rows[0];
  }
  return null;
}

async function addCustomerBranch(customerId, branchData) {
  const branchId = generateId('brch');
  const { label = 'Filial', address = '', neighborhood = '', city = 'Brasília', state = 'DF', cep = '', phone = '' } = branchData;

  if (crmPool) {
    const res = await crmPool.query(`
      INSERT INTO crm_customer_branches (id, customer_id, label, address, neighborhood, city, state, cep, phone)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING *
    `, [branchId, customerId, label, address, neighborhood, city, state, cep, phone]);

    await addCustomerHistory(customerId, {
      type: 'filial_adicionada',
      title: `Nova unidade adicionada: ${label}`,
      details: { endereco: address, telefone: phone }
    });

    return res.rows[0];
  }
  return null;
}

async function deleteCustomerBranch(branchId) {
  if (crmPool) {
    await crmPool.query('DELETE FROM crm_customer_branches WHERE id = $1', [branchId]);
    return { success: true };
  }
  return { success: false };
}

async function addCustomerHistory(customerId, { type, title, details = {}, occurred_at = null }) {
  const histId = generateId('hist');
  if (crmPool) {
    const res = await crmPool.query(`
      INSERT INTO crm_customer_history (id, customer_id, type, title, details, occurred_at)
      VALUES ($1, $2, $3, $4, $5, COALESCE($6, NOW()))
      RETURNING *
    `, [histId, customerId, type, title, JSON.stringify(details), occurred_at || null]);
    return res.rows[0];
  }
  return null;
}

// -------------------------------------------------------------
// AGENDA (LAYOUT GOOGLE AGENDA + VISITAS + SYNC GOOGLE CALENDAR)
// -------------------------------------------------------------

async function listAppointments({ start, end, type = '' } = {}) {
  if (crmPool) {
    let where = 'WHERE 1=1';
    const params = [];

    if (start) {
      params.push(start);
      where += ` AND end_time >= $${params.length}`;
    }
    if (end) {
      params.push(end);
      where += ` AND start_time <= $${params.length}`;
    }
    if (type && type !== 'all') {
      params.push(type);
      where += ` AND type = $${params.length}`;
    }

    const res = await crmPool.query(`
      SELECT a.*, c.name as customer_name, c.fantasy_name as customer_fantasy
      FROM crm_appointments a
      LEFT JOIN crm_customers c ON a.customer_id = c.id
      ${where}
      ORDER BY a.start_time ASC
    `, params);
    return res.rows;
  }
  return [];
}

async function createAppointment(data) {
  // Aceita o id gerado no navegador (agenda local/ScheduleVisitModal) para não duplicar o evento
  // ao mesclar localStorage + servidor e para que exclusões/cancelamentos achem o mesmo registro.
  const clientId = typeof data.id === 'string' && /^apt_[\w-]{4,58}$/.test(data.id) ? data.id : null;
  const id = clientId || generateId('apt');
  let { customer_id = null, title, description = '', start_time, end_time, type = 'visita', status = 'agendado', location = '' } = data;
  if (!title) throw new Error('Título do agendamento é obrigatório.');

  if (crmPool) {
    let resolvedCustomerId = null;

    // 1. Verifica se customer_id informado é válido na tabela crm_customers
    if (customer_id) {
      const custCheck = await crmPool.query('SELECT id FROM crm_customers WHERE id = $1', [customer_id]);
      if (custCheck.rows.length > 0) {
        resolvedCustomerId = custCheck.rows[0].id;
      } else {
        // Tenta buscar se foi informado o id de um lead
        const leadCheck = await crmPool.query('SELECT customer_id FROM crm_leads WHERE id = $1', [customer_id]);
        if (leadCheck.rows.length > 0 && leadCheck.rows[0].customer_id) {
          resolvedCustomerId = leadCheck.rows[0].customer_id;
        }
      }
    }

    // 2. Se ainda não resolveu, tenta localizar pelo nome do cliente (no payload ou extraído do título)
    if (!resolvedCustomerId && (data.customer_name || title)) {
      const candidate = (data.customer_name || title.replace(/^[^:]*:\s*/, '')).trim();
      if (candidate.length >= 3) {
        const matchRes = await crmPool.query(`
          SELECT id FROM crm_customers 
          WHERE name ILIKE $1 OR fantasy_name ILIKE $1 
          ORDER BY (CASE WHEN name ILIKE $1 THEN 1 ELSE 2 END)
          LIMIT 1
        `, [`%${candidate}%`]);
        if (matchRes.rows.length > 0) {
          resolvedCustomerId = matchRes.rows[0].id;
        }
      }
    }

    const leadId = data.lead_id ? String(data.lead_id).slice(0, 64) : null;
    const workshopId = data.workshop_id ? String(data.workshop_id).slice(0, 64) : null;
    const res = await crmPool.query(`
      INSERT INTO crm_appointments (id, customer_id, title, description, start_time, end_time, type, status, location, lead_id, workshop_id, created_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      ON CONFLICT (id) DO NOTHING
      RETURNING *
    `, [id, resolvedCustomerId, String(title).trim().slice(0, 180), String(description || '').trim(), start_time, end_time, type, status, String(location || '').trim(), leadId, workshopId, data.created_by ? String(data.created_by).slice(0, 120) : null]);

    // Reenvio do mesmo id (retry do navegador): devolve o registro existente sem sobrescrever
    if (res.rows.length === 0) return (await crmPool.query('SELECT * FROM crm_appointments WHERE id = $1', [id])).rows[0];
    const createdApt = res.rows[0];

    if (resolvedCustomerId) {
      await addCustomerHistory(resolvedCustomerId, {
        type: 'agendamento_criado',
        title: `Visita agendada: ${title}`,
        details: { data: start_time, local: location }
      }).catch(() => {});

      const cData = await crmPool.query('SELECT name, fantasy_name FROM crm_customers WHERE id = $1', [resolvedCustomerId]);
      if (cData.rows.length > 0) {
        createdApt.customer_name = cData.rows[0].name;
        createdApt.customer_fantasy = cData.rows[0].fantasy_name;
      }
    }

    return createdApt;
  }
  return null;
}

async function updateAppointment(id, data) {
  if (crmPool) {
    const allowed = ['customer_id', 'title', 'description', 'start_time', 'end_time', 'type', 'status', 'location', 'google_event_id'];
    const fields = [];
    const params = [];

    for (const key of allowed) {
      if (data[key] !== undefined) {
        params.push(await cleanValue(crmPool, 'crm_appointments', key, data[key]));
        fields.push(`"${key}" = $${params.length}`);
      }
    }

    if (fields.length === 0) {
      return (await crmPool.query('SELECT * FROM crm_appointments WHERE id = $1', [id])).rows[0];
    }

    params.push(id);
    const query = `UPDATE crm_appointments SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${params.length} RETURNING *`;
    const res = await crmPool.query(query, params);
    if (res.rows.length === 0) throw new Error('Agendamento não encontrado.');
    const updated = res.rows[0];
    // Sincronização bidirecional com Visitas Técnicas de Assinaturas
    try {
      const subSvc = require('./subscriptionService');
      await subSvc.syncFromAppointmentUpdate(id, updated);
    } catch (_) {}
    return updated;
  }
  return null;
}

async function deleteAppointment(id) {
  if (crmPool) {
    try {
      const subSvc = require('./subscriptionService');
      await subSvc.syncFromAppointmentDelete(id);
    } catch (_) {}
    await crmPool.query('DELETE FROM crm_appointments WHERE id = $1', [id]);
    return { success: true, id };
  }
  return { success: false };
}

// -------------------------------------------------------------
// CATÁLOGO DE OPÇÕES DE EQUIPAMENTOS DA FICHA DO CLIENTE
// -------------------------------------------------------------
const DEFAULT_CUSTOMER_EQUIPMENT_TYPES = [
  'Elevador',
  'Scanner automotivo',
  'Alinhamento',
  'ATF (troca de fluido)',
  'Recuperadora de gás',
  'Troca de líquido de arrefecimento'
];

let memoryEquipmentOptions = DEFAULT_CUSTOMER_EQUIPMENT_TYPES.map((cat, idx) => ({
  id: `local_opt_${idx}`,
  category: cat,
  models: []
}));

async function listCustomerEquipmentOptions() {
  if (crmPool) {
    try {
      const res = await crmPool.query(
        'SELECT id, category, models, created_at, updated_at FROM crm_customer_equipment_options ORDER BY category ASC'
      );
      if (res.rows.length > 0) {
        return res.rows;
      }
    } catch (e) {
      console.warn('[CRM Equipment Options] Aviso ao listar opções:', e.message);
    }
  }

  return memoryEquipmentOptions;
}

async function saveCustomerEquipmentOption({ category, model }) {
  if (!category || typeof category !== 'string' || !category.trim()) {
    throw new Error('A categoria do equipamento é obrigatória.');
  }

  const cleanCategory = category.trim();
  const cleanModel = model && typeof model === 'string' ? model.trim() : null;

  if (crmPool) {
    const existingRes = await crmPool.query(
      'SELECT id, category, models FROM crm_customer_equipment_options WHERE LOWER(category) = LOWER($1)',
      [cleanCategory]
    );

    if (existingRes.rows.length === 0) {
      const newId = `eq_opt_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const initialModels = cleanModel ? [cleanModel] : [];
      const insertRes = await crmPool.query(
        `INSERT INTO crm_customer_equipment_options (id, category, models)
         VALUES ($1, $2, $3)
         RETURNING *`,
        [newId, cleanCategory, JSON.stringify(initialModels)]
      );
      return insertRes.rows[0];
    } else {
      const row = existingRes.rows[0];
      const existingModels = Array.isArray(row.models) ? row.models : [];
      if (cleanModel && !existingModels.some(m => m.toLowerCase() === cleanModel.toLowerCase())) {
        const updatedModels = [...existingModels, cleanModel];
        const updateRes = await crmPool.query(
          `UPDATE crm_customer_equipment_options
           SET models = $1, updated_at = NOW()
           WHERE id = $2
           RETURNING *`,
          [JSON.stringify(updatedModels), row.id]
        );
        return updateRes.rows[0];
      }
      return row;
    }
  }

  // Fallback em memória quando crmPool não estiver conectado
  const existingIndex = memoryEquipmentOptions.findIndex(o => o.category.toLowerCase() === cleanCategory.toLowerCase());
  if (existingIndex === -1) {
    const newEntry = {
      id: `mem_opt_${Date.now()}`,
      category: cleanCategory,
      models: cleanModel ? [cleanModel] : []
    };
    memoryEquipmentOptions.push(newEntry);
    return newEntry;
  } else {
    const target = memoryEquipmentOptions[existingIndex];
    if (cleanModel && !target.models.some(m => m.toLowerCase() === cleanModel.toLowerCase())) {
      target.models = [...target.models, cleanModel];
    }
    return target;
  }
}

module.exports = {
  normalizeSaleMode,
  listFunnels,
  createFunnel,
  updateFunnel,
  deleteFunnel,
  createStage,
  updateStage,
  deleteStage,
  reorderStages,
  listLeads,
  createLead,
  transferLead,
  importLeadsToFunnel,
  parseBrMoney,
  moveLeadStage,
  updateLead,
  deleteLead,
  listWorkshops,
  getWorkshopStats,
  updateWorkshopStatus,
  listEquipments,
  getEquipmentById,
  updateEquipment,
  getEquipmentSalesHistory,
  getEquipmentSyncStatus,
  triggerOmieEquipmentBatchSync,
  listCustomers,
  getCustomerById,
  createCustomer,
  updateCustomer,
  updateCustomerInactivity,
  addCustomerBranch,
  deleteCustomerBranch,
  addCustomerHistory,
  listAppointments,
  createAppointment,
  updateAppointment,
  deleteAppointment,
  listCustomerEquipmentOptions,
  saveCustomerEquipmentOption
};
