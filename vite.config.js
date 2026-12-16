import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import fs from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = fileURLToPath(new URL('.', import.meta.url))

// LP /quimicos-df (quimicos-df.html): página própria e leve.
// - Copia os blocos de rastreamento do index.html (marcados com athena:...:start/end),
//   para GTM, Google Ads, GA4, Meta, TikTok e Clarity serem sempre os mesmos do site.
// - Gera título, descrição, Open Graph e JSON-LD a partir de src/pages/quimicosLpData.js.
function athenaQuimicosLp() {
  const between = (html, name) => {
    const m = html.match(new RegExp(`<!-- athena:${name}:start[^>]*-->([\\s\\S]*?)<!-- athena:${name}:end -->`))
    if (!m) throw new Error(`[quimicos-df] bloco "${name}" não encontrado no index.html`)
    return m[1].trim()
  }
  const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

  const buildSeoHead = (d) => {
    const url = `${d.SITE_URL}${d.LP_PATH}`
    const ogImage = `${d.SITE_URL}${d.LP_OG_IMAGE}`
    const store = `${d.SITE_URL}/#store`
    const offerBase = {
      priceCurrency: 'BRL',
      availability: 'https://schema.org/InStock',
      itemCondition: 'https://schema.org/NewCondition',
      url,
      seller: { '@id': store }
    }
    const products = d.LP_PRODUCTS.map((p, i) => {
      const slug = p.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')
      const prices = p.sizes.map(([, v]) => v)
      const offers = p.sizes.length === 1
        ? { '@type': 'Offer', price: prices[0].toFixed(2), ...offerBase }
        : {
            '@type': 'AggregateOffer',
            lowPrice: Math.min(...prices).toFixed(2),
            highPrice: Math.max(...prices).toFixed(2),
            offerCount: p.sizes.length,
            ...offerBase
          }
      return {
        '@type': 'ListItem',
        position: i + 1,
        item: {
          '@type': 'Product',
          '@id': `${url}#${slug}`,
          name: p.name,
          description: `${p.type}. ${p.use} Tamanhos: ${p.sizes.map(([s]) => s).join(', ')}.`,
          image: `${d.SITE_URL}${p.img}-lg.webp`,
          category: 'Química automotiva',
          brand: { '@type': 'Brand', name: d.BRAND_OF(p) },
          offers
        }
      }
    })
    const graph = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'AutoPartsStore',
          '@id': store,
          name: 'Athena Soluções Automotivas',
          url: `${d.SITE_URL}/`,
          logo: `${d.SITE_URL}/athena-consultoria-logo-df.jpg`,
          image: ogImage,
          telephone: '+55-61-98348-5671',
          address: {
            '@type': 'PostalAddress',
            streetAddress: 'ST SHA Conjunto 6 Chácara 517, Loja 05 - Colônia Agrícola Vereda da Cruz',
            addressLocality: 'Arniqueira, Brasília',
            addressRegion: 'DF',
            postalCode: '71996-413',
            addressCountry: 'BR'
          },
          geo: { '@type': 'GeoCoordinates', latitude: -15.8485502, longitude: -48.0260306 },
          hasMap: d.MAP_LINK,
          areaServed: [
            { '@type': 'AdministrativeArea', name: 'Distrito Federal' },
            { '@type': 'Place', name: 'Entorno do Distrito Federal' }
          ],
          openingHoursSpecification: [{
            '@type': 'OpeningHoursSpecification',
            dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'],
            opens: '08:00',
            closes: '18:00'
          }]
        },
        {
          '@type': 'WebSite',
          '@id': `${d.SITE_URL}/#website`,
          url: `${d.SITE_URL}/`,
          name: 'Athena Soluções Automotivas',
          inLanguage: 'pt-BR',
          publisher: { '@id': store }
        },
        {
          '@type': 'WebPage',
          '@id': `${url}#webpage`,
          url,
          name: d.LP_TITLE,
          description: d.LP_DESCRIPTION,
          inLanguage: 'pt-BR',
          isPartOf: { '@id': `${d.SITE_URL}/#website` },
          about: { '@id': store },
          primaryImageOfPage: { '@type': 'ImageObject', url: ogImage, width: 1200, height: 630 },
          breadcrumb: { '@id': `${url}#breadcrumb` },
          mainEntity: { '@id': `${url}#produtos` }
        },
        {
          '@type': 'BreadcrumbList',
          '@id': `${url}#breadcrumb`,
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Início', item: `${d.SITE_URL}/` },
            { '@type': 'ListItem', position: 2, name: 'Químicos automotivos SGT no DF', item: url }
          ]
        },
        {
          '@type': 'ItemList',
          '@id': `${url}#produtos`,
          name: 'Químicos automotivos SGT à pronta-entrega no DF',
          numberOfItems: products.length,
          itemListElement: products
        },
        {
          '@type': 'FAQPage',
          '@id': `${url}#faq`,
          mainEntity: d.FAQ_TEXT.map((f) => ({
            '@type': 'Question',
            name: f.q,
            acceptedAnswer: { '@type': 'Answer', text: f.a }
          }))
        }
      ]
    }
    const json = JSON.stringify(graph).replace(/</g, '\\u003c')
    return [
      `<title>${esc(d.LP_TITLE)}</title>`,
      `<meta name="description" content="${esc(d.LP_DESCRIPTION)}" />`,
      '<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />',
      `<link rel="canonical" href="${url}" />`,
      '<meta property="og:type" content="website" />',
      '<meta property="og:site_name" content="Athena Soluções Automotivas" />',
      '<meta property="og:locale" content="pt_BR" />',
      `<meta property="og:title" content="${esc(d.LP_TITLE)}" />`,
      `<meta property="og:description" content="${esc(d.LP_DESCRIPTION)}" />`,
      `<meta property="og:url" content="${url}" />`,
      `<meta property="og:image" content="${ogImage}" />`,
      '<meta property="og:image:width" content="1200" />',
      '<meta property="og:image:height" content="630" />',
      '<meta property="og:image:alt" content="Galões e frascos de químicos SGT à pronta-entrega no DF" />',
      '<meta name="twitter:card" content="summary_large_image" />',
      `<meta name="twitter:title" content="${esc(d.LP_TITLE)}" />`,
      `<meta name="twitter:description" content="${esc(d.LP_DESCRIPTION)}" />`,
      `<meta name="twitter:image" content="${ogImage}" />`,
      `<script type="application/ld+json">${json}</script>`
    ].join('\n    ')
  }

  return {
    name: 'athena-quimicos-lp',
    transformIndexHtml: {
      order: 'pre',
      async handler(html, ctx) {
        if (!ctx.filename.endsWith('quimicos-df.html')) return html
        const index = fs.readFileSync(`${ROOT}index.html`, 'utf8')
        const data = await import(`${pathToFileURL(`${ROOT}src/pages/quimicosLpData.js`).href}?t=${Date.now()}`)
        return html
          .replace('<!-- @tracking-head -->', between(index, 'tracking-head'))
          .replace('<!-- @tracking-deferred -->', between(index, 'tracking-deferred'))
          .replace('<!-- @tracking-body -->', between(index, 'tracking-body'))
          .replace('<!-- @seo-head -->', buildSeoHead(data))
      }
    }
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    tailwindcss(),
    react(),
    athenaQuimicosLp()
  ],
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      input: {
        main: `${ROOT}index.html`,
        quimicosDf: `${ROOT}quimicos-df.html`
      },
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            // lucide fica com quem usa cada ícone (a LP não baixa todos os ícones do site)
            if (id.includes('lucide-react')) return undefined;
            if (id.includes('@tiptap') || id.includes('prosemirror')) return 'vendor-tiptap';
            // React separado do resto: a LP /quimicos-df só baixa o React
            if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'vendor-react';
            return 'vendor-misc';
          }
        }
      }
    }
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    open: false,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3001',
        changeOrigin: true
      }
    }
  }
})
