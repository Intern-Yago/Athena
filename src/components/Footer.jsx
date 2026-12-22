import React, { useMemo, useState } from 'react';
import { PhoneCall, Mail, MapPin, Instagram, ExternalLink, ArrowUp, Youtube } from 'lucide-react';
import { trackMetaEvent } from '../utils/metaPixel';
import { openCookiePreferences } from '../utils/cookieConsent';
import AppLink from './AppLink';
import { isProductPublished } from '../utils/imageUrl';

export default function Footer({ setActiveTab, currentUser, categories = [], brands = [], products = [] }) {
  // Todas as categorias e marcas com produto publicado, como links visíveis (os buscadores chegam a todas
  // a partir de qualquer página; o mega menu do cabeçalho só monta ao abrir)
  const [showAllCategories, setShowAllCategories] = useState(false);
  const { footerCategories, footerBrands } = useMemo(() => {
    const published = (products || []).filter(isProductPublished);
    const catIds = new Set(published.map((p) => p.categoryId));
    const brandIds = new Set(published.map((p) => p.brandId));
    const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pt-BR');
    return {
      footerCategories: (categories || []).filter((c) => catIds.has(c.id)).sort(byName),
      footerBrands: (brands || []).filter((b) => !b?.isHidden && brandIds.has(b.id)).sort(byName)
    };
  }, [categories, brands, products]);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const formattedPhone = "(61) 98348-5671";
  const whatsappUrl = "https://wa.me/5561983485671?text=Ol%C3%A1%21+Vim+pelo+site+da+Athena+Solu%C3%A7%C3%B5es+Automotivas+e+gostaria+de+informa%C3%A7%C3%B5es.";
  const instagramUrl = "https://www.instagram.com/athena.solucoes.automotivas/";
  const youtubeUrl = "https://www.youtube.com/@AthenaConsultoriaAutomotiva";

  const mapsUrl = "https://www.google.com/maps/place/Sh+Arniqueiras%2FCol%C3%B4nia+Agr%C3%ADcola+Vereda+da+Cruz+Chac+517+-+Col.+Agr%C3%ADcola+Vereda+da+Cruz+-+St.+Hab.+Arniqueira,+Bras%C3%ADlia+-+DF/@-15.8485476,-48.0273207,18z/data=!3m1!4b1!4m6!3m5!1s0x935a3276830b9d97:0x8d02e1421cc9ab49!8m2!3d-15.8485502!4d-48.0260306!16s%2Fg%2F11c5jw91kp?entry=ttu";

  return (
    <footer className="bg-slate-900 text-slate-300 pt-12 pb-8 border-t border-slate-800 mt-auto">
      <div className="container-custom space-y-10">
        
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
          
          {/* Col 1: Brand Info */}
          <div className="space-y-4 md:col-span-1">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl border border-slate-700 overflow-hidden bg-slate-900 p-0.5 shadow-md">
                <img 
                  src="/athena-consultoria-logo-df.jpg" 
                  alt="Athena Soluções Automotivas Logo" 
                  width="44"
                  height="44"
                  className="w-full h-full object-contain"
                />
              </div>
              <div>
                <span className="font-display font-extrabold text-lg text-white block leading-tight">
                  ATHENA
                </span>
                <span className="text-[10px] font-bold text-amber-400 tracking-wider uppercase">
                  Soluções Automotivas
                </span>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-slate-400">
              Especialistas em equipamentos automotivos de alta tecnologia. Elevadores, scanners de diagnóstico com IA, alinhadores 3D e soluções completas para auto centers.
            </p>

            <div className="pt-1 flex flex-col gap-2">
              <a
                href={instagramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs font-semibold text-amber-400 hover:text-amber-300 hover:border-amber-500 transition-all w-fit"
              >
                <Instagram className="w-3.5 h-3.5 text-pink-400" />
                <span>@athena.solucoes.automotivas</span>
                <ExternalLink className="w-3 h-3 text-slate-400" />
              </a>

              <a
                href={youtubeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-300 hover:text-red-400 hover:border-red-500/50 transition-all w-fit"
              >
                <Youtube className="w-3.5 h-3.5 text-red-500" />
                <span>@AthenaConsultoriaAutomotiva</span>
                <ExternalLink className="w-3 h-3 text-slate-400" />
              </a>
            </div>
          </div>

          {/* Col 2: Navigation Links */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold text-white uppercase tracking-wider">Navegação</h4>
            <ul className="space-y-2 text-xs">
              <li>
                <AppLink to="catalog" href="/" onNavigate={setActiveTab} onClick={scrollToTop} className="hover:text-amber-400 transition-colors cursor-pointer">
                  Catálogo de Equipamentos
                </AppLink>
              </li>
              <li>
                <AppLink to="categories" href="/categorias" onNavigate={setActiveTab} onClick={scrollToTop} className="hover:text-amber-400 transition-colors cursor-pointer">
                  Categorias de Produtos
                </AppLink>
              </li>
              <li>
                <AppLink to="brands" href="/marcas" onNavigate={setActiveTab} onClick={scrollToTop} className="hover:text-amber-400 transition-colors cursor-pointer">
                  Marcas Parceiras
                </AppLink>
              </li>
              <li>
                <AppLink to="about" href="/sobre" onNavigate={setActiveTab} onClick={scrollToTop} className="hover:text-amber-400 transition-colors cursor-pointer">
                  Sobre a Empresa
                </AppLink>
              </li>
              <li>
                <AppLink to="blog" onNavigate={setActiveTab} onClick={scrollToTop} className="hover:text-amber-400 transition-colors cursor-pointer">
                  Blog & Artigos Técnicos
                </AppLink>
              </li>
              <li>
                <button onClick={() => { setActiveTab('faq'); scrollToTop(); }} className="hover:text-amber-400 transition-colors cursor-pointer flex items-center gap-1.5 text-amber-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
                  <span>Perguntas Frequentes (FAQ)</span>
                </button>
              </li>
              <li>
                <button onClick={() => { setActiveTab('assistencia-tecnica'); scrollToTop(); }} className="hover:text-amber-400 transition-colors cursor-pointer flex items-center gap-1.5 text-emerald-300 font-semibold">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                  <span>Assistência Técnica & Manutenção (DF)</span>
                </button>
              </li>
              <li>
                <button onClick={() => { setActiveTab(currentUser ? 'minha-conta' : 'login'); scrollToTop(); }} className="text-amber-400 hover:text-amber-300 font-bold transition-colors cursor-pointer flex items-center gap-1">
                  <span>Minha Conta & Pedidos</span>
                </button>
              </li>
            </ul>
          </div>

          {/* Col 3: Equipamentos Principais */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold text-white uppercase tracking-wider">Equipamentos</h4>
            <ul className="space-y-2 text-xs text-slate-400">
              <li>Elevadores 2 e 4 Colunas</li>
              <li>Elevadores Tesoura Pantográficos</li>
              <li>Scanners de Diagnóstico Multimarca</li>
              <li>Alinhadores 3D Computadorizados</li>
              <li>Desmontadoras e Balanceadoras</li>
            </ul>
          </div>

          {/* Col 4: Contact & Support */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold text-white uppercase tracking-wider">Atendimento & Sede</h4>
            <div className="space-y-2.5 text-xs text-slate-300">
              
              {/* WhatsApp Clicável */}
              <div className="flex items-center gap-2">
                <PhoneCall className="w-4 h-4 text-emerald-400 shrink-0" />
                <a 
                  href={whatsappUrl} 
                  target="_blank" 
                  rel="noopener noreferrer" 
                  data-wa-origin="Rodapé do Site"
                  onClick={() => trackMetaEvent('Contact', {
                    content_name: 'WhatsApp Rodapé do Site',
                    origem_clique: 'Rodapé do Site'
                  })}
                  className="hover:underline text-emerald-400 hover:text-emerald-300 font-bold inline-flex items-center gap-1"
                >
                  <span>WhatsApp: {formattedPhone}</span>
                  <ExternalLink className="w-3 h-3 opacity-70" />
                </a>
              </div>

              {/* Instagram abaixo do WhatsApp */}
              <div className="flex items-center gap-2">
                <Instagram className="w-4 h-4 text-pink-400 shrink-0" />
                <a 
                  href={instagramUrl} 
                  target="_blank" 
                  rel="noopener noreferrer" 
                  className="hover:underline text-slate-300 hover:text-pink-400 font-medium inline-flex items-center gap-1"
                >
                  <span>Instagram: @athena.solucoes.automotivas</span>
                  <ExternalLink className="w-3 h-3 opacity-70" />
                </a>
              </div>

              {/* YouTube abaixo do Instagram */}
              <div className="flex items-center gap-2">
                <Youtube className="w-4 h-4 text-red-500 shrink-0" />
                <a 
                  href={youtubeUrl} 
                  target="_blank" 
                  rel="noopener noreferrer" 
                  className="hover:underline text-slate-300 hover:text-red-400 font-medium inline-flex items-center gap-1"
                >
                  <span>YouTube: @AthenaConsultoriaAutomotiva</span>
                  <ExternalLink className="w-3 h-3 opacity-70" />
                </a>
              </div>

              {/* E-mail Oficial */}
              <div className="flex items-center gap-2">
                <Mail className="w-4 h-4 text-amber-400 shrink-0" />
                <a 
                  href="mailto:contato@athenaconsultoria.com.br" 
                  className="hover:underline text-slate-300 hover:text-amber-400 font-medium"
                >
                  contato@athenaconsultoria.com.br
                </a>
              </div>

              {/* Endereço com Link do Google Maps */}
              <div className="flex items-start gap-2 pt-2 border-t border-slate-800">
                <MapPin className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <a 
                    href={mapsUrl} 
                    target="_blank" 
                    rel="noopener noreferrer" 
                    className="hover:underline text-slate-300 hover:text-sky-300 block leading-tight font-medium"
                    title="Abrir no Google Maps"
                  >
                    <span>ST SHA Conjunto 6 Chácara, nº 517, Loja 05</span>
                    <span className="block text-[11px] text-slate-400">Arniqueira, Brasília – DF, CEP 71996-413</span>
                  </a>
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-400 pt-0.5">
                    Atendimento & Logística para todo o Brasil
                  </span>
                </div>
              </div>

            </div>
          </div>

        </div>

        {/* Todas as marcas e categorias (links visíveis, compactos) */}
        {(footerBrands.length > 0 || footerCategories.length > 0) && (
          <nav aria-label="Marcas e categorias" className="pt-6 border-t border-slate-800 space-y-4">
            {footerBrands.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-bold text-white uppercase tracking-wider">Marcas</h4>
                <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-slate-400">
                  {footerBrands.map((b) => (
                    <li key={b.id}>
                      <AppLink to={`marca/${b.slug || b.id}`} onNavigate={setActiveTab} onClick={scrollToTop} className="hover:text-amber-400 transition-colors">
                        {b.name}
                      </AppLink>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {footerCategories.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <h4 className="text-xs font-bold text-white uppercase tracking-wider">Categorias</h4>
                  {/* No celular a lista começa recolhida (os links continuam no HTML) */}
                  <button
                    type="button"
                    onClick={() => setShowAllCategories((v) => !v)}
                    aria-expanded={showAllCategories}
                    aria-controls="rodape-categorias"
                    className="sm:hidden text-[11px] font-bold text-amber-400 hover:text-amber-300"
                  >
                    {showAllCategories ? 'Recolher' : `Ver as ${footerCategories.length} categorias`}
                  </button>
                </div>
                <ul id="rodape-categorias" className={`${showAllCategories ? 'block' : 'hidden'} sm:block columns-2 sm:columns-3 lg:columns-5 gap-x-6 text-[11px] text-slate-400`}>
                  {footerCategories.map((c) => (
                    <li key={c.id} className="break-inside-avoid py-0.5">
                      <AppLink to={`categoria/${c.slug || c.id}`} onNavigate={setActiveTab} onClick={scrollToTop} className="hover:text-amber-400 transition-colors">
                        {c.name}
                      </AppLink>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </nav>
        )}

        {/* Bottom Bar: Direitos, Termos & LGPD */}
        <div className="pt-6 border-t border-slate-800 flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-slate-400">
          <div className="flex flex-wrap items-center justify-center md:justify-start gap-x-3 gap-y-2 text-[11px]">
            <p>© {new Date().getFullYear()} Athena Soluções Automotivas. Todos os direitos reservados.</p>
            <span className="hidden sm:inline text-slate-600">•</span>
            <button
              onClick={() => { setActiveTab('termos-de-uso'); scrollToTop(); }}
              className="hover:text-amber-400 transition-colors cursor-pointer"
            >
              Termos de Uso
            </button>
            <span className="text-slate-600">•</span>
            <button
              onClick={() => { setActiveTab('politica-de-privacidade'); scrollToTop(); }}
              className="hover:text-amber-400 transition-colors cursor-pointer"
            >
              Privacidade (LGPD)
            </button>
            <span className="text-slate-600">•</span>
            <button
              onClick={() => { setActiveTab('politica-de-cookies'); scrollToTop(); }}
              className="hover:text-amber-400 transition-colors cursor-pointer"
            >
              Cookies
            </button>
            <span className="text-slate-600">•</span>
            <button
              type="button"
              onClick={openCookiePreferences}
              className="hover:text-amber-400 transition-colors cursor-pointer"
            >
              Preferências de cookies
            </button>
          </div>
          
          <button 
            onClick={scrollToTop}
            className="p-2 px-3 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 hover:text-amber-400 hover:border-amber-500 transition-all flex items-center justify-center gap-1 text-[11px] cursor-pointer shrink-0"
          >
            <span>Voltar ao Topo</span>
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
        </div>

      </div>
    </footer>
  );
}
