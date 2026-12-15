'use strict';
/**
 * Rotas do estoque próprio do CRM (/api/crm/stock). Montadas depois do requireCrmAuth.
 * Não usa nem grava estoque do Omie.
 */
const express = require('express');
const stock = require('./crmStockService');

const router = express.Router();

const fail = (res, err) => res.status(err.status || 500).json({ success: false, error: err.message, itemId: err.itemId });
const isTech = (req) => String(req.crmUser?.role || '').toLowerCase() === 'tecnico';
const canImport = (req) => ['admin', 'gestor', 'gerente', 'administrativo'].includes(String(req.crmUser?.role || '').toLowerCase());

router.use((req, res, next) => {
  if (isTech(req)) return res.status(403).json({ success: false, error: 'Acesso negado ao estoque.' });
  next();
});

router.get('/items', async (req, res) => {
  try {
    const r = await stock.listItems({ search: String(req.query.search || '').trim(), lowOnly: req.query.low === '1', limit: req.query.limit, offset: req.query.offset });
    res.json({ success: true, data: r.items, totals: r.totals });
  } catch (e) { fail(res, e); }
});

router.get('/items/:id', async (req, res) => {
  try {
    const item = await stock.getItem(req.params.id, { movementsLimit: req.query.limit });
    if (!item) return res.status(404).json({ success: false, error: 'Produto de estoque não encontrado.' });
    res.json({ success: true, data: item });
  } catch (e) { fail(res, e); }
});

router.post('/items', async (req, res) => {
  try {
    const b = req.body || {};
    const item = await stock.createItem({
      name: b.name, sku: b.sku, omie_code: b.omie_code, brand: b.brand, product_id: b.product_id,
      min_quantity: b.min_quantity, quantity: b.quantity, barcodes: b.barcodes || (b.barcode ? [b.barcode] : []),
    }, req.crmUser);
    res.status(201).json({ success: true, data: item });
  } catch (e) { fail(res, e); }
});

router.patch('/items/:id', async (req, res) => {
  try {
    const item = await stock.updateItem(req.params.id, req.body || {});
    if (!item) return res.status(404).json({ success: false, error: 'Produto de estoque não encontrado.' });
    res.json({ success: true, data: item });
  } catch (e) { fail(res, e); }
});

router.post('/items/:id/barcodes', async (req, res) => {
  try { res.json({ success: true, data: await stock.linkBarcode(req.params.id, req.body?.code, req.crmUser) }); } catch (e) { fail(res, e); }
});

router.delete('/items/:id/barcodes/:code', async (req, res) => {
  try { res.json({ success: true, data: await stock.unlinkBarcode(req.params.id, req.params.code) }); } catch (e) { fail(res, e); }
});

router.get('/lookup', async (req, res) => {
  try {
    const item = await stock.findByCode(req.query.code);
    res.json({ success: true, data: item, code: stock.normalizeCode(req.query.code) });
  } catch (e) { fail(res, e); }
});

router.post('/movements', async (req, res) => {
  try {
    const b = req.body || {};
    const mov = await stock.applyMovement({ itemId: b.item_id, kind: b.kind, quantity: b.quantity, note: b.note, barcode: b.barcode }, req.crmUser);
    const item = await stock.getItem(b.item_id, { movementsLimit: 5 });
    res.status(201).json({ success: true, data: mov, item });
  } catch (e) { fail(res, e); }
});

router.post('/movements/:id/undo', async (req, res) => {
  try {
    const mov = await stock.undoMovement(req.params.id, req.crmUser);
    const item = await stock.getItem(mov.item_id, { movementsLimit: 5 });
    res.json({ success: true, data: mov, item });
  } catch (e) { fail(res, e); }
});

router.post('/count', async (req, res) => {
  try {
    const movs = await stock.applyCount(req.body?.entries || [], { note: req.body?.note }, req.crmUser);
    res.json({ success: true, data: movs });
  } catch (e) { fail(res, e); }
});

router.post('/sync-sales', async (req, res) => {
  try { res.json({ success: true, data: await stock.applySalesToStock() }); } catch (e) { fail(res, e); }
});

router.get('/unmatched-sales', async (req, res) => {
  try { res.json({ success: true, data: await stock.unmatchedSales({ limit: req.query.limit }) }); } catch (e) { fail(res, e); }
});

// Importação do bipper: sem apply=true é só simulação (nada é gravado).
router.post('/import-bipper', async (req, res) => {
  try {
    const apply = req.body?.apply === true;
    if (apply && !canImport(req)) return res.status(403).json({ success: false, error: 'Só a gestão aplica a importação.' });
    const data = req.body?.data;
    if (!data || typeof data !== 'object') return res.status(400).json({ success: false, error: 'Envie o conteúdo do contagem.json do bipper.' });
    res.json({ success: true, data: await stock.importBipper(data, { apply }, req.crmUser) });
  } catch (e) { fail(res, e); }
});

module.exports = router;
