import React from 'react';
import { CheckCircle2, Mail, MapPin, Phone, Globe } from 'lucide-react';
import {
  formatTransactionLabel,
  safeUnicodeSlice,
  type FichaBrandMode,
  type FichaCategoryConfig,
  type FichaSpecItem,
} from '../../../shared/propertyFichaTemplates';
import { VECY_CONTACT_EMAIL } from '../../../shared/const';

export interface PropertyBrochurePdfProps {
  property: any;
  brandMode: FichaBrandMode;
  refCode: string;
  cleanTitle: string;
  cleanDescription: string;
  specs: FichaSpecItem[];
  categoryConfig: FichaCategoryConfig;
  primaryColor: string;
  secondaryColor: string;
  agencyName?: string;
  customLogo?: string;
  customPhone?: string;
  customEmail?: string;
  customWebsite?: string;
  includeQr?: boolean;
  qrImageUrl?: string;
}

function chunkImages(list: string[], size: number): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < list.length; i += size) {
    chunks.push(list.slice(i, i + size));
  }
  return chunks;
}

export default function PropertyBrochurePdf({
  property,
  brandMode,
  refCode,
  cleanTitle,
  cleanDescription,
  specs,
  categoryConfig,
  primaryColor,
  secondaryColor,
  agencyName,
  customLogo,
  customPhone,
  customEmail,
  customWebsite,
  includeQr = false,
  qrImageUrl,
}: PropertyBrochurePdfProps) {
  const accent = brandMode === 'neutral' ? '#d4af37' : primaryColor || '#d4af37';
  const darkTitle = '#3e2723';
  const images: string[] = Array.isArray(property?.images) ? property.images : [];
  const coverImage = images[0] || '';
  const galleryChunks = chunkImages(images.slice(1, 13), 4);
  const totalPages = 3 + galleryChunks.length;
  const padPage = (n: number) => String(n).padStart(2, '0');
  const totalPagesStr = padPage(totalPages);

  const txLabel = formatTransactionLabel(property?.transactionType);
  const locationLine = [property?.zone, property?.locality, property?.city].filter(Boolean).join(' · ');
  const priceText =
    Number(property?.price || 0) > 0
      ? `$${Number(property.price).toLocaleString('es-CO')} COP`
      : 'Precio a Consultar';

  const internalList: string[] = Array.isArray(property?.internalFeatures) ? property.internalFeatures.slice(0, 14) : [];
  const externalList: string[] = Array.isArray(property?.externalFeatures) ? property.externalFeatures.slice(0, 16) : [];
  const cappedDescription =
    Array.from(cleanDescription).length > 650
      ? `${safeUnicodeSlice(cleanDescription, 647).trim()}...`
      : cleanDescription;

  const brandFooterLabel =
    brandMode === 'neutral'
      ? 'DOCUMENTO TÉCNICO INMOBILIARIO'
      : brandMode === 'branded'
        ? (agencyName || 'PORTAFOLIO INMOBILIARIO').toUpperCase()
        : 'VECY BIENES RAÍCES';

  return (
    <div id="brochure-export-container" className="w-full max-w-[210mm] mx-auto space-y-5 sm:space-y-8 print:max-w-none print:space-y-0">
      {/* ════════════════════════════════════════════════════════════════ */}
      {/* PÁGINA 1: PORTADA EJECUTIVA A4                                  */}
      {/* ════════════════════════════════════════════════════════════════ */}
      <article className="brochure-a4-page bg-white text-zinc-900 rounded-xl sm:rounded-md shadow-2xl p-4 sm:p-[16mm_18mm] flex flex-col justify-between overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-2 sm:gap-4 border-b pb-3 border-zinc-200">
          <span className="text-[10px] font-extrabold uppercase tracking-[3.5px] text-zinc-400">
            REF: {refCode}
          </span>
          {brandMode !== 'neutral' ? (() => {
            const headerBrandName =
              brandMode === 'branded'
                ? (agencyName || 'PORTAFOLIO INMOBILIARIO')
                : 'VECY BIENES RAÍCES';
            return customLogo ? (
              <div className="flex items-center gap-2.5">
                <img src={customLogo} alt={headerBrandName} className="h-9 max-w-[110px] object-contain" />
                <span className="text-[10px] font-black uppercase tracking-[2px] text-zinc-900">
                  {headerBrandName}
                </span>
              </div>
            ) : (
              <span
                className="text-[10px] font-black uppercase tracking-[2.5px] px-3 py-1 rounded"
                style={{ backgroundColor: secondaryColor || '#0a0a0a', color: accent }}
              >
                {headerBrandName}
              </span>
            );
          })() : (
            <span className="text-[10px] font-bold uppercase tracking-[3px] text-zinc-400">
              {txLabel}
            </span>
          )}
        </header>

        <div className="my-auto py-4 space-y-5 text-center">
          <div className="space-y-1.5">
            <span
              className="inline-block px-3.5 py-1 rounded-full text-[10px] font-black uppercase tracking-[2.5px] text-white"
              style={{ backgroundColor: accent === '#d4af37' ? '#b45309' : accent }}
            >
              {property?.tipoExacto || categoryConfig.badgeText} · {txLabel}
            </span>
            <h1
              className="text-2xl sm:text-4xl font-extrabold tracking-tight uppercase pt-1"
              style={{ color: darkTitle }}
            >
              BROCHURE TÉCNICO
            </h1>
          </div>

          <div
            className="w-full aspect-[4/3] sm:aspect-auto sm:h-[142mm] rounded-xl overflow-hidden shadow-lg border-2 mx-auto"
            style={{ borderColor: accent }}
          >
            {coverImage ? (
              <img
                src={coverImage}
                alt={cleanTitle}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-zinc-100 flex items-center justify-center text-zinc-400 text-sm">
                Sin imagen de portada
              </div>
            )}
          </div>

          <div className="space-y-2 pt-2">
            <h2 className="text-base sm:text-xl font-bold uppercase tracking-[2px] sm:tracking-[3px] text-zinc-800 break-words">
              {cleanTitle}
            </h2>
            {locationLine && (
              <p className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold uppercase tracking-[2px] text-zinc-500">
                <MapPin className="w-3.5 h-3.5" style={{ color: accent }} />
                <span>{locationLine}</span>
              </p>
            )}
            <div className="pt-1">
              <span
                className="inline-block px-5 py-2 rounded-lg text-base sm:text-xl font-black tracking-tight border"
                style={{ backgroundColor: '#fff8e7', borderColor: accent, color: '#92400e' }}
              >
                {priceText}
              </span>
            </div>
          </div>
        </div>

        <footer className="border-t pt-3 border-zinc-200 flex flex-wrap print:flex-nowrap items-center justify-between gap-x-3 gap-y-1 text-[9px] font-bold uppercase tracking-[1.5px] sm:tracking-[2px] text-zinc-400">
          <span>{brandFooterLabel}</span>
          <span>PÁGINA 01 DE {totalPagesStr} · REF: {refCode}</span>
        </footer>
      </article>

      {/* ════════════════════════════════════════════════════════════════ */}
      {/* PÁGINA 2: DESCRIPCIÓN + CARACTERÍSTICAS INTERNAS + ESPECIFICACIONES */}
      {/* ════════════════════════════════════════════════════════════════ */}
      <article className="brochure-a4-page bg-white text-zinc-900 rounded-xl sm:rounded-md shadow-2xl p-4 sm:p-[16mm_18mm] flex flex-col justify-between overflow-hidden">
        <header className="text-center text-[10px] font-extrabold uppercase tracking-[3.5px] text-zinc-400 border-b pb-3 border-zinc-200">
          CARACTERÍSTICAS Y DETALLES / 02
        </header>

        <div className="my-auto py-4 space-y-5">
          <h2
            className="text-base sm:text-lg font-extrabold uppercase tracking-wider pb-2 border-b-[3px]"
            style={{ color: darkTitle, borderColor: accent }}
          >
            1. {categoryConfig.descriptionTitle}
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-6 items-start">
            {/* Columna Izquierda: Descripción + Internas */}
            <div className="min-w-0 bg-zinc-50 border border-zinc-200 rounded-xl p-4 sm:p-5 space-y-4">
              <p className="text-xs leading-[1.7] text-zinc-700 text-left sm:text-justify print:text-justify whitespace-pre-line break-words">
                {cappedDescription}
              </p>

              {internalList.length > 0 && (
                <div className="border-t border-zinc-200 pt-3 space-y-2">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider" style={{ color: darkTitle }}>
                    {categoryConfig.internalTitle}
                  </h3>
                  <ul className="grid grid-cols-1 gap-1.5 text-[11px] text-zinc-700">
                    {internalList.map((item, idx) => (
                      <li key={idx} className="flex items-center gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" style={{ color: accent }} />
                        <span className="min-w-0 break-words">{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Columna Derecha: Especificaciones Clave + Valor Comercial */}
            <div className="min-w-0 space-y-3">
              <h3 className="text-sm font-extrabold uppercase tracking-wider" style={{ color: '#b45309' }}>
                Especificaciones Clave
              </h3>
              <ul className="divide-y divide-zinc-200 text-xs">
                {specs.map((s) => (
                  <li key={s.key} className="py-2 flex items-center justify-between gap-3">
                    <span className="text-zinc-600 font-medium min-w-0">
                      {s.icon} {s.label}
                    </span>
                    <strong className="font-bold text-zinc-900 text-right min-w-0 break-words">{s.value}</strong>
                  </li>
                ))}
                <li className="py-2 flex items-center justify-between gap-3">
                  <span className="text-zinc-600 font-medium min-w-0">🆔 Código Referencia</span>
                  <strong className="font-mono font-bold text-zinc-900 min-w-0 break-words">{refCode}</strong>
                </li>
              </ul>

              <div
                className="p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 mt-3"
                style={{ backgroundColor: '#fff8e7', borderColor: accent }}
              >
                <span className="text-xs font-bold text-zinc-700">💰 Valor Comercial</span>
                <strong className="text-sm font-black" style={{ color: '#92400e' }}>
                  {priceText}
                </strong>
              </div>

              {property?.rentPrice && (
                <div className="p-3 rounded-xl border border-emerald-300 bg-emerald-50 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-emerald-800">🔑 Canon Arriendo</span>
                  <strong className="text-sm font-black text-emerald-900">
                    ${Number(property.rentPrice).toLocaleString('es-CO')} COP
                  </strong>
                </div>
              )}
            </div>
          </div>
        </div>

        <footer className="border-t pt-3 border-zinc-200 flex flex-wrap print:flex-nowrap items-center justify-between gap-x-3 gap-y-1 text-[9px] font-bold uppercase tracking-[1.5px] sm:tracking-[2px] text-zinc-400">
          <span>{brandFooterLabel}</span>
          <span>PÁGINA 02 DE {totalPagesStr} · REF: {refCode}</span>
        </footer>
      </article>

      {/* ════════════════════════════════════════════════════════════════ */}
      {/* PÁGINA 3: ENTORNO, EXTERNAS, UBICACIÓN Y CIERRE                 */}
      {/* ════════════════════════════════════════════════════════════════ */}
      <article
        className={`brochure-a4-page ${galleryChunks.length === 0 ? 'brochure-last-page' : ''} bg-white text-zinc-900 rounded-xl sm:rounded-md shadow-2xl p-4 sm:p-[16mm_18mm] flex flex-col justify-between overflow-hidden`}
      >
        <header className="text-center text-[10px] font-extrabold uppercase tracking-[3.5px] text-zinc-400 border-b pb-3 border-zinc-200">
          ENTORNO Y DESTACADOS / 03
        </header>

        <div className="my-auto py-4 grid grid-cols-1 md:grid-cols-2 print:grid-cols-2 gap-7 items-start">
          {/* Columna Izquierda: Características Externas */}
          <div className="min-w-0 space-y-4">
            <h2
              className="text-base font-extrabold uppercase tracking-wider pb-2 border-b-[3px]"
              style={{ color: darkTitle, borderColor: accent }}
            >
              2. {categoryConfig.externalTitle}
            </h2>
            {externalList.length > 0 ? (
              <ul className="divide-y divide-zinc-100 text-xs">
                {externalList.map((item, idx) => (
                  <li key={idx} className="py-2 flex items-center gap-2 text-zinc-700 font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                    <span className="min-w-0 break-words">{item}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-zinc-500 italic">
                Sector consolidado con excelente accesibilidad, vías principales y entorno estratégico.
              </p>
            )}
          </div>

          {/* Columna Derecha: Ubicación + Condiciones + Bloque de Cierre */}
          <div className="min-w-0 space-y-6">
            <div className="space-y-3">
              <h2
                className="text-base font-extrabold uppercase tracking-wider pb-2 border-b-[3px]"
                style={{ color: darkTitle, borderColor: accent }}
              >
                3. Ubicación y Entorno
              </h2>
              <div
                className="bg-zinc-50 border border-zinc-200 rounded-xl p-4 space-y-2 border-l-[5px]"
                style={{ borderLeftColor: accent }}
              >
                <p className="text-xs font-bold text-zinc-900 uppercase tracking-wide">
                  {locationLine || 'Ubicación Verificada'}
                </p>
                <p className="text-xs leading-relaxed text-zinc-600">
                  Propiedad tipo <strong>{property?.tipoExacto || categoryConfig.label}</strong> disponible bajo modalidad{' '}
                  <strong>{txLabel}</strong>. Información técnica preparada para evaluación comercial y presentación a interesados.
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <h2
                className="text-base font-extrabold uppercase tracking-wider pb-2 border-b-[3px]"
                style={{ color: darkTitle, borderColor: accent }}
              >
                4. Gestión y Visitas
              </h2>
              {brandMode === 'neutral' ? (
                <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4 space-y-3">
                  <p className="text-xs leading-relaxed text-zinc-700">
                    Para programar una visita técnica o ampliar información sobre este inmueble (Ref.{' '}
                    <strong className="font-mono">{refCode}</strong>), comuníquese directamente con el asesor que le compartió este brochure.
                  </p>
                  {includeQr && qrImageUrl && (
                    <div className="flex items-center gap-3 pt-2 border-t border-zinc-200">
                      <img src={qrImageUrl} alt="QR Ficha" className="w-16 h-16 object-contain border border-zinc-200 rounded p-1 bg-white" />
                      <span className="text-[10px] font-mono text-zinc-500">
                        Escanee para abrir la galería interactiva ({refCode})
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-4 flex flex-col sm:flex-row print:flex-row sm:items-center print:items-center justify-between gap-4">
                  <div className="space-y-1.5 text-xs text-zinc-700 min-w-0">
                    <p className="font-black text-zinc-900 uppercase tracking-wide">
                      {brandMode === 'branded' ? agencyName || 'Portafolio Inmobiliario' : 'VECY BIENES RAÍCES'}
                    </p>
                    {(customPhone || brandMode === 'vecy') && (
                      <p className="flex items-center gap-1.5 font-semibold">
                        <Phone className="w-3.5 h-3.5 shrink-0" style={{ color: accent }} />
                        <span>{brandMode === 'vecy' ? '+57 316 656 9719' : customPhone}</span>
                      </p>
                    )}
                    {(customEmail || brandMode === 'vecy') && (
                      <p className="flex items-center gap-1.5 font-semibold">
                        <Mail className="w-3.5 h-3.5 shrink-0" style={{ color: accent }} />
                        <span className="break-all">{brandMode === 'vecy' ? VECY_CONTACT_EMAIL : customEmail}</span>
                      </p>
                    )}
                    {brandMode === 'branded' && customWebsite && (
                      <p className="flex items-center gap-1.5 font-semibold">
                        <Globe className="w-3.5 h-3.5 shrink-0" style={{ color: accent }} />
                        <span className="break-all">{customWebsite}</span>
                      </p>
                    )}
                  </div>
                  {includeQr && qrImageUrl && (
                    <div className="flex flex-col items-center bg-white p-1.5 rounded-lg border border-zinc-200 shrink-0">
                      <img src={qrImageUrl} alt="QR Ficha" className="w-16 h-16 object-contain" />
                      <span className="text-[8px] font-mono text-zinc-500 mt-0.5">{refCode}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        <footer className="border-t pt-3 border-zinc-200 flex flex-wrap print:flex-nowrap items-center justify-between gap-x-3 gap-y-1 text-[9px] font-bold uppercase tracking-[1.5px] sm:tracking-[2px] text-zinc-400">
          <span>{brandFooterLabel}</span>
          <span>PÁGINA 03 DE {totalPagesStr} · REF: {refCode}</span>
        </footer>
      </article>

      {/* ════════════════════════════════════════════════════════════════ */}
      {/* PÁGINAS 4+: GALERÍA VISUAL EN GRILLA 2×2 (4 FOTOS POR HOJA A4)   */}
      {/* ════════════════════════════════════════════════════════════════ */}
      {galleryChunks.map((chunk, chunkIdx) => {
        const pageNum = 4 + chunkIdx;
        const pageNumStr = padPage(pageNum);
        const isLast = chunkIdx === galleryChunks.length - 1;
        return (
          <article
            key={chunkIdx}
            className={`brochure-a4-page ${isLast ? 'brochure-last-page' : ''} bg-white text-zinc-900 rounded-xl sm:rounded-md shadow-2xl p-4 sm:p-[16mm_18mm] flex flex-col justify-between overflow-hidden`}
          >
            <header className="text-center text-[10px] font-extrabold uppercase tracking-[3.5px] text-zinc-400 border-b pb-3 border-zinc-200">
              GALERÍA VISUAL / {pageNumStr}
            </header>

            <div className="my-auto py-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-4 sm:h-[205mm] print:h-[205mm]">
                {chunk.map((imgSrc, imgIdx) => (
                  <div
                    key={imgIdx}
                    className="w-full h-56 sm:h-full print:h-full rounded-lg overflow-hidden border border-zinc-200 shadow-sm bg-zinc-50"
                  >
                    <img
                      src={imgSrc}
                      alt={`${cleanTitle} - Fotografía ${chunkIdx * 4 + imgIdx + 2}`}
                      className="w-full h-full object-cover"
                    />
                  </div>
                ))}
              </div>
            </div>

            <footer className="border-t pt-3 border-zinc-200 flex flex-wrap print:flex-nowrap items-center justify-between gap-x-3 gap-y-1 text-[9px] font-bold uppercase tracking-[1.5px] sm:tracking-[2px] text-zinc-400">
              <span>{brandFooterLabel}</span>
              <span>PÁGINA {pageNumStr} DE {totalPagesStr} · REF: {refCode}</span>
            </footer>
          </article>
        );
      })}
    </div>
  );
}
