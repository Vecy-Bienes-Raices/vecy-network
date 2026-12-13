import React, { useState } from 'react';
import { useLocation } from 'wouter';
import { toast } from 'sonner';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import NetworkBackground from '@/components/NetworkBackground';
import { ScrollReveal } from '@/components/ScrollReveal';
import { JANIA_AVATAR_URL } from '@/const';
import {
  VECY_CORPORATE_EMAILS,
  VECY_SOCIAL_NETWORKS,
} from '@/../../shared/const';
import {
  Mail,
  Phone,
  MapPin,
  Send,
  MessageSquare,
  Sparkles,
  CalendarCheck,
  Building2,
  ClipboardList,
  Compass,
  Scale,
  Copy,
  Check,
  ArrowRight,
  Star,
} from 'lucide-react';

interface QuickRouteCard {
  title: string;
  description: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface FaqItem {
  question: string;
  answer: string;
  janiaPrompt: string;
}

const QUICK_ROUTES: QuickRouteCard[] = [
  {
    title: 'Explorar Ofertas',
    description: 'Busca propiedades verificadas por ciudad, barrio o tipo.',
    href: '/ofertas',
    icon: Building2,
  },
  {
    title: 'Publicar Demanda',
    description: 'Dinos qué buscas y nuestra IA encuentra coincidencias.',
    href: '/demandas',
    icon: ClipboardList,
  },
  {
    title: 'Vecy Agenda Pro',
    description: 'Reserva visitas seguras con validación instantánea.',
    href: '/agenda',
    icon: CalendarCheck,
  },
  {
    title: 'Servicios e IA',
    description: 'Descubre avalúos, fichas de marca y red colaborativa.',
    href: '/services',
    icon: Compass,
  },
];

const FAQ_ITEMS: FaqItem[] = [
  {
    question: '¿Cómo me ayuda JanIA si me siento perdido en el portal?',
    answer:
      'JanIA es tu asistente inmobiliaria 24/7. En cualquier momento puedes abrir su chat y decirle qué necesitas (por ejemplo: buscar un apartamento, publicar una propiedad o entender un servicio). Te responderá con pasos cortos, claros y el enlace exacto al módulo que buscas.',
    janiaPrompt: 'Hola JanIA, necesito orientación para navegar en el portal.',
  },
  {
    question: '¿Cómo busco un inmueble o publico una propiedad o demanda?',
    answer:
      'Para ver propiedades disponibles entra a Ofertas (/ofertas). Si buscas un inmueble específico, regístralo en Demandas (/demandas). Si eres asesor o propietario y quieres publicar o gestionar tus fichas, ingresa desde el panel de Agentes (/agent-dashboard).',
    janiaPrompt: 'Quiero saber cómo publicar o buscar un inmueble en VECY.',
  },
  {
    question: '¿Cómo funciona el modelo de comisiones 80/20 y 40/20/40?',
    answer:
      'Durante los primeros 5 días calendario tras publicar, si cierras directamente conservas el 100% de tu comisión ($0 COP). Desde el día 6, en cierre directo con nuestra infraestructura conservas el 80% y el 20% fortalece la bolsa colaborativa y el soporte. En cierres compartidos con colega colocador opera el esquema 40% captador / 20% bolsa y plataforma / 40% colocador.',
    janiaPrompt: 'Explícame de forma sencilla el modelo de comisiones 80/20 y 40/20/40.',
  },
  {
    question: '¿Cómo agendo una visita segura en Vecy Agenda Pro?',
    answer:
      'Desde la ficha de cualquier inmueble o entrando a /agenda puedes solicitar día y hora. El sistema verifica automáticamente la identidad de las partes y genera el acta digital con respaldo jurídico bajo la Ley 527 de 1999.',
    janiaPrompt: '¿Cómo agendo una visita paso a paso en Vecy Agenda Pro?',
  },
  {
    question: '¿Puedo compartir fichas sin marca o con mi propia marca?',
    answer:
      'Sí. Cada propiedad ofrece dos modos claros en Compartir Ficha: Sin Marca (Blanca), 100% neutra sin datos de VECY para compartir con tranquilidad, y Con Mi Marca, donde se muestra tu logo o foto, el nombre de tu empresa, tu color y tus datos de contacto.',
    janiaPrompt: '¿Cómo comparto una ficha Sin Marca o Con Mi Marca?',
  },
  {
    question: '¿A qué correo escribo según mi solicitud (Comercial vs. Prejurídica)?',
    answer:
      'Para atención comercial, fichas, soporte general y alianzas escribe a contacto@vecygroup.com. Para notificaciones legales, contratos, términos y solicitudes de Hábeas Data (Ley 1581 de 2012) escribe directamente a prejuridica@vecygroup.com.',
    janiaPrompt: '¿Qué canales de correo y WhatsApp oficiales tiene VECY?',
  },
];

type ContactArea = 'comercial' | 'prejuridica';

export default function Contact() {
  const [, navigate] = useLocation();
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [area, setArea] = useState<ContactArea>('comercial');
  const [message, setMessage] = useState('');
  const [submittedNotice, setSubmittedNotice] = useState<string | null>(null);

  const handleCopyEmail = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedEmail(value);
      toast.success(`Correo copiado: ${value}`);
      window.setTimeout(() => setCopiedEmail(null), 2200);
    } catch {
      toast.info(`Correo oficial: ${value}`);
    }
  };

  const targetEmail =
    area === 'prejuridica'
      ? VECY_CORPORATE_EMAILS.prejuridica
      : VECY_CORPORATE_EMAILS.contact;

  const buildStructuredMessage = () => {
    const cleanName = name.trim() || 'Visitante VECY';
    const cleanEmail = email.trim();
    const cleanMsg =
      message.trim() ||
      'Quisiera recibir asesoría clara sobre VECY Bienes Raíces.';
    const areaLabel =
      area === 'prejuridica'
        ? 'Área Prejurídica y Hábeas Data'
        : 'Área Comercial y Soporte';

    return [
      `Hola equipo VECY Bienes Raíces (${areaLabel}):`,
      `Nombre: ${cleanName}`,
      cleanEmail ? `Correo de respuesta: ${cleanEmail}` : null,
      `Consulta: ${cleanMsg}`,
    ]
      .filter(Boolean)
      .join('\n');
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !message.trim()) {
      toast.error('Por favor escribe tu nombre y cuéntanos brevemente en qué podemos ayudarte.');
      return;
    }

    const composed = buildStructuredMessage();
    const waUrl = `${VECY_SOCIAL_NETWORKS.whatsappBrokerComercial}?text=${encodeURIComponent(composed)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
    setSubmittedNotice(
      `Preparamos tu mensaje para atención directa por WhatsApp oficial o si prefieres puedes enviarlo por correo a ${targetEmail}.`
    );
    toast.success('Abriendo WhatsApp Oficial con tu consulta lista.');
  };

  const handleOpenMailto = () => {
    if (!name.trim() || !message.trim()) {
      toast.error('Completa tu nombre y mensaje antes de abrir el correo.');
      return;
    }
    const subject =
      area === 'prejuridica'
        ? `Solicitud Prejurídica / Hábeas Data — ${name.trim()}`
        : `Consulta Comercial VECY — ${name.trim()}`;
    const mailUrl = `mailto:${targetEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(buildStructuredMessage())}`;
    window.location.href = mailUrl;
    setSubmittedNotice(`Se abrió tu aplicación de correo dirigida a ${targetEmail}.`);
  };

  return (
    <div className="min-h-screen bg-background text-foreground selection:bg-primary/30">
      <Navbar />

      {/* HERO LIMPIO Y CERCANO */}
      <section className="relative pt-32 sm:pt-36 pb-12 sm:pb-16 bg-gradient-to-b from-black via-zinc-950 to-background overflow-hidden border-b border-white/5">
        <NetworkBackground />
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-[620px] h-[300px] bg-[#bf953f]/10 rounded-full blur-[120px] pointer-events-none" />

        <div className="container relative z-10 text-center max-w-4xl mx-auto px-4">
          <ScrollReveal delay={0.08}>
            <div className="flex items-center justify-center gap-3 mb-5">
              <span className="vecy-accent-tag">Centro de Ayuda & Atención Oficial</span>
              <div className="h-px w-10 sm:w-12 bg-primary/40" />
            </div>

            <h1 className="flex flex-col items-center mb-5">
              <span className="font-['Audiowide'] text-white text-3xl sm:text-5xl md:text-6xl lg:text-7xl tracking-[0.14em] uppercase leading-none drop-shadow-[0_4px_30px_rgba(255,255,255,0.18)]">
                CENTRO DE AYUDA
              </span>
              <span className="font-['Audiowide'] text-gradient-gold text-xl sm:text-3xl md:text-4xl tracking-[0.22em] uppercase leading-tight mt-3">
                Y CONTACTO
              </span>
            </h1>

            <p className="vecy-subtitle max-w-2xl mx-auto mb-8 text-base sm:text-lg md:text-xl leading-relaxed text-zinc-300">
              Un ecosistema inmobiliario poderoso diseñado para ser fácil de usar en cualquier pantalla. Si tienes una duda o buscas un canal directo, aquí encuentras todo en un solo lugar.
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4">
              <button
                type="button"
                onClick={() => navigate('/jania')}
                className="btn-gold w-full sm:w-auto px-7 py-3.5 rounded-xl flex items-center justify-center gap-2.5 text-sm font-bold tracking-wider uppercase cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>Hablar con JanIA ahora</span>
              </button>

              <button
                type="button"
                onClick={() => navigate('/agenda')}
                className="btn-gold-outline w-full sm:w-auto px-7 py-3.5 rounded-xl flex items-center justify-center gap-2.5 text-sm font-bold tracking-wider uppercase cursor-pointer"
              >
                <CalendarCheck className="w-4 h-4" />
                <span>Agendar una Cita</span>
              </button>
            </div>
          </ScrollReveal>
        </div>
      </section>

      {/* BLOQUE PROTAGONISTA: JANIA TE GUÍA EN CUALQUIER MOMENTO */}
      <section className="py-12 sm:py-16 bg-background relative">
        <div className="container max-w-6xl mx-auto px-4 space-y-14">
          <div className="rounded-3xl bg-[#0a0a0a]/95 border border-[#bf953f]/35 p-6 sm:p-8 lg:p-10 shadow-[0_0_50px_rgba(191,149,63,0.1)]">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-8">
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5 max-w-2xl">
                <div className="relative flex-shrink-0">
                  <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-full p-1 bg-gradient-to-b from-[#fcf6ba] via-[#d4af37] to-[#7f5405] shadow-[0_0_28px_rgba(212,175,55,0.4)]">
                    <img
                      src={JANIA_AVATAR_URL}
                      alt="JanIA Guía Inmobiliaria"
                      width={96}
                      height={96}
                      className="w-full h-full rounded-full object-cover bg-black"
                    />
                  </div>
                  <span className="absolute -bottom-1 right-0 bg-emerald-500 text-black text-[10px] font-black uppercase px-2 py-0.5 rounded-full border border-black">
                    24/7
                  </span>
                </div>

                <div className="space-y-2 text-left">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-[#d4af37]">
                    <Sparkles className="w-3.5 h-3.5" />
                    Tu guía inteligente dentro de VECY
                  </span>
                  <h2 className="font-['Audiowide'] text-xl sm:text-2xl text-white uppercase tracking-wide">
                    ¿Te sientes perdido? JanIA te guía paso a paso
                  </h2>
                  <p className="text-sm sm:text-base text-zinc-300 leading-relaxed">
                    No necesitas memorizar menús. Escríbele a <strong className="text-white">JanIA</strong> en cualquier momento desde el chat web o WhatsApp y ella te explicará de manera muy clara, corta y sencilla cómo encontrar un inmueble, agendar visitas o resolver tus preguntas frecuentes.
                  </p>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row lg:flex-col gap-3 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => navigate('/jania')}
                  className="btn-gold px-6 py-3.5 rounded-xl flex items-center justify-center gap-2 text-xs sm:text-sm font-bold uppercase tracking-wider cursor-pointer"
                >
                  <span>Abrir Chat con JanIA</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <a
                  href={`${VECY_SOCIAL_NETWORKS.whatsappJanIA}?text=${encodeURIComponent('Hola JanIA, necesito ayuda para navegar y resolver una duda en VECY Bienes Raíces.')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-gold-outline px-6 py-3 rounded-xl flex items-center justify-center gap-2 text-xs sm:text-sm font-bold uppercase tracking-wider"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>WhatsApp JanIA 24/7</span>
                </a>
              </div>
            </div>

            {/* 4 ACCESOS RÁPIDOS DE ORIENTACIÓN */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 mt-8 pt-6 border-t border-white/10">
              {QUICK_ROUTES.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.href}
                    type="button"
                    onClick={() => navigate(item.href)}
                    className="text-left rounded-2xl bg-black/70 border border-white/10 hover:border-[#bf953f]/50 p-4 transition-all group cursor-pointer"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="w-9 h-9 rounded-xl bg-[#bf953f]/10 border border-[#bf953f]/25 flex items-center justify-center text-[#d4af37]">
                        <Icon className="w-4 h-4" />
                      </span>
                      <ArrowRight className="w-4 h-4 text-zinc-500 group-hover:text-[#d4af37] group-hover:translate-x-0.5 transition-all" />
                    </div>
                    <div className="text-sm font-bold text-white group-hover:text-[#fcf6ba] transition-colors">
                      {item.title}
                    </div>
                    <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                      {item.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* PREGUNTAS FRECUENTES EN ACORDEÓN NATIVO (<details> / <summary>) */}
          <section className="vecy-accordion space-y-3" aria-labelledby="faq-heading">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-widest text-[#d4af37]">
                  Respuestas rápidas y sin enredos
                </span>
                <h2
                  id="faq-heading"
                  className="font-['Audiowide'] text-2xl sm:text-3xl text-white uppercase tracking-wide mt-1"
                >
                  Preguntas Frecuentes
                </h2>
              </div>
              <button
                type="button"
                onClick={() => navigate('/jania')}
                className="text-xs font-semibold text-[#d4af37] hover:text-[#fcf6ba] inline-flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>¿Tu duda no está aquí? Pregúntale a JanIA</span>
              </button>
            </div>

            {FAQ_ITEMS.map((faq) => (
              <details
                key={faq.question}
                className="rounded-2xl bg-[#0a0a0a]/90 border border-white/10 open:border-[#bf953f]/40 transition-colors"
              >
                <summary className="px-5 py-4 sm:px-6 sm:py-5 text-sm sm:text-base font-semibold text-white hover:text-[#fcf6ba] select-none">
                  <span>{faq.question}</span>
                </summary>
                <div className="px-5 pb-5 sm:px-6 sm:pb-6 pt-1 text-sm text-zinc-300 leading-relaxed border-t border-white/5 space-y-3">
                  <p className="pt-3">{faq.answer}</p>
                  <div>
                    <button
                      type="button"
                      onClick={() => navigate('/jania')}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#d4af37] hover:text-[#fcf6ba] cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Pregúntale a JanIA sobre esto</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </details>
            ))}
          </section>

          {/* CANALES CORPORATIVOS + FORMULARIO INTERACTIVO */}
          <div className="grid lg:grid-cols-2 gap-8 lg:gap-12 items-start">
            {/* Columna Izquierda: Canales Corporativos */}
            <div className="space-y-5">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-widest text-[#d4af37]">
                  Atención humana y corporativa
                </span>
                <h2 className="font-['Audiowide'] text-2xl sm:text-3xl text-white uppercase tracking-wide mt-1">
                  Canales Oficiales
                </h2>
              </div>

              <div className="flex items-start gap-4 p-5 rounded-2xl bg-[#0a0a0a]/90 border border-white/10">
                <div className="bg-[#bf953f]/10 border border-[#bf953f]/25 p-3 rounded-xl flex-shrink-0">
                  <MapPin className="text-[#d4af37] w-6 h-6" />
                </div>
                <div>
                  <h3 className="text-white font-bold text-base sm:text-lg">Ecosistema 100% Digital</h3>
                  <p className="text-sm text-zinc-400 mt-0.5">
                    Operación desde Bogotá D.C. y Sabana Norte, con cobertura inmobiliaria en toda Colombia.
                  </p>
                </div>
              </div>

              <a
                href={`${VECY_SOCIAL_NETWORKS.whatsappBrokerComercial}?text=${encodeURIComponent('¡Hola VECY! Estoy interesado en recibir asesoría inmobiliaria directa.')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-start gap-4 p-5 rounded-2xl bg-[#0a0a0a]/90 border border-white/10 hover:border-[#bf953f]/50 transition-all group"
              >
                <div className="bg-[#bf953f]/10 border border-[#bf953f]/25 p-3 rounded-xl flex-shrink-0 group-hover:bg-[#bf953f]/20 transition-colors">
                  <Phone className="text-[#d4af37] w-6 h-6" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-white font-bold text-base sm:text-lg">WhatsApp Bróker Oficial</h3>
                    <ArrowRight className="w-4 h-4 text-zinc-500 group-hover:text-[#d4af37]" />
                  </div>
                  <p className="text-sm text-[#fcf6ba] font-mono mt-0.5">+57 316 656 9719</p>
                  <p className="text-xs text-zinc-400 mt-1">Atención directa con Eduardo &amp; Jani para negocios y alianzas.</p>
                </div>
              </a>

              {/* Correo Comercial y Fichas */}
              <div className="flex items-start gap-4 p-5 rounded-2xl bg-[#0a0a0a]/90 border border-white/10 hover:border-[#bf953f]/40 transition-all">
                <div className="bg-[#bf953f]/10 border border-[#bf953f]/25 p-3 rounded-xl flex-shrink-0">
                  <Mail className="text-[#d4af37] w-6 h-6" />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-white font-bold text-base sm:text-lg">Correo Comercial y Fichas</h3>
                  <div className="flex flex-wrap items-center gap-2 mt-1">
                    <a
                      href={`mailto:${VECY_CORPORATE_EMAILS.contact}`}
                      className="text-sm font-mono text-[#d4af37] hover:underline break-all"
                    >
                      {VECY_CORPORATE_EMAILS.contact}
                    </a>
                    <button
                      type="button"
                      onClick={() => handleCopyEmail(VECY_CORPORATE_EMAILS.contact)}
                      className="inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 cursor-pointer"
                    >
                      {copiedEmail === VECY_CORPORATE_EMAILS.contact ? (
                        <Check className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>Copiar</span>
                    </button>
                  </div>
                  <p className="text-xs text-zinc-400 mt-1">Consultas generales, fichas de inmuebles, vitrinas y alianzas.</p>
                </div>
              </div>

              {/* Correo Prejurídico y Hábeas Data */}
              <div className="flex items-start gap-4 p-5 rounded-2xl bg-[#0a0a0a]/90 border border-white/10 hover:border-[#bf953f]/40 transition-all">
                <div className="bg-[#bf953f]/10 border border-[#bf953f]/25 p-3 rounded-xl flex-shrink-0">
                  <Scale className="text-[#d4af37] w-6 h-6" />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-white font-bold text-base sm:text-lg">Área Prejurídica y Hábeas Data</h3>
                  <div className="flex flex-wrap items-center gap-2 mt-1">
                    <a
                      href={`mailto:${VECY_CORPORATE_EMAILS.prejuridica}`}
                      className="text-sm font-mono text-[#d4af37] hover:underline break-all"
                    >
                      {VECY_CORPORATE_EMAILS.prejuridica}
                    </a>
                    <button
                      type="button"
                      onClick={() => handleCopyEmail(VECY_CORPORATE_EMAILS.prejuridica)}
                      className="inline-flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-zinc-300 cursor-pointer"
                    >
                      {copiedEmail === VECY_CORPORATE_EMAILS.prejuridica ? (
                        <Check className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>Copiar</span>
                    </button>
                  </div>
                  <p className="text-xs text-zinc-400 mt-1">
                    Términos, contratos y solicitudes de Ley 1581.{' '}
                    <button
                      type="button"
                      onClick={() => navigate('/terminos-y-condiciones')}
                      className="text-[#d4af37] hover:underline cursor-pointer"
                    >
                      Términos
                    </button>{' '}
                    ·{' '}
                    <button
                      type="button"
                      onClick={() => navigate('/politica-privacidad')}
                      className="text-[#d4af37] hover:underline cursor-pointer"
                    >
                      Privacidad
                    </button>
                  </p>
                </div>
              </div>

              <a
                href={VECY_SOCIAL_NETWORKS.googleReview}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-gold-outline w-full py-4 rounded-2xl flex items-center justify-center gap-2.5 text-xs font-bold tracking-widest uppercase"
              >
                <Star className="w-4 h-4 text-[#d4af37]" />
                <span>Calificar nuestras operaciones en Google</span>
              </a>

              {/* Mapa de Cobertura con altura reservada */}
              <div className="rounded-2xl overflow-hidden bg-[#0a0a0a] border border-white/10 h-56 sm:h-64">
                <iframe
                  title="Mapa de cobertura Bogotá D.C."
                  src="https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d127246.54148419632!2d-74.1531818!3d4.6482837!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x8e3f9bfd2da6cb29%3A0x239d635520a33914!2zQm9nb3TDoQ!5e0!3m2!1ses!2sco!4v1711920000000!5m2!1ses!2sco"
                  width="100%"
                  height="100%"
                  loading="lazy"
                  style={{ border: 0, filter: 'invert(90%) hue-rotate(180deg)' }}
                  allowFullScreen
                />
              </div>
            </div>

            {/* Columna Derecha: Formulario Directo Funcional */}
            <div className="rounded-3xl bg-[#0a0a0a]/95 border border-[#bf953f]/30 p-6 sm:p-8 lg:p-10 shadow-[0_0_50px_rgba(191,149,63,0.08)]">
              <span className="text-[11px] font-bold uppercase tracking-widest text-[#d4af37]">
                Respuesta rápida sin rodeos
              </span>
              <h2 className="font-['Audiowide'] text-2xl sm:text-3xl text-white uppercase tracking-wide mt-1 mb-2">
                Escríbenos Directo
              </h2>
              <p className="text-sm text-zinc-400 mb-6">
                Elige el área que necesitas, redacta tu consulta y envíala en un clic por WhatsApp Oficial o por correo corporativo.
              </p>

              <form onSubmit={handleFormSubmit} className="space-y-5">
                <div className="space-y-2">
                  <label className="text-xs font-bold text-[#d4af37] uppercase tracking-widest block">
                    ¿A qué área deseas escribir?
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setArea('comercial')}
                      className={`px-4 py-3 rounded-xl border text-left transition-all cursor-pointer ${
                        area === 'comercial'
                          ? 'bg-[#bf953f]/15 border-[#d4af37] text-white'
                          : 'bg-black/60 border-white/10 text-zinc-400 hover:border-white/25'
                      }`}
                    >
                      <div className="text-xs font-bold uppercase">Comercial y Soporte</div>
                      <div className="text-[11px] font-mono text-zinc-300 mt-0.5 truncate">
                        {VECY_CORPORATE_EMAILS.contact}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setArea('prejuridica')}
                      className={`px-4 py-3 rounded-xl border text-left transition-all cursor-pointer ${
                        area === 'prejuridica'
                          ? 'bg-[#bf953f]/15 border-[#d4af37] text-white'
                          : 'bg-black/60 border-white/10 text-zinc-400 hover:border-white/25'
                      }`}
                    >
                      <div className="text-xs font-bold uppercase">Prejurídica y Hábeas Data</div>
                      <div className="text-[11px] font-mono text-zinc-300 mt-0.5 truncate">
                        {VECY_CORPORATE_EMAILS.prejuridica}
                      </div>
                    </button>
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label htmlFor="contact-name" className="text-xs font-bold text-[#d4af37] uppercase tracking-widest block">
                      Tu Nombre
                    </label>
                    <input
                      id="contact-name"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                      className="w-full bg-black/70 border border-white/15 rounded-xl px-4 py-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#d4af37] transition-colors"
                      placeholder="Ej. María Gómez"
                    />
                  </div>
                  <div className="space-y-2">
                    <label htmlFor="contact-email" className="text-xs font-bold text-[#d4af37] uppercase tracking-widest block">
                      Tu Correo (Opcional)
                    </label>
                    <input
                      id="contact-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full bg-black/70 border border-white/15 rounded-xl px-4 py-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#d4af37] transition-colors"
                      placeholder="maria@correo.com"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label htmlFor="contact-message" className="text-xs font-bold text-[#d4af37] uppercase tracking-widest block">
                    ¿En qué podemos ayudarte?
                  </label>
                  <textarea
                    id="contact-message"
                    rows={4}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    required
                    className="w-full bg-black/70 border border-white/15 rounded-xl px-4 py-3.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#d4af37] transition-colors"
                    placeholder="Cuéntanos si buscas comprar, arrendar, vender, asociarte o necesitas soporte..."
                  />
                </div>

                <div className="flex flex-col sm:flex-row gap-3 pt-1">
                  <button
                    type="submit"
                    className="flex-1 btn-gold py-4 rounded-xl flex items-center justify-center gap-2 text-xs sm:text-sm font-bold tracking-wider uppercase cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    <span>Enviar por WhatsApp Oficial</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenMailto}
                    className="btn-gold-outline px-5 py-4 rounded-xl flex items-center justify-center gap-2 text-xs sm:text-sm font-bold tracking-wider uppercase cursor-pointer"
                  >
                    <Mail className="w-4 h-4" />
                    <span>Enviar Correo</span>
                  </button>
                </div>

                {submittedNotice && (
                  <p className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-4 py-3">
                    {submittedNotice}
                  </p>
                )}
              </form>

              <div className="mt-8 pt-6 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
                <p className="text-xs text-zinc-400">
                  ¿Prefieres una guía inmediata sobre cómo usar la web?
                </p>
                <a
                  href={`${VECY_SOCIAL_NETWORKS.whatsappJanIA}?text=${encodeURIComponent('Hola JanIA, necesito ayuda rápida para usar la página de VECY.')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 text-xs font-bold text-[#d4af37] hover:text-[#fcf6ba] uppercase tracking-wider"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>Chatear con JanIA en WhatsApp</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}
