/**
 * Respondedor de comentários: em quais posts a IA responde (sorteio desligado; painel liga/desliga por post).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

process.env.DATABASE_URL = '';
process.env.SUPABASE_DB_URL = '';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { commentPostRule } = require(path.join(__dirname, '..', '..', 'backend', 'crm', 'agentAgencyService'));

test('post de sorteio começa desligado; post comum fica ligado', () => {
  assert.equal(commentPostRule({ id: '1', caption: '🎉 SORTEIO DE ANIVERSÁRIO!' }, {}).enabled, false);
  assert.equal(commentPostRule({ id: '2', caption: 'Novidade no showroom MAHOVI' }, {}).enabled, true);
});

test('chave do painel vale mais que a palavra da legenda', () => {
  assert.equal(commentPostRule({ id: '1', caption: 'Sorteio' }, { allowed_post_ids: ['1'] }).enabled, true);
  assert.equal(commentPostRule({ id: '2', caption: 'Novidade' }, { ignored_post_ids: ['2'] }).enabled, false);
});

test('lista de palavras configurável (vazia = nenhuma palavra bloqueia)', () => {
  assert.equal(commentPostRule({ id: '1', caption: 'Sorteio' }, { ignore_caption_words: [] }).enabled, true);
  assert.equal(commentPostRule({ id: '3', caption: 'Promoção relâmpago' }, { ignore_caption_words: ['promoção'] }).enabled, false);
});
