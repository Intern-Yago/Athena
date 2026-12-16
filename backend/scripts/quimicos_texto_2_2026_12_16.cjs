// 2ª leva: arruma o texto bagunçado dos 11 químicos `prod_omie_*` (título repetido, frases soltas,
// especificações sem fonte). Fonte: página da Sigma e o rótulo nas fotos oficiais (16/12/2026).
// Mantém vídeo, anexos, preço, SKU e Omie. Simula por padrão; grava com --apply, com backup antes.
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const { query } = require('../services/db');

const APPLY = process.argv.includes('--apply');
const ts = Date.now();
const tab = (id, title, linhas) => ({ id: `tab_${id}_${ts}`, title, content: linhas.map((l) => '• ' + l).join('\n') });

const P = {
  prod_omie_11946185249: {
    marca: 'SGT Chemicals (Sigma Tools)', ean: '0810231670152', cod: '0102000101', modelo: 'SGT-Hybrid Wax', tipo: 'Cera híbrida', conteudo: '500 ml',
    desc: [
      'A Cera Híbrida SGT-Hybrid Wax, da linha SGT Chemicals da Sigma Tools, combina carnaúba tipo 1 e SiO2 para dar brilho intenso, toque suave e boa repelência à água na pintura. A proteção dura até 2 meses, e o produto também serve para a manutenção, entre lavagens, de pinturas que já têm proteção.',
      'A aplicação é rápida, logo depois da lavagem, e o produto vem pronto para uso. Com a superfície limpa, seca e em temperatura ambiente, borrife e espalhe com microfibra em áreas de cerca de 40 × 40 cm. Use uma segunda toalha limpa e seca para retirar o excesso e finalizar. Não aplique com o veículo molhado.'
    ],
    specs: ['Composição: carnaúba tipo 1 e SiO2', 'Proteção: até 2 meses', 'Uso: pronto para uso, em spray'],
    modo: ['Com a superfície limpa, seca e em temperatura ambiente, borrife o produto', 'Espalhe com microfibra em áreas de cerca de 40 × 40 cm', 'Retire o excesso com uma segunda toalha limpa e seca', 'Não aplique com o veículo molhado'],
    apl: ['Proteção da pintura automotiva', 'Finalização após a lavagem', 'Manutenção de pinturas já protegidas', 'Detalhamento automotivo']
  },
  prod_omie_11946185243: {
    marca: 'SGT Chemicals (Sigma Tools)', ean: '0810231670145', cod: '0102000201', modelo: 'SGT-Ceramiq', tipo: 'Selante cerâmico SiO2', conteudo: '500 ml',
    desc: [
      'O Selante Cerâmico SGT-Ceramiq, da linha SGT Chemicals da Sigma Tools, usa nanotecnologia cerâmica (SiO2) para formar um filme protetor na pintura. Melhora o brilho e o toque, reduz a aderência de sujeira, facilita as próximas lavagens e protege contra raios UV, com proteção de até 6 meses e ótima repelência à água.',
      'Também serve para a manutenção de vitrificações que já estão no carro. Com a superfície limpa, seca e em temperatura ambiente, borrife e espalhe com microfibra em áreas de cerca de 40 × 40 cm, depois retire o excesso com uma segunda toalha limpa e seca. A cura parcial leva 2 horas e a total, 24 horas.'
    ],
    specs: ['Tecnologia: SiO2 (nanotecnologia cerâmica)', 'Proteção: até 6 meses, com defesa contra raios UV', 'Cura: parcial em 2 h, total em 24 h', 'Uso: pronto para uso, em spray'],
    modo: ['Com a superfície limpa, seca e em temperatura ambiente, borrife o produto', 'Espalhe com microfibra em áreas de cerca de 40 × 40 cm', 'Retire o excesso com uma segunda toalha limpa e seca', 'Respeite a cura: parcial em 2 horas e total em 24 horas'],
    apl: ['Proteção da pintura automotiva', 'Manutenção de superfícies vitrificadas', 'Aumento da repelência à água', 'Detalhamento e acabamento automotivo']
  },
  prod_omie_11946185236: {
    marca: 'Veneto (Sigma Tools)', ean: '0810231670367', cod: '0101000401', modelo: 'ÚNICO', tipo: 'Composto polidor de corte, refino e lustro', conteudo: '500 g',
    desc: [
      'O Composto Polidor ÚNICO, da Veneto, faz as três etapas do polimento com um só produto: corte, refino e lustro. Os abrasivos calibrados evoluem durante o trabalho, o que permite corrigir imperfeições da pintura e, no mesmo processo, chegar a um alto nível de brilho e reflexo.',
      'O nível de correção é ajustado pela escolha da boina e pela técnica, conforme o verniz, os defeitos e o resultado esperado. A fórmula é bem lubrificada e dá mais tempo de trabalho, com mais controle e produtividade no polimento. É indicado para uso profissional em estética e detalhamento automotivo.'
    ],
    specs: ['Etapas: corte, refino e lustro', 'Tecnologia: abrasivos calibrados, de evolução progressiva', 'Característica: alta lubrificação, maior tempo de trabalho', 'Indicação: uso profissional'],
    modo: ['Escolha a boina conforme a etapa: mais agressiva para o corte, mais macia para o refino e o lustro', 'Aplique pequenas quantidades sobre a boina', 'Ajuste a técnica e a pressão ao verniz e ao nível dos defeitos', 'Retire o excesso com toalha de microfibra'],
    apl: ['Correção de pintura automotiva', 'Etapas de corte, refino e lustro', 'Remoção de imperfeições e recuperação do brilho', 'Polimento profissional, estética e detalhamento']
  },
  prod_omie_11946185298: {
    marca: 'SGT Chemicals (Sigma Tools)', ean: '0810231670183', cod: '0103000502', modelo: 'SGT-Mol', tipo: 'Lava autos desengraxante concentrado', conteudo: '1,5 L',
    desc: [
      'O Lava Autos Desengraxante SGT-Mol, da linha SGT Chemicals da Sigma Tools, é um detergente automotivo de alta concentração para pré-lavagem e limpeza pesada de veículos leves e pesados, além de motores, máquinas, carrocerias e chassis. Remove a sujeira com eficiência sem agredir a superfície e tem alta formação de espuma.',
      'A diluição segue o nível de sujeira: até 1:10 para sujeira pesada, até 1:40 para sujeira média ou manutenção e até 1:100 na lavagem com balde. Na diluição de balde, a embalagem de 1,5 litro rende até 151 litros de solução. Com o veículo à sombra, aplique, deixe agir alguns instantes sem deixar secar, esfregue suavemente e enxágue com bastante água.'
    ],
    specs: ['Diluição sujeira pesada: até 1:10', 'Diluição sujeira média / manutenção: até 1:40', 'Diluição na lavagem com balde: até 1:100', 'Rendimento (balde): até 151 L de solução', 'Validade: 36 meses a partir da fabricação'],
    modo: ['Dilua em água conforme a sujeira: pesada até 1:10, média/manutenção até 1:40, balde até 1:100', 'Com o veículo à sombra e a superfície em temperatura ambiente, aplique em todo o veículo', 'Deixe agir alguns instantes, sem deixar secar', 'Esfregue suavemente e enxágue completamente com água', 'Não aplique sob sol direto nem em superfície quente'],
    apl: ['Pré-lavagem de veículos leves e pesados', 'Limpeza pesada de carrocerias e chassis', 'Motores, máquinas e implementos', 'Lava-jatos e estética automotiva']
  },
  prod_omie_11946185285: {
    marca: 'SGT Chemicals (Sigma Tools)', ean: '0810231670084', cod: '0103000201', modelo: 'SGT-Wash', tipo: 'Lava autos neutro concentrado', conteudo: '500 ml',
    desc: [
      'O Lava Autos Neutro Concentrado SGT-Wash, da linha SGT Chemicals da Sigma Tools, é um shampoo automotivo de pH neutro para a lavagem de manutenção da pintura. Por ser neutro, pode ser usado em veículos com cera, selante ou vitrificação sem agredir a proteção. A fórmula tem alta lubrificação, que reduz o atrito da luva na pintura, e gera espuma densa.',
      'É super concentrado: no balde, a diluição é de 1:300 a 1:400; no Snow Foam, de 1:10 a 1:30; na shampoozeira, de 1:200 a 1:500. Na diluição de balde, o frasco de 500 ml rende de 150 a 200 litros de solução. Lave à sombra: depois da pré-lavagem, aplique, esfregue suavemente, enxágue com bastante água e seque.'
    ],
    specs: ['pH: neutro', 'Diluição no balde: 1:300 a 1:400', 'Diluição no Snow Foam: 1:10 a 1:30', 'Diluição na shampoozeira: 1:200 a 1:500', 'Rendimento (balde): 150 a 200 L de solução'],
    modo: ['Lave o veículo à sombra, com a superfície em temperatura ambiente', 'Faça a pré-lavagem antes', 'Dilua conforme o método: balde 1:300 a 1:400, Snow Foam 1:10 a 1:30, shampoozeira 1:200 a 1:500', 'Aplique, esfregue suavemente, enxágue com bastante água e seque'],
    apl: ['Lavagem de manutenção automotiva', 'Lavagem com balde, Snow Foam ou shampoozeira', 'Veículos com cera, selante ou vitrificação', 'Lava-jatos, estética automotiva e detalhamento']
  },
  prod_omie_11946185290: {
    marca: 'SGT Chemicals (Sigma Tools)', ean: '0810231670329', cod: '0103000801', modelo: 'SGT-Motor', tipo: 'Limpador de chassis e motor', conteudo: '500 ml',
    desc: [
      'O Limpador de Chassis e Motor SGT-Motor, da linha SGT Chemicals da Sigma Tools, remove graxa, óleo, fuligem e sujeira pesada de motores, chassis e componentes automotivos. A fórmula quebra contaminantes difíceis e faz uma limpeza profunda, ideal como pré-limpeza antes de verniz de motor, protetores ou acabamentos.',
      'Vem pronto para uso, em frasco com gatilho. Com o motor frio, aplique direto sobre o motor, o chassi ou a área contaminada, sem deixar secar. Esfregue com pincel ou escova de detalhamento e enxágue completamente com água. Repita se necessário. Não aplique com o motor quente ou em funcionamento.'
    ],
    specs: ['Uso: pronto para uso, em spray', 'Remove: graxa, óleo, fuligem e sujeira pesada', 'Superfícies: motor, chassi e componentes automotivos'],
    modo: ['Com o motor frio, aplique direto sobre o motor, o chassi ou a área contaminada', 'Não deixe o produto secar', 'Esfregue com pincel ou escova de detalhamento', 'Enxágue completamente com água e repita se necessário', 'Não aplique com o motor quente ou em funcionamento'],
    apl: ['Limpeza de motor', 'Chassis, suspensão e caixas de roda', 'Pré-limpeza antes de verniz de motor ou protetores', 'Oficinas, lava-jatos e estética automotiva']
  },
  prod_omie_11946185272: {
    marca: 'SGT Chemicals (Sigma Tools)', ean: '0810231670350', cod: '0103000701', modelo: 'SGT-Duon', tipo: 'Limpador de pneus e borrachas', conteudo: '500 ml',
    desc: [
      'O Limpador de Pneus e Borrachas SGT-Duon, da linha SGT Chemicals da Sigma Tools, remove sujeira pesada, resíduos antigos de produtos e contaminantes de pneus e borrachas. A limpeza profunda devolve o aspecto original da borracha.',
      'Ele prepara o pneu para receber pretinho, selante ou coating, que ficam mais duradouros sobre a superfície limpa. Com a superfície fria, aplique sobre o pneu ou a borracha, esfregue com uma escova apropriada até soltar a sujeira e os resíduos antigos e enxágue completamente com água. Agite bem antes de usar.'
    ],
    specs: ['Uso: preparação de pneus e borrachas para pretinho, selante ou coating', 'Validade: 36 meses a partir da fabricação'],
    modo: ['Agite bem antes de usar', 'Com a superfície fria, aplique sobre o pneu ou a borracha', 'Esfregue com uma escova apropriada até remover a sujeira e os resíduos antigos', 'Enxágue completamente com água e repita se necessário', 'Não aplique sob sol direto nem em superfície quente'],
    apl: ['Limpeza profunda de pneus', 'Borrachas externas do veículo', 'Preparação antes de pretinho, selante ou coating', 'Lava-jatos e estética automotiva']
  },
  prod_omie_11946185278: {
    marca: 'SGT Chemicals (Sigma Tools)', ean: '0810231670299', cod: '0107000601', modelo: 'SGT-Jet Black', tipo: 'Pneu pretinho', conteudo: '500 ml',
    desc: [
      'O Pneu Pretinho SGT-Jet Black, da linha SGT Chemicals da Sigma Tools, é usado na finalização dos pneus após a lavagem, deixando um brilho intenso e com aspecto molhado. Protege e conserva a borracha, com brilho duradouro.',
      'A fórmula tem secagem rápida e alto rendimento. O produto não leva diluição: aplique direto, com o pneu limpo e seco, usando um aplicador próprio para pneus, e espalhe por igual em toda a lateral.'
    ],
    specs: ['Acabamento: brilho intenso, aspecto molhado', 'Secagem: rápida', 'Uso: aplicação direta, sem diluição'],
    modo: ['Lave e seque bem o pneu antes', 'Aplique o produto com um aplicador próprio para pneus', 'Espalhe de forma uniforme por toda a lateral do pneu', 'Aguarde a secagem antes de rodar com o veículo'],
    apl: ['Finalização de pneus após a lavagem', 'Lava-jatos e estética automotiva', 'Veículos leves e pesados']
  },
  prod_omie_11946185305: {
    marca: 'SGT Chemicals (Sigma Tools)', ean: '0810231670169', cod: '0103000101', modelo: 'SGT-Flash', tipo: 'Removedor de cola e piche', conteudo: '500 ml',
    desc: [
      'O Removedor de Cola e Piche SGT-Flash, da linha SGT Chemicals da Sigma Tools, solta contaminações difíceis: piche, cola de adesivos, resíduos de etiquetas, fita dupla face, graxa, óleo, tinta de caneta, goma e chiclete. Pode ser usado em pintura com verniz, vidros, plásticos, metais, rodas e fórmica.',
      'O produto é pronto para uso e age em 30 a 60 segundos. Borrife direto na área e aguarde conforme o tanto de resíduo. Depois, esfregue suavemente com pincel ou microfibra, enxágue com bastante água e seque. Faça antes um teste numa área pequena.'
    ],
    specs: ['Uso: pronto para uso', 'Tempo de ação: 30 a 60 segundos'],
    modo: ['Faça antes um teste numa área pequena', 'Borrife direto sobre o resíduo', 'Aguarde de 30 a 60 segundos, conforme o resíduo', 'Esfregue suavemente com pincel ou microfibra', 'Enxágue com bastante água, seque e repita se necessário'],
    apl: ['Piche e resíduos de asfalto', 'Cola de adesivos, etiquetas e fita dupla face', 'Graxa, óleo, tinta de caneta e chiclete', 'Pintura com verniz, vidros, plásticos, metais, rodas e fórmica']
  },
  prod_omie_11946185266: {
    marca: 'SGT Chemicals (Sigma Tools)', ean: '0810231670244', cod: '0107000401', modelo: 'SGT-Back To Black', tipo: 'Renovador de plásticos, pneus e borrachas', conteudo: '500 ml',
    desc: [
      'O Renovador SGT-Back To Black, da linha SGT Chemicals da Sigma Tools, renova o aspecto de plásticos, borrachas e pneus do veículo, para uso interno e externo.',
      'Com a superfície limpa e seca, aplique com um aplicador até cobrir toda a peça e aguarde a absorção. Para um acabamento mais seco e uniforme, retire o excesso com toalha de microfibra; para mais brilho, aplique uma segunda camada. Em superfícies muito ressecadas, repita a operação. Não aplique sob sol direto nem em superfície quente.'
    ],
    specs: ['Uso: interno e externo', 'Superfícies: plásticos, borrachas e pneus'],
    modo: ['Com a superfície limpa e seca, aplique com um aplicador até cobrir toda a peça', 'Aguarde a absorção do produto', 'Retire o excesso com microfibra para um acabamento mais seco e uniforme', 'Para mais brilho, aplique uma segunda camada; em superfície muito ressecada, repita', 'Não aplique sob sol direto nem em superfície quente'],
    apl: ['Plásticos internos e externos', 'Borrachas do veículo', 'Pneus', 'Estética automotiva e detalhamento']
  },
  prod_omie_11946185259: {
    marca: 'SGT Chemicals (Sigma Tools)', ean: '0810231670251', cod: '0107000201', modelo: 'SGT-Glaze', tipo: 'Selante de pneus com brilho', conteudo: '500 ml',
    desc: [
      'O Selante de Pneus com Brilho SGT-Glaze, da linha SGT Chemicals da Sigma Tools, deixa os pneus com acabamento brilhante na finalização após a lavagem.',
      'Com o pneu limpo, seco e em temperatura ambiente, aplique com um aplicador para pneus e espalhe por igual, cobrindo toda a superfície. Aguarde a secagem e, em média, 30 minutos para o produto ancorar. Para mais durabilidade ou brilho, aplique uma segunda camada; em pneus muito ressecados, repita a operação. Não aplique sob sol direto.'
    ],
    specs: ['Acabamento: com brilho', 'Tempo de ancoragem: cerca de 30 minutos'],
    modo: ['Com o pneu limpo, seco e em temperatura ambiente, aplique com um aplicador para pneus', 'Espalhe de forma uniforme, cobrindo toda a superfície', 'Aguarde a secagem e, em média, 30 minutos para a ancoragem', 'Para mais durabilidade ou brilho, aplique uma segunda camada; em pneu muito ressecado, repita', 'Não aplique sob sol direto nem em superfície quente'],
    apl: ['Pneus automotivos', 'Finalização após a lavagem', 'Estética automotiva e detalhamento']
  }
};

(async () => {
  const ids = Object.keys(P);
  const { rows } = await query('SELECT id, name, description, specs, custom_tabs, sku FROM products WHERE id = ANY($1)', [ids]);
  if (rows.length !== ids.length) throw new Error('Faltou produto: ' + ids.filter((i) => !rows.find((r) => r.id === i)).join(', '));
  const plano = rows.map((r) => {
    const p = P[r.id];
    if (String(r.sku).replace(/^0+/, '') !== p.cod.replace(/^0+/, '')) throw new Error(`SKU não bate em ${r.id}: ${r.sku} x ${p.cod}`);
    return {
      id: r.id, name: r.name,
      description: p.desc.join('\n\n'),
      specs: [`Modelo: ${p.modelo}`, `Tipo: ${p.tipo}`, `Conteúdo: ${p.conteudo}`, ...p.specs, `Marca: ${p.marca}`, `Código do produto: ${p.cod}`, `Código de barras (EAN): ${p.ean}`],
      custom_tabs: [tab('uso', 'Modo de Uso', p.modo), tab('app', 'Aplicações', p.apl)]
    };
  });
  if (!APPLY) { console.log(JSON.stringify(plano[0], null, 1)); console.log(`\nSIMULAÇÃO: ${plano.length} produtos. Rode com --apply.`); process.exit(0); }
  const dir = path.join(__dirname, '..', 'data', 'vistoria', '2026-12-16');
  fs.mkdirSync(dir, { recursive: true });
  const b = path.join(dir, `backup_quimicos_texto2_${ts}.json`);
  fs.writeFileSync(b, JSON.stringify(rows, null, 1));
  console.log('Backup:', b);
  for (const x of plano) {
    await query('UPDATE products SET description = $2, specs = $3::jsonb, custom_tabs = $4::jsonb, updated_at = NOW() WHERE id = $1',
      [x.id, x.description, JSON.stringify(x.specs), JSON.stringify(x.custom_tabs)]);
  }
  console.log('Atualizados:', plano.length);
  process.exit(0);
})().catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
