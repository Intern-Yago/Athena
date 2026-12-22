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

const { captionCommentCtas, matchCommentCta } = require(path.join(__dirname, '..', '..', 'backend', 'crm', 'agentAgencyService'));

const LEGENDA_4001 = `Conheça de perto a **MAH-4001 da Mahovi** e descubra novas possibilidades para o seu negócio.

👇 Comente **4001** para agendar uma visita de demonstração.

Porque até o Papai Noel sabe onde encontrar os equipamentos certos para evoluir!`;

test('lê a palavra-chave e a promessa da legenda', () => {
  assert.deepEqual(captionCommentCtas(LEGENDA_4001), [{ keyword: '4001', promise: 'agendar uma visita de demonstração' }]);
  assert.deepEqual(captionCommentCtas('Comente “EU QUERO” e receba o catálogo!'), [{ keyword: 'EU QUERO', promise: 'receba o catálogo' }]);
  assert.deepEqual(captionCommentCtas('Comente a palavra SCANNER pra ganhar 10% off'), [{ keyword: 'SCANNER', promise: 'ganhar 10% off' }]);
});

test('frases comuns com "comente" não viram palavra-chave', () => {
  assert.deepEqual(captionCommentCtas('Comente aqui sua opinião e marque um amigo'), []);
  assert.deepEqual(captionCommentCtas('Comente sua dúvida e respondemos'), []);
  assert.deepEqual(captionCommentCtas('Novidade no showroom MAHOVI'), []);
});

test('reconhece o comentário com a palavra-chave', () => {
  assert.equal(matchCommentCta(LEGENDA_4001, '4001')?.keyword, '4001');
  assert.equal(matchCommentCta(LEGENDA_4001, 'Quero! 4001 🙌')?.keyword, '4001');
  assert.equal(matchCommentCta(LEGENDA_4001, '👏👏'), null);
  assert.equal(matchCommentCta(LEGENDA_4001, '40011'), null);
  assert.equal(matchCommentCta('Comente “EU QUERO” e receba o catálogo', 'eu quero!!')?.keyword, 'EU QUERO');
});
