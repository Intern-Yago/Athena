/**
 * Modalidade do card no funil Vendas único: distribuição (Athena) ou representação (EAATA, MAHOVI, Lapek).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.DATABASE_URL = '';
const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { normalizeSaleMode } = require(path.join(__dirname, '..', '..', 'backend', 'crm', 'crmService'));

test('fornecedor define a modalidade e distribuição é sempre Athena', () => {
  assert.deepEqual(normalizeSaleMode('', 'eaata'), { sale_mode: 'representacao', supplier: 'EAATA' });
  assert.deepEqual(normalizeSaleMode('', 'Athena'), { sale_mode: 'distribuicao', supplier: 'Athena' });
  assert.deepEqual(normalizeSaleMode('distribuicao', 'MAHOVI'), { sale_mode: 'distribuicao', supplier: 'Athena' });
  assert.deepEqual(normalizeSaleMode('representacao', 'Lapek'), { sale_mode: 'representacao', supplier: 'Lapek' });
  assert.deepEqual(normalizeSaleMode('representacao', 'Athena'), { sale_mode: 'representacao', supplier: null });
  assert.deepEqual(normalizeSaleMode('', ''), { sale_mode: null, supplier: null });
  assert.deepEqual(normalizeSaleMode('qualquer', ''), { sale_mode: null, supplier: null });
});
