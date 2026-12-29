import React, { useMemo } from 'react';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import { useLocation } from 'wouter';
import { ArrowRight } from 'lucide-react';
import NetworkBackground from '@/components/NetworkBackground';
import { ScrollReveal } from '@/components/ScrollReveal';
import PropertyCard from '@/components/PropertyCard';
import { trpc } from '@/lib/trpc';

const fallbackAuthorProperties = [
  {
    id: 1,
    name: "Edificio de Conservación Teusaquillo",
    propertyType: "edificio" as const,
    transactionType: "venta",
    price: 2800000000,
    location: "Teusaquillo, Bogotá",
    zone: "Teusaquillo",
    neighborhood: "Teusaquillo",
    city: "Bogotá",
    bedrooms: 12,
    bathrooms: 8,
    area: 450,
    parking: 4,
    images: [],
    featured: true
  },
  {
    id: 2,
    name: "Apartamento de Lujo Santa Bárbara",
    propertyType: "apartamento" as const,
    transactionType: "venta",
    price: 1450000000,
    location: "Santa Bárbara, Bogotá",
    zone: "Santa Bárbara",
    neighborhood: "Santa Bárbara",
    city: "Bogotá",
    bedrooms: 3,
    bathrooms: 4,
    area: 185,
    parking: 2,
    images: [],
    featured: true
  },
  {
    id: 3,
    name: "Casa Moderna en Chicó Alto",
    propertyType: "casa" as const,
    transactionType: "venta",
    price: 5200000000,
    location: "Chicó Alto, Bogotá",
    zone: "Chicó Alto",
    neighborhood: "Chicó Alto",
    city: "Bogotá",
    bedrooms: 4,
    bathrooms: 5,
    area: 320,
    parking: 3,
    images: [],
    featured: true
  }
];

function isValidNeighborhoodValue(raw: unknown): boolean {
  const s = String(raw || "").trim();
  if (s.length < 2) return false;
  return !/^(n\/?e|n\/?a|sin\s+definir|no\s+especifica\w*|sin\s+especificar|ninguno|-+)$/i.test(s);
}

export default function Home() {
  const [, navigate] = useLocation();

  const { data: serverProperties } = trpc.properties.list.useQuery({ limit: 24 });

  const authorProperties = useMemo(() => {
    if (serverProperties && serverProperties.length > 0) {
      const scored = [...serverProperties].map((p: any) => {
        const imgs = Array.isArray(p.images)
          ? p.images.filter((u: string) => u && !String(u).includes('photo-1486406146926-c627a92ad1ab'))
          : [];
        const hasValidNeighborhood =
          isValidNeighborhoodValue(p.addressNeighborhood) ||
          isValidNeighborhoodValue(p.neighborhood) ||
          isValidNeighborhoodValue(p.zone) ||
          isValidNeighborhoodValue(p.addressLocality);
        const score = (imgs.length > 0 ? 4 : 0) + (hasValidNeighborhood ? 2 : 0) + (p.featured ? 1 : 0);
        return { prop: p, score, hasValidNeighborhood };
      });
      const validOnly = scored.filter((item) => item.hasValidNeighborhood);
      const pool = validOnly.length >= 3 ? validOnly : scored;
      pool.sort((a, b) => b.score - a.score);
      if (pool.length >= 3) {
        return pool.slice(0, 3).map((item) => item.prop);
      }
      return pool.map((item) => item.prop);
    }
    return fallbackAuthorProperties;
  }, [serverProperties]);

  return (
    <div className="min-h-screen bg-transparent text-foreground selection:bg-primary/30 relative">
      <NetworkBackground />
      <Navbar />

      {/* HERO SECTION */}
      <main id="main-content" className="relative z-10">
      <section className="relative min-h-screen flex items-center justify-center border-b border-white/10 pt-20 bg-transparent">
        <div className="container relative z-10 px-4 md:px-6">
          <div className="max-w-4xl mx-auto text-center">
            <ScrollReveal delay={0.2}>
              <div className="flex flex-col items-center">
                <div className="flex items-center justify-center gap-3 mb-6">
                  <div className="h-px w-8 sm:w-12 bg-primary/40 hidden sm:block shrink-0"></div>
                  <span className="vecy-accent-tag text-center !mb-0">Superportal + CRM + Bolsa Colaborativa</span>
                  <div className="h-px w-8 sm:w-12 bg-primary/40 hidden sm:block shrink-0"></div>
                </div>
                
                <h1 className="flex flex-col items-center mb-6">
                  <span className="font-['Audiowide'] text-white text-6xl sm:text-7xl md:text-8xl lg:text-9xl tracking-[0.16em] uppercase leading-none drop-shadow-[0_4px_30px_rgba(255,255,255,0.2)]">
                    VECY
                  </span>
                  <span className="font-['Audiowide'] text-gradient-gold text-2xl sm:text-3xl md:text-4xl lg:text-5xl tracking-[0.25em] uppercase leading-tight mt-3">
                    BIENES RAÍCES
                  </span>
                </h1>
                
                <p className="vecy-subtitle max-w-2xl mx-auto mb-9 text-base sm:text-xl md:text-2xl leading-relaxed text-zinc-200">
                  Publica o busca inmuebles, deja que JanIA encuentre tu MATCH real, crea tu sitio web con Agente IA y gana en la Bolsa Colaborativa.
                  <span className="text-zinc-400 font-semibold block mt-3 uppercase tracking-[0.22em] text-[11px] sm:text-xs">
                    Tu Red Inmobiliaria Inteligente
                  </span>
                </p>

                <div className="flex justify-center items-center w-full">
                  <button
                    type="button"
                    onClick={() => navigate('/planes')}
                    className="btn-gold px-10 py-4 text-sm sm:text-base tracking-[0.18em] font-black group w-full sm:w-auto cursor-pointer"
                  >
                    EMPIEZA GRATIS YA
                    <ArrowRight className="inline-block ml-2.5 group-hover:translate-x-1.5 transition-transform" />
                  </button>
                </div>

                {/* 3 Cifras Clave perfectamente centradas con regla 60-30-10 */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 sm:gap-4 max-w-3xl mx-auto mt-10 w-full">
                  <div className="flex flex-col items-center justify-center rounded-2xl bg-[#0c0c11]/72 border border-[#d4af37]/30 backdrop-blur-md px-4 py-4 shadow-[0_12px_32px_rgba(0,0,0,0.5)] text-center">
                    <div className="w-8 h-0.5 bg-[#d4af37] mx-auto mb-2.5 rounded-full" />
                    <p className="text-white text-xl sm:text-2xl font-display font-black leading-none tracking-tight whitespace-nowrap">2 Tiendas</p>
                    <p className="text-zinc-300 text-[11px] font-bold uppercase tracking-[0.16em] mt-2">Ofertas y Demandas</p>
                  </div>
                  <div className="flex flex-col items-center justify-center rounded-2xl bg-[#0c0c11]/72 border border-[#d4af37]/30 backdrop-blur-md px-4 py-4 shadow-[0_12px_32px_rgba(0,0,0,0.5)] text-center">
                    <div className="w-8 h-0.5 bg-[#d4af37] mx-auto mb-2.5 rounded-full" />
                    <p className="text-white text-xl sm:text-2xl font-display font-black leading-none tracking-tight whitespace-nowrap">100 %</p>
                    <p className="text-zinc-300 text-[11px] font-bold uppercase tracking-[0.16em] mt-2">Digital y Seguro</p>
                  </div>
                  <div className="flex flex-col items-center justify-center rounded-2xl bg-[#0c0c11]/72 border border-[#d4af37]/30 backdrop-blur-md px-4 py-4 shadow-[0_12px_32px_rgba(0,0,0,0.5)] text-center">
                    <div className="w-8 h-0.5 bg-[#d4af37] mx-auto mb-2.5 rounded-full" />
                    <p className="text-white text-xl sm:text-2xl font-display font-black leading-none tracking-tight whitespace-nowrap">40/10/10/40</p>
                    <p className="text-zinc-300 text-[11px] font-bold uppercase tracking-[0.16em] mt-2">Bolsa Colaborativa</p>
                  </div>
                </div>

                {/* Scroll Indicator en el flujo normal para evitar cualquier colisión visual */}
                <div 
                  onClick={() => {
                    window.scrollTo({ top: window.innerHeight, behavior: 'smooth' });
                  }}
                  className="mt-10 flex flex-col items-center gap-3 opacity-40 hover:opacity-100 transition-opacity cursor-pointer pb-4"
                >
                  <span className="text-[10px] font-bold uppercase tracking-[0.5em] text-white">Explorar</span>
                  <div className="w-px h-8 bg-gradient-to-b from-primary to-transparent"></div>
                </div>
              </div>
            </ScrollReveal>
          </div>
        </div>
      </section>

      {/* CÓMO FUNCIONAN EL MATCH Y LA BOLSA COLABORATIVA (LIMPIO, SOBRIO Y SIN SATURACIÓN) */}
      <section className="py-20 bg-black/20 relative z-10 border-b border-white/10">
        <div className="container px-4 md:px-6 max-w-6xl mx-auto">
          <ScrollReveal>
            <div className="text-center max-w-2xl mx-auto mb-12">
              <p className="vecy-accent-tag mb-3">Claro y Sin Enredos</p>
              <h2 className="vecy-title-section">
                ¿CÓMO FUNCIONA <span className="text-gradient-gold">VECY</span>?
              </h2>
            </div>
          </ScrollReveal>

          <div className="grid md:grid-cols-2 gap-6">
            <ScrollReveal delay={0.05} direction="up">
              <article className="h-full rounded-2xl border border-[#d4af37]/30 bg-[#0b0b10]/72 backdrop-blur-md p-6 sm:p-8 flex flex-col justify-between gap-5 shadow-[0_16px_42px_rgba(0,0,0,0.55)]">
                <div className="space-y-3">
                  <span className="text-[11px] font-black uppercase tracking-[0.22em] text-[#f5d77f]">
                    1 · Cruce Inteligente con JanIA
                  </span>
                  <h3 className="text-xl sm:text-2xl font-black text-white">
                    ¿Qué es el MATCH con JanIA?
                  </h3>
                  <p className="text-sm text-zinc-300 leading-relaxed">
                    VECY tiene dos tiendas públicas: <strong className="text-white">Ofertas</strong> (inmuebles en venta, ventapermuta o arriendo) y <strong className="text-white">Demandas</strong> (compradores, arrendatarios e inversionistas). Cuando publicas una, <strong className="text-[#fcf6ba]">JanIA encuentra en segundos la contraparte real</strong> que coincide en zona, presupuesto, área y tipo de negocio.
                  </p>
                </div>

                <details className="rounded-xl border border-[#d4af37]/25 bg-black/35 px-4 py-3 text-xs text-zinc-300">
                  <summary className="cursor-pointer font-bold text-[#fcf6ba] select-none">
                    ¿Cómo se usa paso a paso y quiénes participan?
                  </summary>
                  <ul className="mt-3 space-y-2 border-t border-white/10 pt-3 leading-relaxed list-disc pl-4">
                    <li><strong className="text-white">Para todos:</strong> agentes, inmobiliarias, propietarios directos, compradores e inversionistas.</li>
                    <li><strong className="text-white">Paso 1:</strong> Publicas tu inmueble (o pegas el enlace de otro portal) o tu requerimiento en las tiendas o por WhatsApp con JanIA.</li>
                    <li><strong className="text-white">Paso 2:</strong> JanIA analiza datos reales y te avisa cuando aparece una coincidencia calificada.</li>
                    <li><strong className="text-white">Paso 3:</strong> Coordinan visita segura con Vecy Agenda Pro y cierran el negocio con respaldo legal.</li>
                  </ul>
                </details>
              </article>
            </ScrollReveal>

            <ScrollReveal delay={0.12} direction="up">
              <article className="h-full rounded-2xl border border-[#d4af37]/30 bg-[#0b0b10]/72 backdrop-blur-md p-6 sm:p-8 flex flex-col justify-between gap-5 shadow-[0_16px_42px_rgba(0,0,0,0.55)]">
                <div className="space-y-3">
                  <span className="text-[11px] font-black uppercase tracking-[0.22em] text-[#f5d77f]">
                    2 · Ganancias Abiertas 10 % + 40 %
                  </span>
                  <h3 className="text-xl sm:text-2xl font-black text-white">
                    ¿Qué es la Bolsa Colaborativa?
                  </h3>
                  <p className="text-sm text-zinc-300 leading-relaxed">
                    Cualquier agente externo o persona que quiera generar ingresos puede elegir inmuebles de VECY y difundirlos en sus redes con ficha limpia. Ganas en <strong className="text-[#fcf6ba]">dos modalidades sumatorias</strong>: <strong className="text-white">10 %</strong> de la comisión por difusión según tus puntos, más <strong className="text-white">+40 % adicional</strong> si además traes al comprador o arrendatario final.
                  </p>
                </div>

                <details className="rounded-xl border border-[#d4af37]/25 bg-black/35 px-4 py-3 text-xs text-zinc-300">
                  <summary className="cursor-pointer font-bold text-[#fcf6ba] select-none">
                    ¿Con qué se come? Ejemplo real con cifras en pesos
                  </summary>
                  <div className="mt-3 space-y-2 border-t border-white/10 pt-3 leading-relaxed">
                    <p>
                      Supón una venta de <strong className="text-white">$500.000.000</strong> con comisión general del <strong className="text-white">3 % ($15.000.000)</strong> (o un canon mensual completo en arriendo):
                    </p>
                    <ul className="space-y-1.5 list-disc pl-4">
                      <li><strong className="text-[#f5d77f]">10 % Bolsa de Difusores ($1.500.000):</strong> se reparte según la puntuación real de quienes compartieron el inmueble en redes.</li>
                      <li><strong className="text-[#f5d77f]">+40 % Punta Colocadora ($6.000.000):</strong> si además tú conseguiste al comprador, te llevas ambos premios sumados.</li>
                    </ul>
                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={() => navigate('/bolsa')}
                        className="text-[#fcf6ba] hover:text-white font-bold underline underline-offset-4 cursor-pointer"
                      >
                        Entrar a la Bolsa Colaborativa →
                      </button>
                    </div>
                  </div>
                </details>
              </article>
            </ScrollReveal>
          </div>
        </div>
      </section>

      {/* INMUEBLES DESTACADOS — CON EL MISMO ESTILO EXACTO DE LA TIENDA DE OFERTAS */}
      <section className="py-24 bg-transparent relative z-10">
        <div className="container px-4 md:px-6">
          <ScrollReveal>
            <div className="flex flex-col md:flex-row md:items-end justify-between mb-16 gap-6">
              <div>
                <p className="vecy-accent-tag mb-4">Oportunidades Seleccionadas</p>
                <h2 className="vecy-title-section text-left">INMUEBLES <span className="text-gradient-gold">DESTACADOS</span></h2>
              </div>
              <button 
                onClick={() => navigate('/ofertas')}
                className="text-[12px] font-black text-white hover:text-primary transition-colors flex items-center gap-2 group tracking-[0.2em] cursor-pointer"
              >
                VER TODAS LAS PROPIEDADES <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </button>
            </div>
          </ScrollReveal>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
            {authorProperties.map((prop: any, index: number) => {
              const images = prop.images as string[] | null;
              const area = prop.areaTotal ? Number(prop.areaTotal) : (prop.area || 0);
              const piso = prop.floorDetail || prop.amenities?.pisoEdificio || undefined;

              return (
                <ScrollReveal key={prop.id} delay={index * 0.1} direction="up">
                  <PropertyCard
                    id={prop.id}
                    name={prop.name}
                    propertyType={prop.propertyType as any}
                    transactionType={prop.transactionType || 'venta'}
                    price={Number(prop.price)}
                    location={prop.location || ''}
                    zone={prop.zone}
                    neighborhood={prop.addressNeighborhood || prop.neighborhood}
                    locality={prop.addressLocality}
                    city={prop.addressCity || prop.city || 'Bogotá'}
                    bedrooms={prop.bedrooms || 0}
                    bathrooms={prop.bathrooms || 0}
                    area={area}
                    parking={prop.garages || prop.parking || 0}
                    piso={piso}
                    yearBuilt={prop.yearBuilt}
                    image={images?.[0] || prop.image || ''}
                    gallery={images || (prop.image ? [prop.image] : [])}
                    featured={prop.featured || false}
                  />
                </ScrollReveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* SECCIÓN DE IMPACTO: EVOLUCIÓN INEVITABLE */}
      <section className="py-24 bg-transparent relative z-10 border-t border-white/10">
        <div className="container relative z-10 text-center max-w-4xl mx-auto rounded-3xl bg-[#0b0b10]/72 backdrop-blur-md border border-[#d4af37]/30 px-6 py-14 shadow-[0_16px_42px_rgba(0,0,0,0.55)]">
          <ScrollReveal direction="none">
            <h2 className="vecy-title-hero">
              LA <span className="text-gradient-gold uppercase">EVOLUCIÓN INEVITABLE</span> INMOBILIARIA
            </h2>
            <div className="line-electric w-48 mx-auto mb-10"></div>
            <p className="vecy-subtitle max-w-3xl mx-auto text-xl">
              Estamos extinguiendo los procesos obsoletos de los dinosaurios del sector.
              Velocidad, transparencia y tecnología de punta.
            </p>
            <button
              type="button"
              title="NUESTRA HISTORIA"
              onClick={() => navigate('/historia')}
              className="btn-gold px-12 py-5 text-lg tracking-widest uppercase shadow-[0_0_30px_rgba(191,149,63,0.2)] cursor-pointer"
            >
              CONOCER NUESTRA HISTORIA
            </button>
          </ScrollReveal>
        </div>
      </section>
      </main>

      <Footer />
    </div>
  );
}
