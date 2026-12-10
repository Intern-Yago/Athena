/**
 * Sugestões automáticas de venda cruzada (IA).
 * A IA lê o catálogo de equipamentos, o que os clientes compram juntos e as regras atuais,
 * e propõe regras novas. Nenhuma sugestão vira regra sozinha: o gestor aceita (pode editar antes) ou recusa.
 * Recusadas não voltam a ser sugeridas. Não envia preços nem dados de clientes para a IA, só nomes de produtos.
 */
const crypto = require('crypto');
const { crmPool } = require('./db');
const settings = require('./crmSettingsService');

const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const pairKey = (base, oferta) => `${norm(base)}→${norm(oferta)}`;

let aiCaller = async ({ systemPrompt, userPrompt }) => {
  const { runWithModelFallback } = require('./aiAgentRunner');
  const r = await runWithModelFallback({ systemPrompt, userPrompt, jsonMode: true, temperature: 0.3 });
  return r.text;
};

async function loadContext() {
  const [catalog, sold, baskets] = await Promise.all([
    crmPool.query(`SELECT DISTINCT name FROM crm_equipments WHERE name IS NOT NULL ORDER BY name LIMIT 400`).catch(() => ({ rows: [] })),
    crmPool.query(`
      SELECT i.product_name AS name, COUNT(DISTINCT o.customer_id)::int AS clientes
        FROM crm_order_items i JOIN crm_orders o ON o.id = i.order_id
       WHERE o.status IN ('valido','confirmado','devolvido_parcial') AND o.customer_id IS NOT NULL AND i.product_name IS NOT NULL
       GROUP BY i.product_name ORDER BY 2 DESC LIMIT 150`),
    crmPool.query(`
      SELECT o.customer_id, array_agg(DISTINCT i.product_name) AS items
        FROM crm_order_items i JOIN crm_orders o ON o.id = i.order_id
       WHERE o.status IN ('valido','confirmado','devolvido_parcial') AND o.customer_id IS NOT NULL AND i.product_name IS NOT NULL
       GROUP BY o.customer_id HAVING COUNT(DISTINCT i.product_name) BETWEEN 2 AND 40`),
  ]);
  // Compras em conjunto: pares de produtos levados pelo mesmo cliente (só entre os mais vendidos)
  const top = new Set(sold.rows.slice(0, 80).map((r) => r.name));
  const pairs = new Map();
  for (const b of baskets.rows) {
    const items = (b.items || []).filter((n) => top.has(n)).sort();
    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const k = `${items[i]} + ${items[j]}`;
        pairs.set(k, (pairs.get(k) || 0) + 1);
      }
    }
  }
  const together = [...pairs.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 40);
  return {
    catalog: catalog.rows.map((r) => r.name),
    sold: sold.rows,
    together: together.map(([k, n]) => `${k} (${n} clientes)`),
  };
}

function buildPrompt(ctx, s, max) {
  const rules = (s.cross_sell_rules || []).map((r) => `- ${r.base} → ${r.ofertas.map((o) => o.nome).join(', ')}`).join('\n') || '(nenhuma)';
  const pending = (s.cross_sell_suggestions || []).map((r) => `- ${r.base} → ${r.ofertas.map((o) => o.nome).join(', ')}`).join('\n') || '(nenhuma)';
  const rejected = (s.cross_sell_rejected || []).slice(-80).join('\n') || '(nenhuma)';
  return {
    systemPrompt: `Você ajuda a Athena Soluções Automotivas (Brasília/DF), que vende equipamentos e ferramentas para oficinas mecânicas,
a montar regras de venda cruzada: "quem tem o equipamento X costuma precisar de Y".
Responda só com JSON no formato {"sugestoes":[{"base":"...","palavras":["..."],"ofertas":[{"nome":"...","palavras":["..."]}],"motivo":"..."}]}.
Regras:
- Sugira no máximo ${max} regras novas. Menos é melhor que inventar: se não houver nada bom, devolva {"sugestoes":[]}.
- "ofertas" só com produtos que aparecem no catálogo ou na lista de vendidos abaixo. Nunca invente produto nem marca.
- Não repita regras atuais, pendentes ou recusadas.
- "palavras" são trechos curtos, em minúsculas e sem acento, que reconhecem o item no nome do produto (ex.: "balanceadora", "osciloscop").
- "motivo": uma frase em português explicando por que faz sentido para a oficina (uso conjunto, manutenção, complemento do serviço).
- Não mencione preço.`,
    userPrompt: `Regras atuais:\n${rules}\n\nSugestões aguardando decisão:\n${pending}\n\nRecusadas (não sugerir de novo):\n${rejected}\n\n` +
      `Catálogo de equipamentos:\n${ctx.catalog.join('\n') || '(vazio)'}\n\n` +
      `Mais vendidos (clientes que compraram):\n${ctx.sold.map((r) => `${r.name} (${r.clientes})`).join('\n') || '(vazio)'}\n\n` +
      `Comprados juntos pelo mesmo cliente:\n${ctx.together.join('\n') || '(sem dados)'}`,
  };
}

const cleanWords = (list, fallback) => {
  const out = (Array.isArray(list) ? list : []).map((w) => norm(w)).filter((w) => w.length >= 3).slice(0, 10);
  return out.length ? out : [norm(fallback)].filter(Boolean);
};

function sanitize(raw, ctx, s) {
  let parsed;
  try { parsed = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return []; }
  const list = Array.isArray(parsed?.sugestoes) ? parsed.sugestoes : [];
  const known = norm([...ctx.catalog, ...ctx.sold.map((r) => r.name)].join(' | '));
  const existing = new Set([
    ...(s.cross_sell_rules || []).flatMap((r) => r.ofertas.map((o) => pairKey(r.base, o.nome))),
    ...(s.cross_sell_suggestions || []).flatMap((r) => r.ofertas.map((o) => pairKey(r.base, o.nome))),
    ...(s.cross_sell_rejected || []),
  ]);
  const out = [];
  for (const r of list) {
    const base = String(r?.base || '').trim().slice(0, 80);
    if (!base) continue;
    const ofertas = (Array.isArray(r.ofertas) ? r.ofertas : []).map((o) => {
      const nome = String(o?.nome || '').trim().slice(0, 80);
      return { nome, palavras: cleanWords(o?.palavras, nome) };
    }).filter((o) => o.nome
      && !existing.has(pairKey(base, o.nome))
      // a oferta precisa existir no que a Athena vende
      && o.palavras.some((w) => known.includes(w)));
    if (!ofertas.length) continue;
    out.push({
      id: `sug_${crypto.randomBytes(5).toString('hex')}`,
      base,
      palavras: cleanWords(r.palavras, base),
      ofertas: ofertas.slice(0, 6),
      motivo: String(r.motivo || '').trim().slice(0, 300),
    });
  }
  return out;
}

/**
 * Gera sugestões. auto=true é a rodada ocasional do job diário: só roda se estiver ligada no painel,
 * se já passou o intervalo e se há poucas sugestões esperando decisão.
 */
async function generateSuggestions({ auto = false, actor = 'IA', max = 3 } = {}) {
  if (!crmPool) throw new Error('Banco CRM indisponível');
  const s = await settings.getSettings();
  const pending = s.cross_sell_suggestions || [];
  if (auto) {
    if (!s.cross_sell_ai_auto) return { skipped: 'desligado' };
    if (!process.env.GEMINI_API_KEY && aiCaller.isDefault !== false) return { skipped: 'sem chave de IA' };
    const last = s.cross_sell_ai_last_run ? Date.parse(s.cross_sell_ai_last_run) : 0;
    if (last && Date.now() - last < Number(s.cross_sell_ai_interval_days || 7) * 86400000) return { skipped: 'intervalo' };
    if (pending.length >= 5) return { skipped: 'há sugestões esperando decisão' };
  }
  const ctx = await loadContext();
  if (!ctx.catalog.length && !ctx.sold.length) return { created: 0, skipped: 'sem catálogo nem vendas' };
  const raw = await aiCaller(buildPrompt(ctx, s, Math.min(5, Math.max(1, max))));
  const fresh = sanitize(raw, ctx, s).map((r) => ({ ...r, origem: auto ? 'automática' : 'pedida', created_at: new Date().toISOString() }));
  await settings.writeInternal('cross_sell_suggestions', [...pending, ...fresh].slice(-20), actor);
  await settings.writeInternal('cross_sell_ai_last_run', new Date().toISOString(), actor);
  return { created: fresh.length, suggestions: fresh };
}

async function acceptSuggestion(id, edited = null, actor = 'Equipe CRM') {
  const s = await settings.getSettings();
  const pending = s.cross_sell_suggestions || [];
  const sug = pending.find((p) => p.id === id);
  if (!sug) throw new Error('Sugestão não encontrada (talvez já decidida).');
  const rule = edited && typeof edited === 'object'
    ? { base: edited.base ?? sug.base, palavras: edited.palavras ?? sug.palavras, ofertas: edited.ofertas ?? sug.ofertas }
    : { base: sug.base, palavras: sug.palavras, ofertas: sug.ofertas };
  const rules = [...(s.cross_sell_rules || [])];
  const same = rules.findIndex((r) => norm(r.base) === norm(rule.base));
  if (same >= 0) {
    const have = new Set(rules[same].ofertas.map((o) => norm(o.nome)));
    rules[same] = { ...rules[same], ofertas: [...rules[same].ofertas, ...rule.ofertas.filter((o) => !have.has(norm(o.nome)))] };
  } else {
    rules.push(rule);
  }
  await settings.updateSettings({ cross_sell_rules: rules }, actor);
  await settings.writeInternal('cross_sell_suggestions', pending.filter((p) => p.id !== id), actor);
  return settings.getSettings();
}

async function rejectSuggestion(id, actor = 'Equipe CRM') {
  const s = await settings.getSettings();
  const pending = s.cross_sell_suggestions || [];
  const sug = pending.find((p) => p.id === id);
  if (!sug) throw new Error('Sugestão não encontrada (talvez já decidida).');
  const rejected = [...(s.cross_sell_rejected || []), ...sug.ofertas.map((o) => pairKey(sug.base, o.nome))];
  await settings.writeInternal('cross_sell_rejected', [...new Set(rejected)].slice(-300), actor);
  await settings.writeInternal('cross_sell_suggestions', pending.filter((p) => p.id !== id), actor);
  return settings.getSettings();
}

module.exports = {
  generateSuggestions,
  acceptSuggestion,
  rejectSuggestion,
  _sanitize: sanitize,
  _setAiCaller: (fn) => { aiCaller = fn; aiCaller.isDefault = false; },
};
