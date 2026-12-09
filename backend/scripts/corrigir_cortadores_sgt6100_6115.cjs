/**
 * Corrige prod_sigma_sgt-6100 e prod_sigma_sgt-6115: estavam com nome/descrição/fotos de acessório
 * (Fresa 25mm / Disco de Corte) mas id, preço e vínculo Omie das máquinas (cortadores).
 * Fonte: página Sigma do SGT-6100 + informativo; SGT-6115 saiu do site da Sigma → catálogo impresso (R2).
 * Uso: node backend/scripts/corrigir_cortadores_sgt6100_6115.cjs [--apply]
 */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env'), quiet: true });
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const { query } = require('../services/db');
const { uploadToR2 } = require('../r2Service');

const APPLY = process.argv.includes('--apply');
const CANON = 'https://pub-fd5d45a1dd144e14aa81b6a686385df9.r2.dev';
const canon = (u) => u.replace(/^https:\/\/images\.athenaconsultoria\.com\.br/, CANON);
const slugify = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 95);
const CAT_NAME = 'Ferramentas Manuais & Especiais';
const DF = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../data/produtos_df_09_11_calculados.json')));
const tabela = (c) => +(DF.find((d) => d.codigo === c).valor_venda_40 * 1.1).toFixed(2); // (lista+IPI+ST)×1,10×1,40

const COMMON_TAGS = ['Sigma Tools', 'SGT Tools', 'sigma', 'ferramenta elétrica', 'ferramenta eletrica', 'construção civil', 'construcao civil',
  'obra', 'reforma', 'manutenção predial', 'manutencao predial', 'eletricista', 'encanador', 'instalações elétricas', 'instalações hidráulicas',
  'instalacoes eletricas', 'instalacoes hidraulicas', '220V', 'corte em alvenaria', 'corte em concreto', 'ferramenta profissional', 'uso profissional'];

const P = {
  'prod_sigma_sgt-6100': {
    code: '0702610000', omieCode: 'SGT-6100-220V', ean: '7908276663949',
    name: 'Cortador de Parede Elétrico 35 mm 2000W 220V – Sigma Tools SGT-6100',
    description: `O Cortador de Parede Elétrico Sigma Tools SGT-6100 é uma ferramenta de 2000W e 220V feita para abrir canaletas e ranhuras em paredes de tijolo, bloco e alvenaria. Ele corta com largura e profundidade de até 35 mm, com ajuste de profundidade de 0 a 35 mm, e vem com fresa dentada de 25 mm, chave fixa, chave de ajuste da fresa e duas escovas de carvão.

Com rotação de até 2.000 rpm, a fresa abre o rasgo na parede para a passagem de eletrodutos e tubulações, dispensando o trabalho manual com talhadeira e marreta. É indicado para eletricistas, encanadores e equipes de obra e manutenção predial que precisam fazer instalações elétricas e hidráulicas embutidas com rapidez e bom acabamento.`,
    specs: ['Modelo: SGT-6100', 'Tipo: Cortador de parede elétrico (abridor de canaletas)', 'Tensão: 220V', 'Frequência: 60 Hz', 'Potência: 2000W',
      'Rotação: 2.000 rpm', 'Profundidade e Largura Máx. do Corte: 35 mm', 'Ajuste de Profundidade: 0 a 35 mm', 'Fresa Inclusa: 25 mm (código 0754610050)',
      'Acessório Avulso: Fresa 35 mm (código 0754610051)', 'Dimensões (C × L × A): 370 × 370 × 270 mm', 'Peso Aproximado: 8 kg',
      'Código do Produto: 0702610000', 'Código de Barras (EAN): 7908276663949'],
    tabs: [
      { id: 'tab_diferenciais', title: 'Diferenciais', content: '• Cortes e ranhuras com facilidade e rapidez\n• Reduz tempo e esforço em relação ao corte manual\n• Ajuste de profundidade de corte de 0 a 35 mm\n• Ótimo acabamento do corte\n• Excelente resistência e durabilidade' },
      { id: 'tab_aplicacoes', title: 'Aplicações', content: '• Instalações elétricas embutidas (eletrodutos)\n• Instalações hidráulicas embutidas\n• Corte em tijolos, blocos e alvenaria\n• Obras, reformas e manutenção predial' },
      { id: 'tab_itens_inclusos', title: 'Itens Inclusos', content: '• 1 Cortador de parede elétrico SGT-6100\n• 1 Fresa com dentes de 25 mm de largura\n• 1 Chave fixa\n• 2 Escovas de carvão\n• 1 Chave de ajuste da fresa' },
    ],
    tags: ['cortador de parede', 'cortador de parede elétrico', 'cortador de parede eletrico', 'abridor de canaleta', 'abridor de canaletas',
      'ranhuradeira', 'ranhuradeira de parede', 'fresadora de parede', 'cortadora de parede', 'máquina de cortar parede', 'maquina de cortar parede',
      'canaleta para eletroduto', 'corte de parede', 'abrir parede', 'rasgo em parede', 'rasgar parede', 'corte em tijolo', 'corte em bloco',
      'fresa 25mm', 'fresa 35mm', 'fresa para cortador de parede', 'escova de carvão', '2000W', '35mm', '2000 rpm', 'SGT-6100', 'SGT6100',
      'SGT-6100-220V', '0702610000', '7908276663949', 'cortador de parede sigma', ...COMMON_TAGS],
    images: { sigma: ['https://www.sigmatools.com.br/site/wp-content/uploads/2025/04/2-17.jpg', 'https://www.sigmatools.com.br/site/wp-content/uploads/2025/04/4-15.jpg', 'https://www.sigmatools.com.br/site/wp-content/uploads/2025/04/3-18.jpg'] },
    files: [
      { title: 'Informativo Técnico', url: 'https://www.sigmatools.com.br/site/arquivos/informativos/SGT-6100%20-%20CORTADOR%20DE%20PAREDE%20ELETRICO%20-%20INFO.pdf' },
      { title: 'Vista Explodida', url: 'https://www.sigmatools.com.br/site/arquivos/vista-explodida/SGT-6100%20-%20220V%20-%20CORTADOR%20DE%20PAREDE%20ELETRICO%20-%20VE.pdf' },
      { title: 'Manual de Instruções', url: 'https://www.sigmatools.com.br/arquivos/Manuais/SGT-6100%20-%20CORTADOR%20DE%20PAREDE%20ELETRICO%20-%20MN.pdf' },
    ],
    weight: 8, dims: { length: 37, width: 37, height: 27 },
  },
  'prod_sigma_sgt-6115': {
    code: '0702611500', omieCode: 'SGT-6115-220V', ean: null,
    name: 'Cortador de Concreto Elétrico 410 mm 5000W 220V – Sigma Tools SGT-6115',
    description: `O Cortador de Concreto Elétrico Sigma Tools SGT-6115 é uma máquina de 5000W e 220V para corte de paredes e estruturas de concreto e alvenaria. Ele trabalha com disco de 410 mm de diâmetro e alcança até 300 mm de profundidade de corte, o que permite abrir vãos e fazer recortes em paredes espessas em menos passadas.

O disco gira a 2.200 rpm e a linha conta com bomba d'água própria (SGT-6115, código 07546115138) e disco de corte de reposição (código 0301611501), vendidos com códigos próprios. É indicado para construtoras, equipes de demolição, reforma e manutenção predial que precisam abrir portas, janelas e passagens com precisão e produtividade.`,
    specs: ['Modelo: SGT-6115', 'Tipo: Cortador de concreto elétrico (serra de parede)', 'Tensão: 220V', 'Frequência: 60 Hz', 'Potência: 5000W',
      'Velocidade: 2.200 rpm', 'Diâmetro do Disco: 410 mm', 'Profundidade Máxima do Corte: 300 mm',
      'Disco de Reposição: Disco de Corte para SGT-6115 (código 0301611501)', 'Bomba d\'Água SGT-6115: código 07546115138', 'Código do Produto: 0702611500'],
    tabs: [
      { id: 'tab_diferenciais', title: 'Diferenciais', content: '• Motor de 5000W para corte contínuo em concreto\n• Disco de 410 mm com até 300 mm de profundidade de corte\n• Bomba d\'água e disco de reposição com códigos próprios da linha SGT-6115\n• Acompanha chaves de serviço e bolsa de acessórios' },
      { id: 'tab_aplicacoes', title: 'Aplicações', content: '• Abertura de portas, janelas e passagens em paredes de concreto\n• Recortes em alvenaria estrutural\n• Demolição controlada e reformas\n• Construtoras e manutenção predial' },
      { id: 'tab_info', title: 'Informações Importantes', content: '• Modelo retirado do site atual da Sigma Tools; dados técnicos conforme catálogo impresso Sigma Tools.\n• Disco de corte e bomba d\'água possuem códigos próprios de reposição.' },
    ],
    tags: ['cortador de concreto', 'cortador de concreto elétrico', 'cortador de concreto eletrico', 'serra de parede', 'serra para concreto',
      'serra de concreto', 'cortadora de concreto', 'máquina de cortar concreto', 'maquina de cortar concreto', 'corte de concreto', 'corte de parede',
      'abrir vão em parede', 'abrir porta na parede', 'abrir janela na parede', 'demolição', 'demolicao', 'disco 410mm', 'disco de corte 410mm',
      'disco para concreto', 'corte a água', 'corte com refrigeração', '5000W', '300mm', '2200 rpm', 'SGT-6115', 'SGT6115', 'SGT-6115-220V',
      '0702611500', 'cortador de concreto sigma', ...COMMON_TAGS],
    images: { catalogCrop: { src: 'produtos/ferramenta-sgt-6115-sigma-tool-6642db2b8484.webp', machine: { left: 50, top: 55, width: 370, height: 250 } } },
    files: [],
  },
};

(async () => {
  const { rows } = await query('SELECT * FROM products WHERE id = ANY($1)', [Object.keys(P)]);
  const bk = path.resolve(__dirname, '../data/vistoria/2026-12-09/backup_cortadores_sgt6100_6115.json');
  if (APPLY) fs.writeFileSync(bk, JSON.stringify(rows, null, 1));
  for (const p of rows) {
    const c = P[p.id];
    const price = Math.max(+p.price || 0, tabela(c.code)); // só sobe
    console.log(`\n${p.id}\n  nome: ${p.name}\n     → ${c.name}\n  sku: ${p.sku} → ${c.code} | omie_code: ${p.omie_code} → ${c.omieCode} (Omie id ${p.omie_codigo_produto} mantido)\n  preço: ${p.price} → ${price}\n  tags: ${new Set(c.tags.map((t) => t.toLowerCase())).size} | specs: ${c.specs.length} | arquivos: ${c.files.length}`);
    if (!APPLY) continue;
    const images = [];
    if (c.images.sigma) {
      for (const [k, src] of c.images.sigma.entries()) {
        const r = await fetch(src, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        const up = await uploadToR2({ file: Buffer.from(await r.arrayBuffer()), folder: 'athena_produtos', filename: `sigma-${c.code}-${k ? 'detalhe-' + k : 'principal'}.jpg` });
        images.push(canon(up.url));
      }
    } else {
      const r = await fetch(`${CANON}/${c.images.catalogCrop.src}`);
      const buf = Buffer.from(await r.arrayBuffer());
      const m = await sharp(buf).metadata();
      const crop = await sharp(buf).extract(c.images.catalogCrop.machine).extend({ top: 40, bottom: 40, left: 40, right: 40, background: '#ffffff' }).png().toBuffer();
      images.push(canon((await uploadToR2({ file: crop, folder: 'athena_produtos', filename: `sigma-${c.code}-principal.png` })).url));
      const page = await sharp(buf).extract({ left: 0, top: 0, width: m.width, height: Math.round(m.height * 0.33) }).png().toBuffer();
      images.push(canon((await uploadToR2({ file: page, folder: 'athena_produtos', filename: `sigma-${c.code}-ficha-catalogo.png` })).url));
    }
    const attachments = [];
    for (const f of c.files) {
      const r = await fetch(f.url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
      const fname = `sigma-${c.code}-${slugify(f.title)}.pdf`;
      const up = await uploadToR2({ file: Buffer.from(await r.arrayBuffer()), folder: 'documentos', filename: fname });
      attachments.push({ id: `att_${Date.now()}_${attachments.length}`, title: f.title, name: f.title, url: canon(up.url), fileName: fname, fileSize: 'PDF' });
    }
    const tags = [...new Map(c.tags.map((t) => [t.toLowerCase(), t])).values()];
    await query(`UPDATE products SET name=$2, sku=$4, omie_code=$5, price=$6, preco_venda=$6, price_source='sigma_df_09_11',
      description=$7, specs=$8::jsonb, custom_tabs=$9::jsonb, tags=$10::jsonb, image=$11, images=$12::jsonb, attachments=$13::jsonb,
      alt_text=$14, ean=$15, weight=COALESCE($16,weight), length=COALESCE($17,length), width=COALESCE($18,width), height=COALESCE($19,height), updated_at=NOW() WHERE id=$1 AND $3::text IS NOT NULL`, [
      p.id, c.name, slugify(c.name) /* $3 não usado: slug mantido p/ não quebrar links */, c.code, c.omieCode, price, c.description, JSON.stringify(c.specs), JSON.stringify(c.tabs), JSON.stringify(tags),
      images[0], JSON.stringify(images), JSON.stringify(attachments), `${c.name} ${CAT_NAME} Sigma Tools Athena Soluções Automotivas`, c.ean,
      c.weight || null, c.dims?.length || null, c.dims?.width || null, c.dims?.height || null]);
    console.log('  ✓ gravado', images.length, 'fotos', attachments.length, 'arquivos');
  }
  if (APPLY) console.log('\nbackup:', bk);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
