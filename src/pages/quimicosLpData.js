// Dados da LP /quimicos-df. Usados pela página e pelo JSON-LD gerado na build
// (vite.config.js), para o preço da página e o do Google serem sempre os mesmos.
// Preços, tamanhos e fotos vêm do catálogo (16/12/2026). Diluições só as confirmadas
// na página da Sigma ou no rótulo. Ao mudar preço no catálogo, atualize aqui.

export const SITE_URL = 'https://www.athenaconsultoria.com.br';
export const LP_PATH = '/quimicos-df';
export const LP_TITLE = 'Químicos Automotivos SGT no DF | Athena';
export const LP_DESCRIPTION = 'Lava autos, desengraxante, limpa pneu e pretinho SGT à pronta-entrega no DF para lava-jato, estética e oficina. Compra no CNPJ e cotação no WhatsApp.';
export const LP_OG_IMAGE = '/lp-quimicos/og-quimicos-df.jpg';

export const WHATSAPP_NUMBER = '5561983485671';
export const LP_NAME = 'LP Quimicos DF';
export const MAP_EMBED = 'https://www.google.com/maps?q=-15.8485502,-48.0260306&z=16&hl=pt-BR&output=embed';
export const MAP_LINK = 'https://www.google.com/maps/place/Sh+Arniqueiras%2FCol%C3%B4nia+Agr%C3%ADcola+Vereda+da+Cruz+Chac+517+-+Col.+Agr%C3%ADcola+Vereda+da+Cruz+-+St.+Hab.+Arniqueira,+Bras%C3%ADlia+-+DF/@-15.8485476,-48.0273207,18z/data=!3m1!4b1!4m6!3m5!1s0x935a3276830b9d97:0x8d02e1421cc9ab49!8m2!3d-15.8485502!4d-48.0260306!16s%2Fg%2F11c5jw91kp';
export const GENERIC_MESSAGE = 'Olá! Vi os químicos SGT no site e quero uma cotação para minha empresa.';

export const P = {
  wash: {
    name: 'SGT-Wash',
    type: 'Lava autos neutro concentrado',
    img: '/lp-quimicos/wash',
    use: 'Shampoo de pH neutro para a lavagem do dia a dia. Não tira a cera nem a vitrificação do carro.',
    sizes: [['500 ml', 23.87], ['5 L', 156.62]]
  },
  mol: {
    name: 'SGT-Mol',
    type: 'Lava autos desengraxante concentrado',
    img: '/lp-quimicos/mol',
    use: 'Desengraxante para pré-lavagem e sujeira pesada em carros, caminhões, motor e chassi.',
    sizes: [['1,5 L', 49.16], ['5 L', 127.38]]
  },
  duon: {
    name: 'SGT-Duon',
    type: 'Limpador de pneus e borrachas',
    img: '/lp-quimicos/duon',
    use: 'Limpa a fundo pneus e borrachas e prepara para receber o pretinho ou o selante.',
    sizes: [['500 ml', 24.21], ['1,5 L', 41.94]]
  },
  jetblack: {
    name: 'SGT-Jet Black',
    type: 'Pneu pretinho',
    img: '/lp-quimicos/jetblack',
    use: 'Pretinho com brilho molhado e secagem rápida para a finalização do pneu.',
    sizes: [['500 ml', 15.84], ['5 L', 80.31]]
  },
  motor: {
    name: 'SGT-Motor',
    type: 'Limpador de chassi e motor',
    img: '/lp-quimicos/motor',
    use: 'Tira graxa, óleo e fuligem de motor, chassi e peças.',
    sizes: [['500 ml', 21.52]]
  },
  flash: {
    name: 'SGT-Flash',
    type: 'Removedor de cola e piche',
    img: '/lp-quimicos/flash',
    use: 'Solta piche, cola de adesivo, fita dupla face e graxa. Borrife e aguarde de 30 a 60 segundos.',
    sizes: [['500 ml', 50.94], ['1,5 L', 118.58]]
  },
  molOficina: {
    name: 'SGT-Mol',
    type: 'Lava autos desengraxante concentrado',
    img: '/lp-quimicos/mol',
    use: 'Desengraxante para lavar motor, chassi e peças com sujeira pesada.',
    sizes: [['1,5 L', 49.16], ['5 L', 127.38]]
  },
  unico: {
    name: 'Composto Polidor Veneto ÚNICO',
    type: 'Corte, refino e lustro',
    img: '/lp-quimicos/unico',
    use: 'Faz corte, refino e lustro com um só composto. Só troca a boina.',
    sizes: [['500 g', 67.83]]
  },
  ceramiq: {
    name: 'SGT-Ceramiq',
    type: 'Selante cerâmico SiO2',
    img: '/lp-quimicos/ceramiq',
    use: 'Selante cerâmico em spray que protege a pintura por até 6 meses.',
    sizes: [['500 ml', 40.16]]
  },
  hybridwax: {
    name: 'SGT-Hybrid Wax',
    type: 'Cera de carnaúba e SiO2',
    img: '/lp-quimicos/hybridwax',
    use: 'Cera em spray para brilho e proteção da pintura por até 2 meses.',
    sizes: [['500 ml', 28.63]]
  },
  glaze: {
    name: 'SGT-Glaze',
    type: 'Selante de pneus com brilho',
    img: '/lp-quimicos/glaze',
    use: 'Deixa o pneu com acabamento brilhante na finalização da lavagem.',
    sizes: [['500 ml', 48.21]]
  },
  backtoblack: {
    name: 'SGT-Back To Black',
    type: 'Renovador de plásticos e borrachas',
    img: '/lp-quimicos/backtoblack',
    use: 'Renova plásticos, borrachas e pneus, por dentro e por fora do carro.',
    sizes: [['500 ml', 27.72]]
  }
};

// Kits com 7% de desconto sobre a soma dos preços atuais (todo kit tem 7%, ordem do Yago em 17/12/2026).
// h = altura da foto no celular e no computador; o primeiro "big" fica no meio e maior.
export const KIT_DISCOUNT = 0.07;
export const priceOf = (p, size) => p.sizes.find(([s]) => s === size)[1];
const makeKit = (kit) => {
  const total = kit.items.reduce((sum, { p, size }) => sum + priceOf(p, size), 0);
  const list = kit.items.map(({ p, size }) => `${p.name} ${size.replace(' L', 'L')}`);
  const joined = `${list.slice(0, -1).join(', ')} e ${list[list.length - 1]}`;
  return {
    ...kit,
    total,
    price: Math.round(total * (1 - KIT_DISCOUNT) * 100) / 100,
    message: `Olá! Vi o ${kit.name} com 7% de desconto (${joined}) no site e quero uma cotação para minha empresa.`
  };
};
export const KITS = {
  lavajato: makeKit({
    name: 'Kit Lava-Jato',
    text: 'Os quatro produtos da lavagem num pedido só.',
    items: [
      { p: P.wash, size: '500 ml', h: [136, 200] },
      { p: P.mol, size: '5 L', h: [176, 256], big: true },
      { p: P.jetblack, size: '500 ml', h: [136, 200] },
      { p: P.duon, size: '1,5 L', h: [128, 192] }
    ]
  }),
  oficina: makeKit({
    name: 'Kit Oficina',
    text: 'Motor, peças e chassi limpos com três produtos num pedido só.',
    items: [
      { p: P.motor, size: '500 ml', h: [140, 204] },
      { p: P.molOficina, size: '1,5 L', h: [176, 256], big: true },
      { p: P.flash, size: '500 ml', h: [132, 192] }
    ]
  }),
  estetica: makeKit({
    name: 'Kit Estética',
    text: 'Polimento, proteção e acabamento de pneus e plásticos num pedido só.',
    items: [
      { p: P.ceramiq, size: '500 ml', h: [124, 184] },
      { p: P.hybridwax, size: '500 ml', h: [128, 188] },
      { p: P.unico, size: '500 g', h: [140, 204], big: true },
      { p: P.glaze, size: '500 ml', h: [128, 188] },
      { p: P.backtoblack, size: '500 ml', h: [124, 184] }
    ]
  })
};

// Largura das fotos recortadas (altura 360 na versão pequena e 720 na -lg), para reservar o espaço
export const IMG_W = {
  wash: 112, mol: 232, duon: 140, jetblack: 110, motor: 147, flash: 124,
  unico: 105, ceramiq: 134, hybridwax: 136, glaze: 107, backtoblack: 109
};
export const imgKey = (img) => img.split('/').pop();

// Marca de cada produto (para o JSON-LD)
export const BRAND_OF = (p) => (p.name.includes('Veneto') ? 'Veneto' : 'SGT Chemicals');

// Produtos únicos da página, na ordem em que aparecem
export const LP_PRODUCTS = [P.wash, P.mol, P.duon, P.jetblack, P.motor, P.flash, P.unico, P.ceramiq, P.hybridwax, P.glaze, P.backtoblack];

// Mesmo texto do FAQ da página, em texto simples para o FAQPage do JSON-LD
export const FAQ_TEXT = [
  {
    q: 'Vocês entregam no DF e no Entorno?',
    a: 'Sim. Entregamos em todo o Distrito Federal e no Entorno. Se preferir, retire na nossa loja em Arniqueira. Combine a entrega pelo WhatsApp.'
  },
  {
    q: 'Posso comprar no CNPJ da minha empresa?',
    a: 'Sim. Atendemos lava-jatos, estéticas automotivas e oficinas e faturamos no CNPJ da sua empresa.'
  },
  {
    q: 'Qual a diluição dos produtos?',
    a: 'A diluição indicada pelo fabricante: SGT-Wash 1:300 a 1:400 no balde, 1:10 a 1:30 no snow foam e 1:200 a 1:500 na shampoozeira. SGT-Mol até 1:100. SGT-Flash: borrife direto e aguarde de 30 a 60 segundos. Para os outros produtos, mandamos o modo de uso no WhatsApp.'
  }
];
