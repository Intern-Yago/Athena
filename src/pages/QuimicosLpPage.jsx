import React, { useEffect, useRef, useState } from 'react';
import { Star, MapPin, Clock, Truck, Building2, Store, Phone, Plus, ArrowUp } from 'lucide-react';
import { setPageSeo } from '../utils/seoManager';
import { trackMetaEvent, trackMetaCustom } from '../utils/metaPixel';
import {
  WHATSAPP_NUMBER, LP_NAME, MAP_EMBED, MAP_LINK, GENERIC_MESSAGE,
  LP_TITLE, LP_DESCRIPTION, LP_PATH, LP_OG_IMAGE, SITE_URL,
  P, KITS, priceOf, KIT_DISCOUNT, IMG_W, imgKey
} from './quimicosLpData';
import './quimicosLp.css';
import { openCookiePreferences } from '../utils/cookieConsent';

// LP de Google Ads: químicos SGT para lava-jato, estética e oficina no DF.
// Produtos, preços e textos fixos ficam em quimicosLpData.js.

function WhatsAppIcon({ className = 'w-5 h-5' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
      <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z" />
    </svg>
  );
}

const waHref = (text) => `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
const productMessage = (name) => `Olá! Vi o ${name} no site e quero uma cotação para minha empresa.`;
const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// Conta como conversão: o evento Contact dispara Meta/CAPI/GA4 e a conversão do Google Ads (metaPixel.js)
function trackWhatsappClick(origem, produto = '') {
  trackMetaEvent('Contact', {
    content_name: `WhatsApp ${LP_NAME} - ${origem}${produto ? ` - ${produto}` : ''}`,
    secao: LP_NAME,
    descricao: `Clicou no WhatsApp (${origem})${produto ? `: ${produto}` : ''}`
  });
}

function WaLink({ origem, produto, text, className = '', children, ariaLabel, tabIndex, plain = false }) {
  return (
    <a
      href={waHref(text)}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => trackWhatsappClick(origem, produto)}
      className={`${plain ? '' : 'qlp-wa '}${className}`}
      aria-label={ariaLabel}
      data-wa-origem={origem}
      tabIndex={tabIndex}
    >
      {children}
    </a>
  );
}

// Mesmas avaliações do Google usadas em /distribuidora-df
const googleReviews = [
  {
    name: 'Fernando Junior',
    role: 'Proprietário de oficina no DF',
    badge: 'Local Guide, 177 avaliações',
    text: 'A Athena veio para trazer soluções, se o problema é treinamento técnico ela traz, se o problema é manutenção de equipamentos ela resolve. Sou cliente, sou fã e indico a todos!'
  },
  {
    name: 'Wellington Gonçalves de Oliveira',
    role: 'Centro de diagnóstico automotivo',
    badge: 'Cliente verificado',
    text: 'Alta tecnologia dos equipamentos, qualidade das ferramentas e expertise fora da média nos cursos ofertados. Tudo aliado a um atendimento comercial de excelência no DF.'
  },
  {
    name: 'Jeferson Muniz',
    role: 'Auto center',
    badge: 'Local Guide, 6 avaliações',
    text: 'Excelente atendimento, resolveu todas as minhas demandas! Pronta-entrega de equipamentos e agilidade que faz toda a diferença.'
  },
  {
    name: 'Eldinei',
    role: 'Oficina mecânica',
    badge: 'Local Guide, 26 avaliações',
    text: 'Empresa parceira para toda hora. Atendimento rápido, peças de procedência e suporte técnico nota 10. Recomendo de olhos fechados!'
  }
];

const faqs = [
  {
    q: 'Vocês entregam no DF e no Entorno?',
    a: <p>Sim. Entregamos em todo o Distrito Federal e no Entorno. Se preferir, retire na nossa loja em Arniqueira. Combine a entrega pelo WhatsApp.</p>
  },
  {
    q: 'Posso comprar no CNPJ da minha empresa?',
    a: <p>Sim. Atendemos lava-jatos, estéticas automotivas e oficinas e faturamos no CNPJ da sua empresa.</p>
  },
  {
    q: 'Qual a diluição dos produtos?',
    a: (
      <div className="space-y-3">
        <p>A diluição indicada pelo fabricante:</p>
        <ul className="space-y-2">
          <li><strong>SGT-Wash:</strong> 1:300 a 1:400 no balde, 1:10 a 1:30 no snow foam e 1:200 a 1:500 na shampoozeira.</li>
          <li><strong>SGT-Mol:</strong> até 1:100.</li>
          <li><strong>SGT-Flash:</strong> borrife direto e aguarde de 30 a 60 segundos.</li>
        </ul>
        <p>Para os outros produtos, mandamos o modo de uso no WhatsApp.</p>
      </div>
    )
  }
];

// Conta o número uma vez quando entra na tela. Começa visível com o valor final;
// só zera se ainda estiver fora da tela (nunca atrasa título nem botão).
function CountUp({ to, duration = 650 }) {
  const ref = useRef(null);
  const [value, setValue] = useState(to);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof window === 'undefined') return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    if (!('IntersectionObserver' in window)) return undefined;
    if (el.getBoundingClientRect().top < window.innerHeight) return undefined;

    setValue(0);
    let raf = 0;
    const io = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      io.disconnect();
      const start = performance.now();
      const tick = (now) => {
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(2, -10 * t);
        setValue(Math.round(to * (t === 1 ? 1 : eased)));
        if (t < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }, { threshold: 0.4 });
    io.observe(el);
    return () => { io.disconnect(); cancelAnimationFrame(raf); };
  }, [to, duration]);

  return <span ref={ref} className="qlp-num">{value}</span>;
}

// Fotos recortadas: versão de 360 px e -lg de 720 px de altura. O navegador escolhe pela
// largura em que a foto aparece (alturas em px no celular e a partir de 640 px).
const imgSrcSet = (img) => {
  const w = IMG_W[imgKey(img)];
  return `${img}.webp ${w}w, ${img}-lg.webp ${w * 2}w`;
};
const imgSizes = (img, hMobile, hDesktop = hMobile) => {
  const w = IMG_W[imgKey(img)];
  return `(min-width: 640px) ${Math.round((w * hDesktop) / 360)}px, ${Math.round((w * hMobile) / 360)}px`;
};

function ProductImage({ p, className, h = [176, 176], eager = false }) {
  return (
    <img
      src={`${p.img}.webp`}
      srcSet={imgSrcSet(p.img)}
      sizes={imgSizes(p.img, h[0], h[1])}
      width={IMG_W[imgKey(p.img)]}
      height="360"
      alt={`${p.name}, ${p.type.toLowerCase()}`}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      className={`object-contain ${className}`}
    />
  );
}

function PriceTable({ sizes, tone = 'dark' }) {
  return (
    <dl className={`text-sm ${tone === 'dark' ? 'text-slate-200' : 'text-slate-800'}`}>
      {sizes.map(([size, price]) => (
        <div key={size} className="qlp-row py-1.5">
          <dt className="font-semibold">{size}</dt>
          <span className="qlp-leader" aria-hidden="true" />
          <dd className={`qlp-num font-extrabold text-base ${tone === 'dark' ? 'text-white' : 'text-slate-950'}`}>{brl(price)}</dd>
        </div>
      ))}
    </dl>
  );
}

// Painel de produto no grammar do rótulo: foto, barra amarela com o nome, uso, tabela de preços, carimbo, ação
function LabelPanel({ p, origem, size = 'md', i = 0, tone = 'dark' }) {
  const big = size === 'lg';
  const light = tone === 'light';
  return (
    <article
      className={`qlp-card qlp-reveal relative ${light ? 'qlp-card--light bg-white' : 'bg-[var(--jug-2)]'} rounded-2xl overflow-hidden flex ${big ? 'flex-col sm:flex-row' : 'flex-col'}`}
      style={{ '--d': `${(i % 3) * 90}ms` }}
    >
      <div className={`relative flex items-end justify-center bg-gradient-to-b ${light ? 'from-slate-200 to-slate-50' : 'from-[var(--jug-3)] to-[var(--jug-2)]'} ${big ? 'sm:w-[44%] h-60 sm:h-auto px-6 pt-8' : 'h-52 px-6 pt-7'}`}>
        <span className="qlp-card-glow absolute inset-0" aria-hidden="true" />
        <ProductImage p={p} h={big ? [208, 288] : [176, 176]} className={`qlp-card-img qlp-shadow relative ${big ? 'h-52 sm:h-72 w-auto' : 'h-44 w-auto'}`} />
        <span className={`qlp-stamp absolute top-3 right-3 ${light ? 'qlp-stamp--ink bg-white/80' : ''}`}>Em estoque no DF</span>
      </div>
      <div className="flex-1 flex flex-col">
        <h3 className={`qlp-namebar px-5 py-2.5 ${big ? 'text-2xl sm:text-3xl' : 'text-xl'}`}>{p.name}</h3>
        <div className="flex-1 flex flex-col gap-3 px-5 pt-3 pb-5">
          <p className={`text-[13px] font-bold ${light ? 'text-amber-800' : 'text-amber-300'}`}>{p.type}</p>
          <p className={`${light ? 'text-slate-700' : 'text-slate-200'} leading-snug ${big ? 'text-base' : 'text-[15px]'}`}>{p.use}</p>
          <div className="mt-auto pt-2">
            <PriceTable sizes={p.sizes} tone={light ? 'light' : 'dark'} />
            <WaLink
              origem={origem}
              produto={p.name}
              text={productMessage(p.name)}
              className="w-full mt-4 py-3.5 px-4 text-[15px]"
            >
              <WhatsAppIcon className="w-5 h-5" />
              <span>Cotar no WhatsApp</span>
            </WaLink>
          </div>
        </div>
      </div>
    </article>
  );
}

function SectionTitle({ children, text, light = false }) {
  return (
    <div className="qlp-reveal mb-8 sm:mb-10 max-w-3xl">
      <h2 className={`qlp-display text-[34px] sm:text-5xl ${light ? 'text-slate-950' : 'text-white'}`}>{children}</h2>
      {text && <p className={`mt-3 text-base sm:text-lg ${light ? 'text-slate-700' : 'text-slate-300'}`}>{text}</p>}
    </div>
  );
}

function FaqItem({ f, open, onToggle, id }) {
  return (
    <div className="qlp-acc border-b border-slate-300" data-open={open}>
      <h3>
        <button
          type="button"
          className="qlp-acc-btn w-full flex items-center justify-between gap-4 py-5 text-left text-lg font-extrabold"
          aria-expanded={open}
          aria-controls={`${id}-painel`}
          id={`${id}-botao`}
          onClick={onToggle}
        >
          <span>{f.q}</span>
          <span className="qlp-plus w-9 h-9 shrink-0 rounded-full border-2 border-slate-950 flex items-center justify-center text-slate-950">
            <Plus className="w-5 h-5" aria-hidden="true" />
          </span>
        </button>
      </h3>
      <div className="qlp-acc-panel" id={`${id}-painel`} role="region" aria-labelledby={`${id}-botao`}>
        <div>
          <div className="pb-6 text-base text-slate-700 leading-relaxed max-w-[65ch]">{f.a}</div>
        </div>
      </div>
    </div>
  );
}

// Vitrine do topo: galões atrás, sprays na frente
// Bloco de kit com 7% de desconto (Lava-Jato, Oficina e Estética), dados em KITS (quimicosLpData.js)
function KitPanel({ kit }) {
  const mid = (kit.items.length - 1) / 2;
  return (
    <div className="qlp-kit qlp-reveal bg-white text-slate-950 rounded-2xl overflow-hidden grid lg:grid-cols-12">
      <div className="qlp-hero lg:col-span-6 relative flex items-center justify-center px-4 py-10 sm:py-12 min-h-[280px] sm:min-h-[360px]" aria-hidden="true">
        <div className="qlp-hero-grid absolute inset-0" />
        <span className="qlp-floor absolute bottom-8 sm:bottom-10 inset-x-10 h-12" />
        <span className="absolute top-5 left-5 qlp-tag px-3 py-1.5 text-sm font-extrabold">{kit.items.length} produtos com 7% de desconto</span>
        <div className="relative flex items-end justify-center">
          {kit.items.map(({ p, h, big }, i) => (
            <img
              key={p.name}
              src={`${p.img}.webp`}
              srcSet={imgSrcSet(p.img)}
              sizes={imgSizes(p.img, h[0], h[1])}
              width={IMG_W[imgKey(p.img)]}
              height="360"
              alt=""
              loading="lazy"
              decoding="async"
              className={`qlp-kit-img qlp-shadow relative object-contain w-auto h-[var(--h)] sm:h-[var(--hd)] ${big ? '-mx-1 sm:-mx-2' : 'mx-0.5'}`}
              style={{ zIndex: big ? 6 : 5 - Math.abs(i - mid), '--h': `${h[0]}px`, '--hd': `${h[1]}px`, '--r': `${(i - mid) * 2}deg`, transitionDelay: `${i * 40}ms` }}
            />
          ))}
        </div>
      </div>
      <div className="lg:col-span-6 p-6 sm:p-10">
        <h2 className="qlp-display text-[34px] sm:text-5xl">{kit.name}</h2>
        <p className="mt-2 text-base text-slate-700">{kit.text}</p>
        <dl className="mt-5 text-[15px]">
          {kit.items.map(({ p, size }) => (
            <div key={p.name} className="qlp-row py-2 border-b border-slate-200">
              <dt className="font-semibold">{p.name} {size}</dt>
              <span className="qlp-leader" aria-hidden="true" />
              <dd className="qlp-num font-bold">{brl(priceOf(p, size))}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-5 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <div className="text-sm leading-tight">
            <span className="inline-block whitespace-nowrap rounded-md bg-amber-400 text-slate-950 font-extrabold px-2 py-1">{Math.round(KIT_DISCOUNT * 100)}% de desconto no kit</span>
            <p className="mt-2 text-slate-600">
              De <s className="qlp-num">{brl(kit.total)}</s> por
            </p>
          </div>
          <span className="qlp-wide qlp-num text-4xl sm:text-5xl tracking-[-0.02em]">{brl(kit.price)}</span>
        </div>
        <WaLink origem={kit.name} produto={kit.name} text={kit.message} className="w-full mt-6 py-4 px-6 text-[17px]">
          <WhatsAppIcon className="w-6 h-6" />
          <span>Quero o kit</span>
        </WaLink>
      </div>
    </div>
  );
}

// Galão de 5L só o SGT-Mol; Wash e Jet Black aparecem no frasco de 500 ml (fotos do catálogo)
const HERO_LINEUP = [
  { src: '/lp-quimicos/jetblack-lg.webp', w: 221, cls: 'h-[250px] xl:h-[280px] -mr-3', d: 120, z: 3 },
  { src: '/lp-quimicos/mol-lg.webp', w: 465, cls: 'h-[340px] xl:h-[380px]', d: 0, z: 2 },
  { src: '/lp-quimicos/wash-lg.webp', w: 225, cls: 'h-[260px] xl:h-[290px] -ml-4', d: 60, z: 3 },
  { src: '/lp-quimicos/duon-lg.webp', w: 281, cls: 'h-[200px] xl:h-[220px] -ml-3', d: 200, z: 4 },
  { src: '/lp-quimicos/ceramiq-lg.webp', w: 267, cls: 'h-[170px] xl:h-[190px] -ml-2', d: 260, z: 5 }
];
const HERO_MOBILE = ['wash', 'mol', 'jetblack', 'duon', 'ceramiq'];

const SEGMENT_LINKS = [
  { id: 'lava-jato', label: 'Lava-jato' },
  { id: 'oficina', label: 'Oficina' },
  { id: 'estetica', label: 'Estética' }
];

export default function QuimicosLpPage() {
  const [openFaq, setOpenFaq] = useState(-1);
  const rootRef = useRef(null);
  const [showBackToNav, setShowBackToNav] = useState(false);
  const segmentNavRef = useRef(null);

  useEffect(() => {
    setPageSeo({
      title: LP_TITLE,
      description: LP_DESCRIPTION,
      canonicalPath: LP_PATH,
      image: `${SITE_URL}${LP_OG_IMAGE}`
    });

    trackMetaCustom('ViewQuimicosLp', {
      secao: LP_NAME,
      descricao: 'Visualizou a LP de químicos SGT no DF'
    });

    // Sitelinks do Google Ads abrem ?secao=lava-jato|oficina|estetica|contato (parâmetro em vez de #,
    // para o gclid não ficar depois do # e a conversão continuar atribuída ao anúncio)
    const secao = new URLSearchParams(window.location.search).get('secao');
    const alvo = secao && /^[a-z-]+$/.test(secao) ? document.getElementById(secao) : null;
    if (alvo) {
      // Salto direto (sem a rolagem suave do html), descontando o cabeçalho fixo; antes do reveal abaixo,
      // para a seção de destino já aparecer pronta
      const header = document.querySelector('.qlp header');
      const top = alvo.getBoundingClientRect().top + window.scrollY - (header?.offsetHeight || 0);
      window.scrollTo({ top, behavior: 'instant' });
    }

    // Seções entram ao rolar. O que já está na tela aparece na hora.
    const root = rootRef.current;
    let revealIo;
    if (root && 'IntersectionObserver' in window && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      const items = [...root.querySelectorAll('.qlp-reveal')];
      revealIo = new IntersectionObserver((entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) { e.target.classList.add('is-in'); revealIo.unobserve(e.target); }
        });
      }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
      items.forEach((el) => {
        if (el.getBoundingClientRect().top < window.innerHeight) el.classList.add('is-in');
        else revealIo.observe(el);
      });
      root.classList.add('qlp-js');
    }

    // Botão de voltar aos segmentos no celular aparece só depois que a faixa "Ir direto para" sai da tela
    const el = segmentNavRef.current;
    if (!el || !('IntersectionObserver' in window)) return () => revealIo?.disconnect();
    const io = new IntersectionObserver(([entry]) => {
      setShowBackToNav(!entry.isIntersecting && entry.boundingClientRect.top < 0);
    });
    io.observe(el);
    return () => { io.disconnect(); revealIo?.disconnect(); };
  }, []);

  return (
    <div ref={rootRef} className="qlp min-h-screen">

      {/* Cabeçalho */}
      <header className="sticky top-0 z-40 bg-[var(--jug)]/95 backdrop-blur border-b border-white/10">
        <div className="max-w-6xl mx-auto px-4 h-14 sm:h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img src="/lp-quimicos/athena-logo-72.webp" alt="" width="36" height="36" className="h-9 w-9 rounded-lg object-contain bg-white" />
            <div className="leading-none min-w-0">
              <span className="qlp-wide block text-base sm:text-lg tracking-tight">ATHENA</span>
              <span className="block text-[11px] text-slate-400 truncate">Soluções Automotivas, Brasília</span>
            </div>
          </div>
          <nav aria-label="Segmentos" className="hidden md:flex items-center gap-1">
            {SEGMENT_LINKS.map((seg) => (
              <a
                key={seg.id}
                href={`#${seg.id}`}
                className="px-3.5 py-2 rounded-lg text-sm font-bold text-slate-300 transition-colors hover:text-[var(--label)] hover:bg-white/5"
              >
                {seg.label}
              </a>
            ))}
          </nav>
          <WaLink origem="Header" text={GENERIC_MESSAGE} className="py-2 px-3.5 text-sm shrink-0" ariaLabel="Falar no WhatsApp">
            <WhatsAppIcon className="w-4 h-4" />
            <span>WhatsApp</span>
          </WaLink>
        </div>
      </header>

      <main>
        {/* 1. Topo */}
        <section className="qlp-hero relative overflow-hidden">
          <div className="qlp-hero-grid absolute inset-0 pointer-events-none" aria-hidden="true" />
          <div className="relative max-w-6xl mx-auto px-4 pt-6 pb-8 sm:pt-14 sm:pb-16 lg:py-20 grid lg:grid-cols-12 gap-6 lg:gap-8 items-center">
            <div className="lg:col-span-6">
              <h1 className="qlp-display text-[31px] sm:text-6xl lg:text-[60px] xl:text-[66px]">
                Químicos automotivos SGT à pronta-entrega no DF
              </h1>
              <p className="mt-4 text-[17px] sm:text-xl text-slate-300 leading-relaxed max-w-xl">
                Lava autos, desengraxante, limpa pneu e pretinho para lava-jato, estética e oficina. Compra no CNPJ e cotação no WhatsApp.
              </p>
              <div className="mt-6">
                <WaLink
                  origem="Hero CTA"
                  text="Olá! Vi os químicos SGT no site e quero a tabela de preços para minha empresa."
                  className="w-full sm:w-auto py-4 px-7 text-[17px]"
                >
                  <WhatsAppIcon className="w-6 h-6 shrink-0" />
                  <span>Pedir tabela para minha empresa</span>
                </WaLink>
              </div>
            </div>

            {/* Vitrine no celular: logo abaixo do botão */}
            <div className="lg:hidden relative flex items-end justify-center h-[150px] sm:h-[220px] -mx-2" aria-hidden="true">
              <span className="qlp-floor qlp-floor-in absolute bottom-0 inset-x-6 h-10" />
              {HERO_MOBILE.map((k, i) => (
                <img
                  key={k}
                  src={`/lp-quimicos/${k}.webp`}
                  srcSet={imgSrcSet(`/lp-quimicos/${k}`)}
                  sizes={i === 1 ? imgSizes(`/lp-quimicos/${k}`, 140, 210) : i < 3 ? imgSizes(`/lp-quimicos/${k}`, 110, 170) : imgSizes(`/lp-quimicos/${k}`, 96, 140)}
                  width={IMG_W[k]}
                  height="360"
                  loading={i === 1 ? 'eager' : 'lazy'}
                  fetchpriority={i === 1 ? 'high' : undefined}
                  alt=""
                  decoding="async"
                  className={`qlp-rise qlp-shadow relative w-auto object-contain ${i === 1 ? 'h-[140px] sm:h-[210px] z-10' : i < 3 ? 'h-[110px] sm:h-[170px] -mx-0.5 sm:-mx-1' : 'h-[96px] sm:h-[140px] ml-0.5'}`}
                  style={{ '--d': `${i * 70}ms` }}
                />
              ))}
            </div>

            {/* Vitrine no computador */}
            <div className="hidden lg:flex lg:col-span-6 relative justify-center items-end h-[440px]" aria-hidden="true">
              <span className="qlp-floor qlp-floor-in absolute bottom-2 left-[6%] right-[6%] h-16" />
              {HERO_LINEUP.map((it) => (
                <img
                  key={it.src}
                  src={it.src}
                  alt=""
                  width={it.w}
                  height="720"
                  loading="lazy"
                  decoding="async"
                  className={`qlp-rise qlp-shadow relative w-auto object-contain ${it.cls}`}
                  style={{ '--d': `${it.d}ms`, zIndex: it.z }}
                />
              ))}
              <div className="qlp-tag qlp-rise absolute top-6 left-2 xl:left-6 px-4 py-3 z-10" style={{ '--d': '420ms' }}>
                <p className="text-xs font-bold">SGT-Wash no balde</p>
                <p className="qlp-wide qlp-num text-3xl leading-none mt-1">até 1:400</p>
              </div>
              <span className="qlp-stamp qlp-rise absolute bottom-6 left-2 xl:left-6 z-10 text-sm bg-[var(--jug)]/80" style={{ '--d': '520ms' }}>Em estoque no DF</span>
            </div>
          </div>
        </section>

        {/* Faixa do rótulo: diluição indicada pelo fabricante */}
        <section className="qlp-band" aria-labelledby="diluicao-titulo">
          <div className="max-w-6xl mx-auto px-4 py-7 sm:py-10">
            <h2 id="diluicao-titulo" className="text-[15px] sm:text-base font-bold max-w-[30ch]">
              Galão concentrado vai longe. Diluição indicada no rótulo:
            </h2>
            <div className="mt-4 grid gap-6 lg:grid-cols-12 lg:items-end">
              <div className="lg:col-span-8">
                <p className="flex items-baseline gap-3 flex-wrap">
                  <span className="qlp-wide text-[22px] sm:text-3xl">SGT-Wash</span>
                  <span className="text-sm font-semibold">no balde</span>
                </p>
                <p className="qlp-wide qlp-num leading-[0.92] text-[clamp(52px,16vw,64px)] sm:text-[72px] md:text-[88px] lg:text-[78px] xl:text-[90px] tracking-[-0.03em]">
                  <span className="block sm:inline">1:300</span>
                  <span className="block sm:inline"><span className="text-[0.45em] align-middle font-extrabold mr-2 sm:mx-3">a</span>1:<CountUp to={400} /></span>
                </p>
                <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-1 max-w-md text-[15px]">
                  <dt className="font-semibold">Snow foam</dt>
                  <dd className="qlp-num font-extrabold text-right">1:10 a 1:30</dd>
                  <dt className="font-semibold">Shampoozeira</dt>
                  <dd className="qlp-num font-extrabold text-right">1:200 a 1:500</dd>
                </dl>
              </div>
              <div className="lg:col-span-4 border-t-2 lg:border-t-0 lg:border-l-2 border-slate-950/80 pt-5 lg:pt-0 lg:pl-8">
                <p className="qlp-wide text-[22px] sm:text-3xl">SGT-Mol</p>
                <p className="qlp-wide qlp-num leading-[0.92] text-[clamp(48px,14vw,56px)] sm:text-[80px] lg:text-[58px] xl:text-[72px] tracking-[-0.03em]">
                  <span className="text-[0.38em] align-middle font-extrabold mr-2">até</span>1:<CountUp to={100} />
                </p>
                <p className="mt-2 text-sm font-semibold">Desengraxante para pré-lavagem e sujeira pesada.</p>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Faixa de confiança */}
        <section aria-label="Por que comprar com a Athena" className="border-b border-white/10">
          <ul className="max-w-6xl mx-auto px-4 py-6 grid grid-cols-2 md:grid-cols-4 gap-x-4 gap-y-5">
            {[
              { icon: <Star className="w-5 h-5 fill-current" />, title: 'Nota 5,0', text: 'no Google' },
              { icon: <Truck className="w-5 h-5" />, title: 'Pronta-entrega', text: 'em Brasília' },
              { icon: <Building2 className="w-5 h-5" />, title: 'Compra no CNPJ', text: 'da sua empresa' },
              { icon: <Store className="w-5 h-5" />, title: 'Loja física', text: 'em Arniqueira' }
            ].map((item) => (
              <li key={item.title} className="flex items-center gap-3">
                <span className="w-11 h-11 shrink-0 rounded-full border-2 border-[var(--label)] text-[var(--label)] flex items-center justify-center">{item.icon}</span>
                <span className="leading-tight">
                  <strong className="block text-[15px] font-extrabold">{item.title}</strong>
                  <span className="text-sm text-slate-400">{item.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>

        {/* Atalhos por segmento no celular (não fixos, para não roubar tela ao rolar) */}
        <nav
          id="segmentos"
          ref={segmentNavRef}
          aria-label="Ir direto para o seu segmento"
          className="md:hidden scroll-mt-[34vh] border-b border-white/10 bg-[var(--jug)]"
        >
          <div className="max-w-6xl mx-auto px-4 py-4">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2.5">Ir direto para:</p>
            <div className="grid grid-cols-3 gap-2">
              {SEGMENT_LINKS.map((seg) => (
                <a
                  key={seg.id}
                  href={`#${seg.id}`}
                  className="min-h-[44px] px-2 rounded-xl border border-white/15 bg-[var(--jug-2)] text-sm font-extrabold text-white flex items-center justify-center text-center transition-colors hover:border-[var(--label)] hover:text-[var(--label)] active:border-[var(--label)] active:text-[var(--label)]"
                >
                  {seg.label}
                </a>
              ))}
            </div>
          </div>
        </nav>

        {/* 3. Para lava-jato (maior destaque) */}
        <section id="lava-jato" className="scroll-mt-14 sm:scroll-mt-16 py-12 sm:py-20 bg-slate-100 text-slate-950">
          <div className="max-w-6xl mx-auto px-4">
            <SectionTitle light text="Do shampoo ao pretinho: os quatro que o lava-jato mais usa no dia.">
              Para lava-jato
            </SectionTitle>
            <div className="grid gap-5 lg:grid-cols-2">
              <LabelPanel p={P.wash} origem="Lava-jato" size="lg" tone="light" i={0} />
              <LabelPanel p={P.mol} origem="Lava-jato" size="lg" tone="light" i={1} />
              <LabelPanel p={P.duon} origem="Lava-jato" size="lg" tone="light" i={2} />
              <LabelPanel p={P.jetblack} origem="Lava-jato" size="lg" tone="light" i={3} />
            </div>
          </div>
        </section>

        {/* 4. Kit Lava-Jato */}
        <section className="pb-12 sm:pb-20 bg-slate-100">
          <div className="max-w-6xl mx-auto px-4">
            <KitPanel kit={KITS.lavajato} />
          </div>
        </section>

        <div className="qlp-stripe" aria-hidden="true" />

        {/* 5. Para oficina */}
        <section id="oficina" className="scroll-mt-14 sm:scroll-mt-16 py-12 sm:py-20 bg-[var(--jug-2)]">
          <div className="max-w-6xl mx-auto px-4">
            <SectionTitle text="Peças, chassi e motor limpos para a próxima etapa do serviço.">
              Para oficina
            </SectionTitle>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 [&_article]:bg-[var(--jug)]">
              <LabelPanel p={P.motor} origem="Oficina" i={0} />
              <LabelPanel p={P.flash} origem="Oficina" i={1} />
              <LabelPanel p={P.molOficina} origem="Oficina" i={2} />
            </div>
            <div className="mt-10 sm:mt-14">
              <KitPanel kit={KITS.oficina} />
            </div>
          </div>
        </section>

        <div className="qlp-stripe" aria-hidden="true" />

        {/* 6. Para estética */}
        <section id="estetica" className="scroll-mt-14 sm:scroll-mt-16 py-12 sm:py-20 bg-slate-100 text-slate-950">
          <div className="max-w-6xl mx-auto px-4">
            <SectionTitle light text="Polimento, proteção da pintura e acabamento de pneus e plásticos.">
              Para estética automotiva
            </SectionTitle>
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <LabelPanel p={P.unico} origem="Estetica" tone="light" i={0} />
              <LabelPanel p={P.ceramiq} origem="Estetica" tone="light" i={1} />
              <LabelPanel p={P.hybridwax} origem="Estetica" tone="light" i={2} />
              <LabelPanel p={P.glaze} origem="Estetica" tone="light" i={3} />
              <LabelPanel p={P.backtoblack} origem="Estetica" tone="light" i={4} />
            </div>
            <div className="mt-10 sm:mt-14">
              <KitPanel kit={KITS.estetica} />
            </div>
          </div>
        </section>

        {/* 7. Avaliações do Google */}
        <section className="py-12 sm:py-20 bg-white text-slate-950">
          <div className="max-w-6xl mx-auto px-4">
            <div className="flex flex-wrap items-end justify-between gap-4 mb-8 sm:mb-10">
              <h2 className="qlp-display text-[34px] sm:text-5xl">Nota 5,0 no Google</h2>
              <div className="flex text-amber-500" role="img" aria-label="5 de 5 estrelas">
                {[0, 1, 2, 3, 4].map((i) => <Star key={i} className="w-7 h-7 fill-current" />)}
              </div>
            </div>
            <div className="grid gap-x-10 md:grid-cols-2">
              {googleReviews.map((rev) => (
                <figure key={rev.name} className="qlp-reveal py-6 border-t-2 border-slate-950" style={{ '--d': `${(googleReviews.indexOf(rev) % 2) * 90}ms` }}>
                  <blockquote className="text-lg leading-relaxed text-slate-800">“{rev.text}”</blockquote>
                  <figcaption className="mt-4 text-sm">
                    <strong className="font-extrabold text-slate-950">{rev.name}</strong>
                    <span className="text-slate-600">, {rev.role}. {rev.badge}.</span>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>

        {/* 8. Perguntas frequentes */}
        <section className="py-12 sm:py-20 bg-slate-100 text-slate-950 qlp-faq">
          <div className="max-w-3xl mx-auto px-4">
            <h2 className="qlp-reveal qlp-display text-[34px] sm:text-5xl mb-8">Perguntas frequentes</h2>
            <div className="qlp-reveal border-t-2 border-slate-950">
              {faqs.map((f, i) => (
                <FaqItem
                  key={f.q}
                  f={f}
                  id={`faq-${i}`}
                  open={openFaq === i}
                  onToggle={() => setOpenFaq(openFaq === i ? -1 : i)}
                />
              ))}
            </div>
          </div>
        </section>

        {/* 9. Final: endereço, horário e WhatsApp */}
        <section id="contato" className="scroll-mt-14 sm:scroll-mt-16 py-12 sm:py-20">
          <div className="max-w-6xl mx-auto px-4 grid lg:grid-cols-12 gap-10 items-stretch">
            <div className="qlp-reveal lg:col-span-6 flex flex-col">
              <h2 className="qlp-display text-[34px] sm:text-5xl">Distribuído em Brasília pela Athena</h2>
              <p className="mt-3 text-base sm:text-lg text-slate-300">Peça a tabela da sua empresa ou passe na loja.</p>
              <ul className="mt-6 space-y-3 text-base text-slate-200">
                <li className="flex items-start gap-3">
                  <MapPin className="w-5 h-5 text-[var(--label)] shrink-0 mt-0.5" aria-hidden="true" />
                  <a href={MAP_LINK} target="_blank" rel="noopener noreferrer" className="underline decoration-amber-400/60 underline-offset-4 hover:text-white hover:decoration-amber-300">
                    ST SHA Conjunto 6 Chácara 517, Loja 05, Arniqueira, Brasília, DF. CEP 71996-413
                  </a>
                </li>
                <li className="flex items-center gap-3">
                  <Clock className="w-5 h-5 text-[var(--label)] shrink-0" aria-hidden="true" />
                  <span>Segunda a sexta, das 8h às 18h</span>
                </li>
                <li className="flex items-center gap-3">
                  <Phone className="w-5 h-5 text-[var(--label)] shrink-0" aria-hidden="true" />
                  <WaLink
                    plain
                    origem="Final telefone"
                    text={GENERIC_MESSAGE}
                    className="qlp-num underline decoration-amber-400/60 underline-offset-4 hover:text-white hover:decoration-amber-300"
                  >
                    WhatsApp (61) 98348-5671
                  </WaLink>
                </li>
              </ul>
              <div className="mt-8 lg:mt-auto lg:pt-8">
                <WaLink origem="Final" text={GENERIC_MESSAGE} className="w-full sm:w-auto py-5 px-8 text-lg">
                  <WhatsAppIcon className="w-6 h-6" />
                  <span>Pedir cotação no WhatsApp</span>
                </WaLink>
              </div>
            </div>
            <div className="qlp-reveal qlp-map lg:col-span-6 flex flex-col" style={{ '--d': '120ms' }}>
              <div className="relative rounded-2xl overflow-hidden ring-2 ring-[var(--label)] bg-[var(--jug-2)] h-[280px] sm:h-[340px] lg:h-full lg:min-h-[360px]">
                <iframe
                  title="Mapa da loja Athena em Arniqueira, Brasília"
                  src={MAP_EMBED}
                  className="absolute inset-0 w-full h-full border-0"
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                  allowFullScreen
                />
              </div>
              <a
                href={MAP_LINK}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex items-center gap-2 self-start text-sm font-bold text-amber-300 underline underline-offset-4 hover:text-amber-200"
              >
                <MapPin className="w-4 h-4" aria-hidden="true" />
                Abrir no Google Maps e traçar a rota
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/10 py-6 px-4 text-center text-xs text-slate-400 space-y-1">
        <p>© 2026 Athena Soluções Automotivas, Brasília, DF</p>
        <p>
          <a href="/politica-de-privacidade" className="underline underline-offset-2 hover:text-white">Política de Privacidade</a>
          {' e '}
          <a href="/politica-de-cookies" className="underline underline-offset-2 hover:text-white">Política de Cookies</a>
          {' · '}
          <button type="button" onClick={openCookiePreferences} className="underline underline-offset-2 hover:text-white cursor-pointer">Preferências de cookies</button>
        </p>
      </footer>

      {/* Botão flutuante no celular: sobe direto para a faixa de segmentos */}
      <a
        href="#segmentos"
        aria-label="Voltar para os segmentos"
        tabIndex={showBackToNav ? undefined : -1}
        aria-hidden={!showBackToNav}
        className={`qlp-sticky md:hidden fixed bottom-5 right-4 z-40 w-12 h-12 rounded-full bg-[var(--label)] text-[var(--ink)] shadow-lg shadow-black/40 ring-2 ring-[var(--jug)] flex items-center justify-center active:scale-95 ${showBackToNav ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none'}`}
      >
        <ArrowUp className="w-6 h-6 stroke-[2.5]" aria-hidden="true" />
      </a>

      {/* Botão flutuante no computador (com rastreamento de conversão) */}
      <div className="hidden md:block fixed bottom-6 right-6 z-40">
        <WaLink
          origem="Flutuante desktop"
          text={GENERIC_MESSAGE}
          ariaLabel="Falar no WhatsApp (61) 98348-5671"
          className="p-4 rounded-full"
        >
          <WhatsAppIcon className="w-7 h-7" />
        </WaLink>
      </div>
    </div>
  );
}
