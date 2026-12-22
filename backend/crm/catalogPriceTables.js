/**
 * Tabelas de preço por marca para o Catálogo do CRM (uso interno: mostra tudo, até o que o site esconde).
 *
 * Os valores NÃO ficam no git (o repositório é público): moram no banco, na tabela crm_price_tables,
 * e são carregados por `node backend/scripts/importar_tabelas_preco_crm.cjs` a partir dos JSON locais
 * em backend/data/tabelas-preco/ (pasta ignorada pelo git).
 *
 * Chaves em crm_price_tables (só tabelas oficiais, nada calculado aqui):
 *  - eaata_out26:  Tabela EAATA OUT-26.pdf (SP / fora SP CNPJ com IE / fora SP MEI sem IE e CPF; à vista, cartão 12x, boleto)
 *  - eaata_mapa:   produto do site → linha da OUT-26 (conferido item a item em 10/12/2026)
 *  - eaata_ev:     catálogo da linha EV (eaata_ev_com_preco.pdf)
 *  - mahovi:       REVENDAS FORA SP.pdf (08/12) e VENDA INTERMED.pdf (14/12)
 * Demais marcas (Sigma, Delta...): um preço só, o do catálogo (products.price), que já segue a tabela da marca.
 * Sem as tabelas no banco, o Catálogo mostra só o preço do catálogo.
 */
const EAATA_BRAND = 'brand_1790019814846';
const CACHE_MS = 5 * 60 * 1000;
const CURTO = { 'SP (CPF ou CNPJ)': 'SP', 'Fora SP - CNPJ com IE': 'Fora SP c/ IE', 'Fora SP - MEI sem IE e CPF': 'Fora SP MEI/CPF' };

const norm = (s) => String(s || '').trim().toUpperCase().replace(/\s+/g, ' ');

function parseVariants(v) {
  if (!v) return [];
  if (Array.isArray(v)) return v;
  try {
    const a = JSON.parse(v);
    return Array.isArray(a) ? a : [];
  } catch (_) {
    return [];
  }
}

/** Monta as funções de consulta a partir das tabelas cruas ({ eaata_out26, eaata_mapa, eaata_ev, mahovi }). */
function buildPriceTables(raw = {}) {
  const eaataTab = raw.eaata_out26 || null;
  const eaataMap = raw.eaata_mapa || { produtos: {}, opcoes: {} };
  const eaataEv = Array.isArray(raw.eaata_ev) ? raw.eaata_ev : [];
  const mahovi = raw.mahovi || null;

  const eaataByName = new Map((eaataTab?.itens || []).map((x) => [x.nome, x]));
  const eaataEvByCode = new Map(eaataEv.map((x) => [norm(x.code), x]));

  function eaataColuna(titulo, c) {
    if (!c) return null;
    const valores = [{ rotulo: 'À vista', valor: c.avista }];
    if (c.cartao12 != null) valores.push({ rotulo: 'Cartão 12x', valor: c.cartao12 });
    if (c.boleto) valores.push({ rotulo: 'Boleto', boleto: { entrada: c.boleto.entrada, parcelas: c.boleto.qtd, parcela: c.boleto.parcela } });
    return { titulo, curto: CURTO[titulo] || titulo, valores };
  }

  function eaataTabelasDaLinha(nome) {
    const linha = eaataByName.get(nome);
    if (!linha) return null;
    const col = eaataTab.colunas || {};
    return [
      eaataColuna(col.sp || 'SP (CPF ou CNPJ)', linha.sp),
      eaataColuna(col.fora_sp_cnpj_ie || 'Fora SP - CNPJ com IE', linha.fora_sp_cnpj_ie),
      eaataColuna(col.fora_sp_mei_cpf || 'Fora SP - MEI sem IE e CPF', linha.fora_sp_mei_cpf),
    ].filter(Boolean);
  }

  function eaataTabelasEv(sku) {
    const x = eaataEvByCode.get(norm(sku));
    if (!x) return null;
    const fora = { titulo: 'Fora SP - CNPJ com IE', curto: CURTO['Fora SP - CNPJ com IE'], valores: [{ rotulo: 'À vista', valor: x.price }] };
    if (x.card_total) fora.valores.push({ rotulo: 'Cartão 12x', valor: x.card_total });
    if (x.boleto_entrada) {
      fora.valores.push({ rotulo: 'Boleto', boleto: { entrada: x.boleto_entrada, parcelas: x.boleto_parcelas, parcela: x.boleto_valor_parcela } });
    }
    const out = [fora];
    if (x.original_price) out.push({ titulo: 'Fora SP - MEI sem IE e CPF', curto: CURTO['Fora SP - MEI sem IE e CPF'], valores: [{ rotulo: 'À vista', valor: x.original_price }] });
    return out;
  }

  function mahoviCodigo(sku) {
    const s = norm(sku);
    if (mahovi?.itens?.[s]) return s;
    const first = s.match(/[A-Z]{2,4}-[A-Z0-9]+/);
    if (first && mahovi?.itens?.[first[0]]) return first[0];
    // SKU sem hífen (ex.: MAH3D2 → MAH-3D2). Só o hífen; código diferente (WAL-4128 × MAH-4128) não é adivinhado.
    const semHifen = s.match(/^(MAH|WAL)(\w+)$/);
    const comHifen = semHifen ? `${semHifen[1]}-${semHifen[2]}` : null;
    return comHifen && mahovi?.itens?.[comHifen] ? comHifen : null;
  }

  function mahoviTabelas(sku) {
    const cod = mahoviCodigo(sku);
    if (!cod) return null;
    const item = mahovi.itens[cod];
    const cols = mahovi.colunas || {};
    const grupo = (titulo, valores, nomes, prefixo) => ({
      titulo,
      valores: valores.map((valor, i) => ({ rotulo: String(nomes?.[i] || `Coluna ${i + 1}`).replace(prefixo, ''), valor })),
    });
    const out = [];
    if (item.revenda) out.push(grupo('Revenda', item.revenda, cols.revenda, /^Revenda /));
    if (item.representacao) out.push(grupo('Representação', item.representacao, cols.representacao, /^Representação /));
    return { ref: cod, tabelas: out };
  }

  /**
   * Devolve { fonte, ref, tabelas: [{ titulo, valores: [{ rotulo, valor | boleto }] }], opcoes: [...] }
   * ou { fonte: 'catalogo' } quando a marca tem um preço só (ou a tabela da marca não está no banco).
   */
  function priceTablesFor(product) {
    const brandName = norm(product.brand_name);
    if ((product.brand_id === EAATA_BRAND || brandName.startsWith('EAATA')) && (eaataTab || eaataEv.length)) {
      const linha = eaataMap.produtos?.[product.id];
      const opcoes = parseVariants(product.variants)
        .map((v) => {
          const nome = eaataMap.opcoes?.[v.sku] || eaataMap.opcoes?.[norm(v.sku)];
          const tabelas = (nome && eaataTabelasDaLinha(nome)) || eaataTabelasEv(v.sku);
          return tabelas ? { nome: v.name || v.sku, sku: v.sku, ref: nome || v.sku, tabelas } : null;
        })
        .filter(Boolean);
      const tabelas = (linha && eaataTabelasDaLinha(linha)) || eaataTabelasEv(product.sku);
      if (tabelas || opcoes.length) {
        return { fonte: 'Tabela EAATA OUT-26', ref: linha || product.sku, tabelas: tabelas || [], opcoes };
      }
      return { fonte: 'catalogo', aviso: 'Produto EAATA sem linha ligada na tabela OUT-26' };
    }
    if (brandName === 'MAHOVI' && mahovi) {
      const m = mahoviTabelas(product.sku);
      if (m) return { fonte: 'Tabelas Mahovi (revenda 08/12 e representação 14/12)', ref: m.ref, tabelas: m.tabelas, opcoes: [] };
      return { fonte: 'catalogo', aviso: 'Código Mahovi não encontrado nas tabelas de revenda e representação' };
    }
    return { fonte: 'catalogo' };
  }

  return { priceTablesFor };
}

let cache = { at: 0, tables: buildPriceTables() };

/** Lê crm_price_tables (cache de 5 min). Se a tabela não existe ou o banco falha, segue sem tabelas por marca. */
async function loadPriceTables(db) {
  if (Date.now() - cache.at < CACHE_MS) return cache.tables;
  try {
    const { rows } = await db.query('SELECT chave, dados FROM crm_price_tables');
    const raw = Object.fromEntries(rows.map((r) => [r.chave, typeof r.dados === 'string' ? JSON.parse(r.dados) : r.dados]));
    cache = { at: Date.now(), tables: buildPriceTables(raw) };
  } catch (_) {
    cache = { at: Date.now(), tables: buildPriceTables() };
  }
  return cache.tables;
}

function clearPriceTablesCache() {
  cache = { at: 0, tables: buildPriceTables() };
}

module.exports = { buildPriceTables, loadPriceTables, clearPriceTablesCache };
