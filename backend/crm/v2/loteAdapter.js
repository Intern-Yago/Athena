'use strict';
/**
 * Converte o lote consolidado (crm-import/lote.json: planilha pós-venda abas 1 e 3 + pedidos do Omie)
 * nas linhas aceitas por importService.importOrders, anotando as pendências conhecidas para revisão.
 */
function loteToRows(lote) {
  const peds = lote.pedidos || [];
  const sig = (p) => `${p.documento}|${p.data}|${Number(p.valor).toFixed(2)}`;
  const count = new Map();
  for (const p of peds) if (p.documento) count.set(sig(p), (count.get(sig(p)) || 0) + 1);

  return peds.map((p) => {
    const reasons = [];
    if (p.documento && count.get(sig(p)) > 1) reasons.push('possível duplicidade entre abas (mesmo documento, data e valor)');
    if (p.n_pedido_ref === '102') reasons.push('valor diverge do Omie #102 (R$ 1.961,53)');
    if (p.n_pedido_ref === 'omie#2') reasons.push('valor muito baixo, possível pedido de teste');

    const isOmie = p.origem === 'omie';
    const isRep = p.origem === 'planilha_representacao';
    return {
      row_ref: p.linha_origem,
      source: isOmie ? 'omie' : 'planilha',
      modality: isRep ? 'representacao' : 'distribuicao',
      supplier: isRep ? String(p.fornecedor || '').toUpperCase() : 'ATHENA',
      external_id: isOmie ? String(p.n_pedido_ref).replace('omie#', '') : null,
      customer_name: p.cliente,
      document: p.documento,
      value: p.valor,
      ordered_at: p.data,
      notes: !isOmie && p.n_pedido_ref ? `Nº pedido na planilha: ${p.n_pedido_ref}` : null,
      review_reasons: reasons,
    };
  });
}

module.exports = { loteToRows };
